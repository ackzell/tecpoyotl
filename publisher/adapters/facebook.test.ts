import { describe, expect, it } from 'vite-plus/test'

import { FACEBOOK_GRAPH_BASE, facebookAdapter } from './facebook'
import { fakeFetch, json, type Recorded } from './fake-fetch'
import type { PublishContext } from './types'

const base = `${FACEBOOK_GRAPH_BASE}/page1`
const img = (n: number) => ({ url: `https://raw.example/media/ep42/${n}.jpg`, alt: `Alt ${n}` })

function context(fetchFn: typeof fetch): PublishContext {
  return {
    config: { branch: 'main', facebook: { pageId: 'page1' } },
    env: { FACEBOOK_PAGE_TOKEN: 'tok' },
    fetch: fetchFn,
  }
}

const form = async (call: Recorded) =>
  Object.fromEntries(new URLSearchParams(await call.body.text()))

describe('facebookAdapter', () => {
  it('posts text with the card link to the feed', async () => {
    const { fetch, calls } = fakeFetch({
      [`POST ${base}/feed`]: () => json({ id: 'page1_99' }),
    })
    const result = await facebookAdapter.publish(
      { id: 'ep42', text: '¡Nuevo episodio!', cardLink: 'https://pod.fm/42', media: [] },
      context(fetch),
    )
    expect(result.url).toBe('https://www.facebook.com/page1_99')
    expect(await form(calls[0]!)).toEqual({
      message: '¡Nuevo episodio!',
      link: 'https://pod.fm/42',
      access_token: 'tok',
    })
  })

  it('posts one image as a photo with caption and alt text', async () => {
    const { fetch, calls } = fakeFetch({
      [`POST ${base}/photos`]: () => json({ id: 'ph1', post_id: 'page1_100' }),
    })
    const result = await facebookAdapter.publish(
      { id: 'ep42', text: 'Hi', media: [img(1)] },
      context(fetch),
    )
    expect(result.url).toBe('https://www.facebook.com/page1_100')
    expect(await form(calls[0]!)).toEqual({
      url: img(1).url,
      caption: 'Hi',
      alt_text_custom: 'Alt 1',
      access_token: 'tok',
    })
  })

  it('uploads several images unpublished, then attaches them to one feed post', async () => {
    let n = 0
    const { fetch, calls } = fakeFetch({
      [`POST ${base}/photos`]: () => json({ id: `ph${++n}` }),
      [`POST ${base}/feed`]: () => json({ id: 'page1_101' }),
    })
    await facebookAdapter.publish(
      { id: 'ep42', text: 'Hi', media: [img(1), img(2)] },
      context(fetch),
    )
    expect(calls.map((c) => c.url)).toEqual([`${base}/photos`, `${base}/photos`, `${base}/feed`])
    expect(await form(calls[1]!)).toMatchObject({ published: 'false', alt_text_custom: 'Alt 2' })
    expect(await form(calls[2]!)).toEqual({
      message: 'Hi',
      'attached_media[0]': '{"media_fbid":"ph1"}',
      'attached_media[1]': '{"media_fbid":"ph2"}',
      access_token: 'tok',
    })
  })

  it('fails with the Graph error, naming the image, without the token', async () => {
    const { fetch } = fakeFetch({
      [`POST ${base}/photos`]: () =>
        json({ error: { message: 'Missing or invalid image file', code: 324 } }, 400),
    })
    const error = await facebookAdapter
      .publish({ id: 'ep42', text: 'Hi', media: [img(1), img(2)] }, context(fetch))
      .catch((e: Error) => e)
    expect((error as Error).message).toBe(
      'Facebook image 1: Facebook /page1/photos failed (400): Missing or invalid image file (code 324)',
    )
    expect((error as Error).message).not.toContain('tok')
  })

  it('requires the page ID and token', async () => {
    const { fetch } = fakeFetch({})
    const post = { id: 'ep42', text: 'Hi', media: [] }
    await expect(
      facebookAdapter.publish(post, { config: { branch: 'main' }, env: {}, fetch }),
    ).rejects.toThrow('facebook.pageId')
    await expect(facebookAdapter.publish(post, { ...context(fetch), env: {} })).rejects.toThrow(
      'FACEBOOK_PAGE_TOKEN is not set',
    )
  })
})
