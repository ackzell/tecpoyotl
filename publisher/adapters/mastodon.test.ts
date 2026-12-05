import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vite-plus/test'

import { bytes, fakeFetch, json } from './fake-fetch'
import { mastodonAdapter, timing } from './mastodon'
import type { PublishContext } from './types'

const base = 'https://mastodon.example'
const imageUrl = 'https://raw.example/media/ep42/guest.png'
let png: Uint8Array

beforeAll(async () => {
  timing.sleep = async () => {}
  png = new Uint8Array(
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c33' } })
      .png()
      .toBuffer(),
  )
})

function context(fetchFn: typeof fetch): PublishContext {
  return {
    config: { branch: 'main', mastodon: { instanceUrl: `${base}/` } },
    env: { MASTODON_TOKEN: 'tok' },
    fetch: fetchFn,
  }
}

describe('mastodonAdapter', () => {
  it('posts a text status with an idempotency key and returns its URL', async () => {
    const { fetch, calls } = fakeFetch({
      [`POST ${base}/api/v1/statuses`]: () => json({ url: `${base}/@show/1` }),
    })
    const result = await mastodonAdapter.publish(
      { id: 'ep42', text: '¡Nuevo episodio!', media: [] },
      context(fetch),
    )
    expect(result.url).toBe(`${base}/@show/1`)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer tok')
    expect(calls[0]!.headers.get('idempotency-key')).toBe('tecpoyotl-ep42')
    expect(await calls[0]!.body.json()).toEqual({
      status: '¡Nuevo episodio!',
      media_ids: [],
      visibility: 'public',
    })
  })

  it('uploads images with alt text and waits for processing', async () => {
    let polls = 0
    const { fetch, calls } = fakeFetch({
      [`GET ${imageUrl}`]: () => bytes(png, 'image/png'),
      [`POST ${base}/api/v2/media`]: () => json({ id: 'm1', url: null }, 202),
      [`GET ${base}/api/v1/media/m1`]: () =>
        ++polls < 2 ? json({ id: 'm1', url: null }, 206) : json({ id: 'm1', url: 'https://f/1' }),
      [`POST ${base}/api/v1/statuses`]: () => json({ url: `${base}/@show/2` }),
    })
    await mastodonAdapter.publish(
      { id: 'ep42', text: 'Hi', media: [{ url: imageUrl, alt: 'Guest at the mic' }] },
      context(fetch),
    )
    expect(polls).toBe(2)
    const form = await calls.find((c) => c.url.endsWith('/api/v2/media'))!.body.formData()
    expect(form.get('description')).toBe('Guest at the mic')
    expect((form.get('file') as Blob).type).toBe('image/png')
    const status = calls.find((c) => c.url.endsWith('/api/v1/statuses'))!
    expect(((await status.body.json()) as { media_ids: string[] }).media_ids).toEqual(['m1'])
  })

  it('fails with the server error, naming the image', async () => {
    const { fetch } = fakeFetch({
      [`GET ${imageUrl}`]: () => bytes(png, 'image/png'),
      [`POST ${base}/api/v2/media`]: () => json({ error: 'File is too large' }, 422),
    })
    await expect(
      mastodonAdapter.publish(
        { id: 'ep42', text: 'Hi', media: [{ url: imageUrl, alt: 'x' }] },
        context(fetch),
      ),
    ).rejects.toThrow('Mastodon image 1: Mastodon /api/v2/media failed (422): File is too large')
  })

  it('requires the instance URL and token', async () => {
    const { fetch } = fakeFetch({})
    const post = { id: 'ep42', text: 'Hi', media: [] }
    await expect(
      mastodonAdapter.publish(post, { config: { branch: 'main' }, env: {}, fetch }),
    ).rejects.toThrow('mastodon.instanceUrl')
    await expect(mastodonAdapter.publish(post, { ...context(fetch), env: {} })).rejects.toThrow(
      'MASTODON_TOKEN is not set',
    )
  })
})
