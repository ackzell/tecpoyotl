import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vite-plus/test'

import { BLUESKY_VIDEO_SERVICE, blueskyAdapter, timing } from './bluesky'
import { bytes, fakeFetch, json, type Route } from './fake-fetch'
import type { PublishContext } from './types'

const pds = 'https://pds.example'
const link = 'https://example-podcast.fm/42'
const coverUrl = 'https://example-podcast.fm/covers/42.png'
const imageUrl = 'https://raw.example/media/ep42/guest.png'
const did = 'did:plc:abc123'
const cid = 'bafkreie7q3iidccmpvszul7kudcvvuavuo7u6gzlbobczuk5nqk3b4akba'
let png: Uint8Array

beforeAll(async () => {
  png = new Uint8Array(
    await sharp({ create: { width: 30, height: 20, channels: 3, background: '#36c' } })
      .png()
      .toBuffer(),
  )
})

const xrpc = (method: string) => `POST ${pds}/xrpc/${method}`

function bluesky(extra: Record<string, Route> = {}) {
  const records: Record<string, any>[] = []
  const blobs: string[] = []
  const fake = fakeFetch({
    [xrpc('com.atproto.server.createSession')]: () =>
      json({ did, handle: 'show.example', accessJwt: 'a', refreshJwt: 'r', active: true }),
    [xrpc('com.atproto.repo.uploadBlob')]: (req) => {
      blobs.push(req.headers.get('content-type') ?? '')
      return json({
        blob: { $type: 'blob', ref: { $link: cid }, mimeType: 'image/png', size: png.byteLength },
      })
    },
    [xrpc('com.atproto.repo.createRecord')]: async (req) => {
      records.push(((await req.json()) as { record: Record<string, any> }).record)
      return json({ uri: `at://${did}/app.bsky.feed.post/3kpost`, cid })
    },
    ...extra,
  })
  const context: PublishContext = {
    config: { branch: 'main' },
    env: { BLUESKY_PDS: pds, BLUESKY_HANDLE: 'show.example', BLUESKY_APP_PASSWORD: 'pw' },
    fetch: fake.fetch,
  }
  return { ...fake, context, records, blobs }
}

describe('blueskyAdapter', () => {
  it('posts text with link facets at UTF-8 byte offsets and returns the post URL', async () => {
    const b = bluesky()
    const text = '¡Ñu! https://example.com/a'
    const result = await blueskyAdapter.publish({ id: 'ep42', text, media: [] }, b.context)
    expect(result.url).toBe('https://bsky.app/profile/show.example/post/3kpost')
    const record = b.records[0]!
    expect(record.text).toBe(text)
    expect(record.embed).toBeUndefined()
    const start = Buffer.byteLength('¡Ñu! ')
    expect(record.facets[0].index).toEqual({ byteStart: start, byteEnd: Buffer.byteLength(text) })
    expect(record.facets[0].features[0].uri).toBe('https://example.com/a')
  })

  it('attaches a link card with the page title, description and thumbnail', async () => {
    const b = bluesky({
      [`GET ${link}`]: () =>
        new Response(
          `<meta property="og:title" content="Episodio 42"><meta property="og:description" content="Con invitada"><meta property="og:image" content="/covers/42.png">`,
          { headers: { 'Content-Type': 'text/html' } },
        ),
      [`GET ${coverUrl}`]: () => bytes(png, 'image/png'),
    })
    await blueskyAdapter.publish(
      { id: 'ep42', text: 'Nuevo', cardLink: link, media: [] },
      b.context,
    )
    const record = b.records[0]!
    expect(record.text).toBe('Nuevo')
    expect(record.embed.$type).toBe('app.bsky.embed.external')
    expect(record.embed.external).toMatchObject({
      uri: link,
      title: 'Episodio 42',
      description: 'Con invitada',
      thumb: { ref: { $link: cid }, mimeType: 'image/png' },
    })
  })

  it('puts the URL in the text when the page cannot be read', async () => {
    const b = bluesky({ [`GET ${link}`]: () => new Response('down', { status: 503 }) })
    await blueskyAdapter.publish(
      { id: 'ep42', text: 'Nuevo', cardLink: link, media: [] },
      b.context,
    )
    const record = b.records[0]!
    expect(record.text).toBe(`Nuevo\n\n${link}`)
    expect(record.embed).toBeUndefined()
    expect(record.facets[0].features[0].uri).toBe(link)
  })

  it('keeps the card without a thumbnail when the image fails', async () => {
    const b = bluesky({
      [`GET ${link}`]: () =>
        new Response(
          `<meta property="og:title" content="Ep"><meta property="og:image" content="/covers/42.png">`,
        ),
      [`GET ${coverUrl}`]: () => new Response('nope', { status: 404 }),
    })
    await blueskyAdapter.publish(
      { id: 'ep42', text: 'Nuevo', cardLink: link, media: [] },
      b.context,
    )
    const external = b.records[0]!.embed.external
    expect(external.title).toBe('Ep')
    expect(external.thumb).toBeUndefined()
  })

  it('uploads images with alt text and aspect ratio', async () => {
    const b = bluesky({ [`GET ${imageUrl}`]: () => bytes(png, 'image/png') })
    await blueskyAdapter.publish(
      {
        id: 'ep42',
        text: 'Fotos',
        media: [{ url: imageUrl, alt: 'Guest at the mic', type: 'image' }],
      },
      b.context,
    )
    expect(b.blobs).toEqual(['image/png'])
    expect(b.records[0]!.embed).toMatchObject({
      $type: 'app.bsky.embed.images',
      images: [{ alt: 'Guest at the mic', aspectRatio: { width: 30, height: 20 } }],
    })
  })

  it('fails naming the image when one cannot be downloaded', async () => {
    const b = bluesky({ [`GET ${imageUrl}`]: () => new Response('gone', { status: 404 }) })
    await expect(
      blueskyAdapter.publish(
        { id: 'ep42', text: 'Fotos', media: [{ url: imageUrl, alt: 'x', type: 'image' }] },
        b.context,
      ),
    ).rejects.toThrow(`Bluesky image 1: Download failed (404): ${imageUrl}`)
    expect(b.records).toHaveLength(0)
  })

  describe('video', () => {
    const videoUrl = 'https://cdn.example/clip.mp4'
    const video = { url: videoUrl, alt: 'A clip', type: 'video' as const }
    const videoBlob = { $type: 'blob', ref: { $link: cid }, mimeType: 'video/mp4', size: 4 }

    beforeAll(() => {
      timing.sleep = async () => {}
    })

    function withVideo(states: string[]) {
      const uploads: Request[] = []
      const b = bluesky({
        [`GET ${videoUrl}`]: () => bytes(new Uint8Array([0, 0, 0, 1]), 'video/mp4'),
        [`GET ${pds}/xrpc/com.atproto.server.getServiceAuth`]: () => json({ token: 'svc' }),
        [`POST ${BLUESKY_VIDEO_SERVICE}/xrpc/app.bsky.video.uploadVideo`]: (req) => {
          uploads.push(req)
          return json({ jobId: 'j1', did, state: 'JOB_STATE_CREATED' })
        },
        [`GET ${BLUESKY_VIDEO_SERVICE}/xrpc/app.bsky.video.getJobStatus`]: () => {
          const state = states.shift() ?? 'JOB_STATE_ENCODING'
          return json({
            jobStatus: {
              jobId: 'j1',
              did,
              state,
              blob: state === 'JOB_STATE_COMPLETED' ? videoBlob : undefined,
            },
          })
        },
      })
      return { ...b, uploads }
    }

    it('uploads to the video service with a service token, then posts the video embed', async () => {
      const b = withVideo(['JOB_STATE_ENCODING', 'JOB_STATE_COMPLETED'])
      const result = await blueskyAdapter.publish(
        { id: 'ep42', text: 'Clip', media: [video] },
        b.context,
      )
      expect(result.url).toBe('https://bsky.app/profile/show.example/post/3kpost')
      const auth = b.calls.find((c) => c.url.includes('getServiceAuth'))!
      expect(new URL(auth.url).searchParams.get('aud')).toBe('did:web:pds.example')
      expect(new URL(auth.url).searchParams.get('lxm')).toBe('com.atproto.repo.uploadBlob')
      const upload = b.uploads[0]!
      expect(upload.headers.get('authorization')).toBe('Bearer svc')
      expect(upload.headers.get('content-type')).toBe('video/mp4')
      expect(new URL(upload.url).searchParams.get('did')).toBe(did)
      expect(b.records[0]!.embed).toEqual({
        $type: 'app.bsky.embed.video',
        video: videoBlob,
        alt: 'A clip',
      })
    })

    it('leaves a video still encoding to a later run, which posts it', async () => {
      const b = withVideo([])
      const result = await blueskyAdapter.publish(
        { id: 'ep42', text: 'Clip', media: [video] },
        b.context,
      )
      expect(result).toEqual({ processing: { jobId: 'j1' } })
      expect(b.records).toHaveLength(0)

      const later = withVideo(['JOB_STATE_COMPLETED'])
      const resumed = await blueskyAdapter.resume!(
        { id: 'ep42', text: 'Clip', media: [video] },
        { jobId: 'j1' },
        later.context,
      )
      expect(resumed.url).toBe('https://bsky.app/profile/show.example/post/3kpost')
      expect(later.uploads).toHaveLength(0)
      expect(later.records[0]!.embed.video).toEqual(videoBlob)
    })

    it('fails when processing fails', async () => {
      const b = withVideo(['JOB_STATE_FAILED'])
      await expect(
        blueskyAdapter.publish({ id: 'ep42', text: 'Clip', media: [video] }, b.context),
      ).rejects.toThrow('Bluesky video processing failed')
    })

    it('refuses video that is not mp4, without retries', async () => {
      const b = bluesky({
        [`GET https://cdn.example/clip.webm`]: () => bytes(new Uint8Array([1]), 'video/webm'),
      })
      await expect(
        blueskyAdapter.publish(
          { id: 'ep42', text: 'Clip', media: [{ ...video, url: 'https://cdn.example/clip.webm' }] },
          b.context,
        ),
      ).rejects.toThrow('Bluesky takes mp4 video only')
    })
  })
})
