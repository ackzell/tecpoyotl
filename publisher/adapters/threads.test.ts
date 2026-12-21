import { beforeAll, describe, expect, it } from 'vite-plus/test'

import { fakeFetch, json, type Recorded } from './fake-fetch'
import { THREADS_GRAPH_BASE, threadsAdapter, timing } from './threads'
import type { PublishContext } from './types'

const base = THREADS_GRAPH_BASE
const img = (n: number) => ({
  url: `https://raw.example/media/ep42/${n}.jpg`,
  alt: `Alt ${n}`,
  type: 'image' as const,
})
const permalink = 'https://www.threads.com/@show/post/abc'

beforeAll(() => {
  timing.sleep = async () => {}
})

function context(fetchFn: typeof fetch): PublishContext {
  return {
    config: { branch: 'main', threads: { userId: 'u1' } },
    env: { THREADS_TOKEN: 'tok' },
    fetch: fetchFn,
  }
}

const form = async (call: Recorded) =>
  Object.fromEntries(new URLSearchParams(await call.body.text()))

/** Routes for a run: containers get IDs c1, c2, ...; all are FINISHED unless overridden. */
function routes(status: (id: string) => object = () => ({ status: 'FINISHED' })) {
  let n = 0
  return {
    [`POST ${base}/u1/threads_publish`]: () => json({ id: 'm1' }),
    [`POST ${base}/u1/threads`]: () => json({ id: `c${++n}` }),
    [`GET ${base}/m1`]: () => json({ permalink }),
    [`GET ${base}/c`]: (req: Request) => json(status(new URL(req.url).pathname.split('/').pop()!)),
  }
}

describe('threadsAdapter', () => {
  it('creates a text container, publishes it and returns the permalink', async () => {
    const { fetch, calls } = fakeFetch(routes())
    const result = await threadsAdapter.publish(
      { id: 'ep42', text: 'Nuevo episodio\n\nhttps://pod.fm/42', media: [] },
      context(fetch),
    )
    expect(result.url).toBe(permalink)
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /v1.0/u1/threads',
      'GET /v1.0/c1',
      'POST /v1.0/u1/threads_publish',
      'GET /v1.0/m1',
    ])
    expect(await form(calls[0]!)).toEqual({
      media_type: 'TEXT',
      text: 'Nuevo episodio\n\nhttps://pod.fm/42',
      access_token: 'tok',
    })
    expect(await form(calls[2]!)).toEqual({ creation_id: 'c1', access_token: 'tok' })
  })

  it('posts one image with alt text, waiting while it is in progress', async () => {
    let polls = 0
    const { fetch, calls } = fakeFetch(
      routes(() => ({ status: ++polls < 3 ? 'IN_PROGRESS' : 'FINISHED' })),
    )
    await threadsAdapter.publish({ id: 'ep42', text: '', media: [img(1)] }, context(fetch))
    expect(polls).toBe(3)
    expect(await form(calls[0]!)).toEqual({
      media_type: 'IMAGE',
      image_url: img(1).url,
      alt_text: 'Alt 1',
      access_token: 'tok',
    })
  })

  it('builds a carousel from item containers', async () => {
    const { fetch, calls } = fakeFetch(routes())
    await threadsAdapter.publish(
      { id: 'ep42', text: 'Hi', media: [img(1), img(2)] },
      context(fetch),
    )
    const creates = calls.filter((c) => c.url === `${base}/u1/threads`)
    expect(await form(creates[1]!)).toMatchObject({ is_carousel_item: 'true', alt_text: 'Alt 2' })
    expect(await form(creates[2]!)).toEqual({
      media_type: 'CAROUSEL',
      children: 'c1,c2',
      text: 'Hi',
      access_token: 'tok',
    })
    const published = calls.find((c) => c.url.endsWith('/threads_publish'))!
    expect(await form(published)).toMatchObject({ creation_id: 'c3' })
  })

  it('fails when a container errors, naming the image', async () => {
    const { fetch, calls } = fakeFetch(
      routes((id) =>
        id === 'c2' ? { status: 'ERROR', error_message: 'UNKNOWN' } : { status: 'FINISHED' },
      ),
    )
    await expect(
      threadsAdapter.publish({ id: 'ep42', text: 'Hi', media: [img(1), img(2)] }, context(fetch)),
    ).rejects.toThrow('Threads image 2: Threads container ERROR: UNKNOWN')
    expect(calls.some((c) => c.url.endsWith('/threads_publish'))).toBe(false)
  })

  it('still succeeds when the permalink lookup fails', async () => {
    const { fetch } = fakeFetch({
      ...routes(),
      [`GET ${base}/m1`]: () => json({ error: { message: 'boom' } }, 500),
    })
    expect(
      await threadsAdapter.publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch)),
    ).toEqual({})
  })

  it('requires the user ID and token', async () => {
    const { fetch } = fakeFetch({})
    const post = { id: 'ep42', text: 'Hi', media: [] }
    await expect(
      threadsAdapter.publish(post, { config: { branch: 'main' }, env: {}, fetch }),
    ).rejects.toThrow('threads.userId')
    await expect(threadsAdapter.publish(post, { ...context(fetch), env: {} })).rejects.toThrow(
      'THREADS_TOKEN is not set',
    )
  })

  it('creates a video container and leaves it to a later run while in progress', async () => {
    const video = { url: 'https://cdn.example/clip.mp4', alt: 'A clip', type: 'video' as const }
    const post = { id: 'ep42', text: 'Clip', media: [video] }
    const first = fakeFetch(routes(() => ({ status: 'IN_PROGRESS' })))
    expect(await threadsAdapter.publish(post, context(first.fetch))).toEqual({
      processing: { containerId: 'c1' },
    })
    expect(await form(first.calls[0]!)).toEqual({
      media_type: 'VIDEO',
      video_url: 'https://cdn.example/clip.mp4',
      alt_text: 'A clip',
      text: 'Clip',
      access_token: 'tok',
    })
    expect(first.calls.some((c) => c.url.includes('threads_publish'))).toBe(false)

    const later = fakeFetch(routes())
    const result = await threadsAdapter.resume!(post, { containerId: 'c1' }, context(later.fetch))
    expect(result.url).toBe(permalink)
    expect(later.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'GET /v1.0/c1',
      'POST /v1.0/u1/threads_publish',
      'GET /v1.0/m1',
    ])
  })

  it('does not publish a container that is already published', async () => {
    const { fetch } = fakeFetch(routes(() => ({ status: 'PUBLISHED' })))
    await expect(
      threadsAdapter.resume!(
        { id: 'ep42', text: '', media: [] },
        { containerId: 'c1' },
        context(fetch),
      ),
    ).rejects.toThrow('already published')
  })
})
