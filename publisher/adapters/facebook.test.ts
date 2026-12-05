import { describe, expect, it } from 'vite-plus/test'

import { FACEBOOK_GRAPH_BASE, facebookAdapter, timing } from './facebook'
import { fakeFetch, json, type Recorded } from './fake-fetch'
import type { PublishContext } from './types'

const base = `${FACEBOOK_GRAPH_BASE}/page1`
const img = (n: number) => ({
  url: `https://raw.example/media/ep42/${n}.jpg`,
  alt: `Alt ${n}`,
  type: 'image' as const,
})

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

  describe('video', () => {
    const video = { url: 'https://cdn.example/clip.mp4', alt: 'A clip', type: 'video' as const }
    const post = { id: 'ep42', text: 'Clip', media: [video] }
    const status = (video_status: string, publishing = 'complete', error?: string) => ({
      status: {
        video_status,
        processing_phase: error
          ? { status: 'error', error: { message: error } }
          : { status: 'complete' },
        publishing_phase: { status: publishing },
      },
      permalink_url: '/reel/555',
    })

    timing.sleep = async () => {}

    it('publishes from the URL and waits until Facebook has published it', async () => {
      const answers = [status('processing', 'not_started'), status('ready')]
      const { fetch, calls } = fakeFetch({
        [`POST ${base}/videos`]: () => json({ id: 'v1' }),
        [`GET ${FACEBOOK_GRAPH_BASE}/v1`]: () => json(answers.shift()),
      })
      const result = await facebookAdapter.publish(post, context(fetch))
      expect(result.url).toBe('https://www.facebook.com/reel/555')
      expect(await form(calls[0]!)).toEqual({
        file_url: 'https://cdn.example/clip.mp4',
        description: 'Clip',
        access_token: 'tok',
      })
      expect(new URL(calls[1]!.url).searchParams.get('fields')).toBe('status,permalink_url')
    })

    it('leaves a video still processing to a later run', async () => {
      const { fetch } = fakeFetch({
        [`POST ${base}/videos`]: () => json({ id: 'v1' }),
        [`GET ${FACEBOOK_GRAPH_BASE}/v1`]: () => json(status('processing', 'not_started')),
      })
      expect(await facebookAdapter.publish(post, context(fetch))).toEqual({
        processing: { videoId: 'v1' },
      })
      const later = fakeFetch({ [`GET ${FACEBOOK_GRAPH_BASE}/v1`]: () => json(status('ready')) })
      const result = await facebookAdapter.resume!(post, { videoId: 'v1' }, context(later.fetch))
      expect(result.url).toBe('https://www.facebook.com/reel/555')
    })

    it('fails when processing fails', async () => {
      const { fetch } = fakeFetch({
        [`GET ${FACEBOOK_GRAPH_BASE}/v1`]: () => json(status('error', 'not_started', 'Too short')),
      })
      await expect(
        facebookAdapter.resume!(post, { videoId: 'v1' }, context(fetch)),
      ).rejects.toThrow('Facebook video v1 failed: Too short')
    })
  })
})
