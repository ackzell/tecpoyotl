import { AtpAgent, RichText, type AppBskyEmbedExternal, type AppBskyFeedPost } from '@atproto/api'

import { CHANNEL_LIMITS } from '../../shared/channels'
import { download, downloadFile, prepareImage, videoMimeType } from './media'
import { fetchLinkPreview } from './opengraph'
import {
  errorMessage,
  FinalError,
  requireEnv,
  type PlatformAdapter,
  type PostToPublish,
  type PublishContext,
} from './types'

/** Bluesky's blob limit for images and card thumbnails (lexicon `maxSize`). */
export const BLUESKY_MAX_IMAGE_BYTES = 1_000_000

type Embed = AppBskyFeedPost.Record['embed']

/** Bluesky's video service: uploads, transcodes, then stores the blob on our PDS. */
export const BLUESKY_VIDEO_SERVICE = 'https://video.bsky.app'

/** How long a run waits for a video before leaving it to the next run. */
const VIDEO_POLL_MS = 3_000
const VIDEO_MAX_POLLS = 20

/** Test hook: replace the wait between video status polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

/** `app.bsky.video.defs#jobStatus`, as JSON. */
interface JobStatus {
  jobId: string
  state: string
  blob?: unknown
  error?: string
  message?: string
}

/**
 * Upload a video to Bluesky's video service, authorised by a service token
 * from our PDS. Returns the processing job's ID. Re-uploading the same video
 * answers `already_exists` with the earlier job's ID, so a retry is safe.
 */
async function uploadVideo(
  agent: AtpAgent,
  item: PostToPublish['media'][number],
  fetchFn: typeof fetch,
): Promise<string> {
  const { data, contentType } = await downloadFile(item.url, fetchFn, {
    maxBytes: CHANNEL_LIMITS.bluesky.video.maxBytes!,
    video: true,
  })
  if (videoMimeType(item.url, contentType) !== 'video/mp4') {
    throw new FinalError('Bluesky takes mp4 video only')
  }
  const did = agent.session!.did
  const pds = (agent.pdsUrl ?? agent.serviceUrl).host
  const { data: auth } = await agent.com.atproto.server.getServiceAuth({
    aud: `did:web:${pds}`,
    lxm: 'com.atproto.repo.uploadBlob',
    exp: Math.floor(Date.now() / 1000) + 30 * 60,
  })
  const query = new URLSearchParams({ did, name: `${crypto.randomUUID()}.mp4` })
  const res = await fetchFn(
    `${BLUESKY_VIDEO_SERVICE}/xrpc/app.bsky.video.uploadVideo?${query.toString()}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'video/mp4' },
      body: data,
      signal: AbortSignal.timeout(5 * 60_000),
    },
  )
  const body = (await res.json().catch(() => ({}))) as {
    jobId?: string
    jobStatus?: JobStatus
    error?: string
    message?: string
  }
  const jobId = body.jobStatus?.jobId ?? body.jobId
  if (!jobId) {
    throw new Error(
      `Bluesky video upload failed (${res.status}): ${body.message ?? body.error ?? res.statusText}`,
    )
  }
  return jobId
}

async function jobStatus(jobId: string, fetchFn: typeof fetch): Promise<JobStatus> {
  const res = await fetchFn(
    `${BLUESKY_VIDEO_SERVICE}/xrpc/app.bsky.video.getJobStatus?jobId=${encodeURIComponent(jobId)}`,
    { signal: AbortSignal.timeout(30_000) },
  )
  const body = (await res.json().catch(() => ({}))) as { jobStatus?: JobStatus; message?: string }
  if (!res.ok || !body.jobStatus) {
    throw new Error(
      `Bluesky video status failed (${res.status}): ${body.message ?? res.statusText}`,
    )
  }
  return body.jobStatus
}

/**
 * Wait up to `polls` times for a video job. Returns its blob once done, or
 * `undefined` while it is still processing; throws if it failed.
 */
async function videoBlob(jobId: string, fetchFn: typeof fetch, polls: number) {
  for (let i = 0; ; i++) {
    const job = await jobStatus(jobId, fetchFn)
    if (job.state === 'JOB_STATE_COMPLETED' && job.blob) return job.blob
    if (job.state === 'JOB_STATE_FAILED') {
      throw new Error(`Bluesky video processing failed: ${job.error ?? job.message ?? 'no reason'}`)
    }
    if (i >= polls) return undefined
    await timing.sleep(VIDEO_POLL_MS)
  }
}

function videoEmbed(blob: unknown, alt: string): Embed {
  // The blob comes back as JSON (`$type: blob`, `ref.$link`), as records store it.
  return { $type: 'app.bsky.embed.video', video: blob as never, alt }
}

async function uploadImage(agent: AtpAgent, url: string, fetchFn: typeof fetch) {
  const image = await prepareImage(await download(url, fetchFn), BLUESKY_MAX_IMAGE_BYTES)
  const { data } = await agent.uploadBlob(image.data, { encoding: image.mimeType })
  return { blob: data.blob, aspectRatio: { width: image.width, height: image.height } }
}

async function imagesEmbed(
  agent: AtpAgent,
  media: PostToPublish['media'],
  fetchFn: typeof fetch,
): Promise<Embed> {
  const images = []
  for (const [i, item] of media.entries()) {
    try {
      const { blob, aspectRatio } = await uploadImage(agent, item.url, fetchFn)
      images.push({ image: blob, alt: item.alt, aspectRatio })
    } catch (error) {
      throw new Error(`Bluesky image ${i + 1}: ${errorMessage(error)}`)
    }
  }
  return { $type: 'app.bsky.embed.images', images }
}

/**
 * An external embed (link card) built from the page's Open Graph tags.
 * Throws if the page can't be read; a missing or broken image only drops
 * the thumbnail.
 */
async function cardEmbed(agent: AtpAgent, link: string, fetchFn: typeof fetch): Promise<Embed> {
  const preview = await fetchLinkPreview(link, fetchFn)
  const external: AppBskyEmbedExternal.External = {
    uri: link,
    title: preview.title || link,
    description: preview.description,
  }
  if (preview.image) {
    try {
      external.thumb = (await uploadImage(agent, preview.image, fetchFn)).blob
    } catch {
      // Card without a picture.
    }
  }
  return { $type: 'app.bsky.embed.external', external }
}

async function login({ env, fetch: fetchFn = fetch }: PublishContext): Promise<AtpAgent> {
  const agent = new AtpAgent({
    service: env.BLUESKY_PDS || 'https://bsky.social',
    fetch: fetchFn,
  })
  await agent.login({
    identifier: requireEnv(env, 'BLUESKY_HANDLE'),
    password: requireEnv(env, 'BLUESKY_APP_PASSWORD'),
  })
  return agent
}

async function createPost(agent: AtpAgent, text: string, embed: Embed) {
  const rt = new RichText({ text })
  await rt.detectFacets(agent)
  const { uri } = await agent.post({ text: rt.text, facets: rt.facets, embed })

  const rkey = uri.split('/').pop()
  const profile = agent.session?.handle ?? agent.session?.did
  return { url: `https://bsky.app/profile/${profile}/post/${rkey}` }
}

/**
 * Bluesky, on `@atproto/api`. Links and mentions in the text become facets.
 * `cardLink` becomes a link card; if the page can't be read, the URL goes
 * into the text instead so the post still goes out. Images are shrunk under
 * Bluesky's 1 MB limit when needed. A video (mp4) goes through Bluesky's
 * video service; if it is still processing after about a minute, a later
 * run posts it.
 */
export const blueskyAdapter: PlatformAdapter = {
  channel: 'bluesky',

  async publish(post, context) {
    const fetchFn = context.fetch ?? fetch
    const agent = await login(context)

    const [video] = post.media
    if (video?.type === 'video') {
      let jobId: string
      try {
        jobId = await uploadVideo(agent, video, fetchFn)
      } catch (error) {
        if (error instanceof FinalError) throw error
        throw new Error(`Bluesky video: ${errorMessage(error)}`)
      }
      const blob = await videoBlob(jobId, fetchFn, VIDEO_MAX_POLLS)
      if (!blob) return { processing: { jobId } }
      return createPost(agent, post.text, videoEmbed(blob, video.alt))
    }

    let text = post.text
    let embed: Embed
    if (post.media.length > 0) {
      embed = await imagesEmbed(agent, post.media, fetchFn)
    } else if (post.cardLink) {
      try {
        embed = await cardEmbed(agent, post.cardLink, fetchFn)
      } catch {
        text = text ? `${text}\n\n${post.cardLink}` : post.cardLink
      }
    }
    return createPost(agent, text, embed)
  },

  async resume(post, { jobId }, context) {
    const [video] = post.media
    if (!jobId || video?.type !== 'video') throw new Error('Bluesky: nothing to resume')
    const blob = await videoBlob(jobId, context.fetch ?? fetch, 0)
    if (!blob) return { processing: { jobId } }
    return createPost(await login(context), post.text, videoEmbed(blob, video.alt))
  },
}
