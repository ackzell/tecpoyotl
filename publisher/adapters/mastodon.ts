import { CHANNEL_LIMITS } from '../../shared/channels'
import { download, downloadFile, prepareImage, videoMimeType } from './media'
import { errorMessage, requireEnv, type PlatformAdapter, type PublishContext } from './types'

/**
 * Images are shrunk under this before upload. Mastodon's default limit is
 * 16 MB; staying well below it works on instances with lower limits too.
 */
export const MASTODON_MAX_IMAGE_BYTES = 8 * 1024 * 1024

/** How long to wait for an uploaded image to finish processing. */
const PROCESSING_POLL_MS = 1_000
const PROCESSING_MAX_POLLS = 30

/** How long a run waits for a video before leaving it to the next run. */
const VIDEO_POLL_MS = 3_000
const VIDEO_MAX_POLLS = 20

interface Api {
  base: string
  token: string
  fetch: typeof fetch
}

async function call<T>(
  api: Api,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${api.token}`)
  const res = await api.fetch(`${api.base}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(60_000),
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok)
    throw new Error(`Mastodon ${path} failed (${res.status}): ${data.error ?? res.statusText}`)
  return { status: res.status, data }
}

interface MediaAttachment {
  id: string
  url: string | null
}

/** Upload one image; waits while the server is still processing it (HTTP 202). */
async function uploadMedia(
  api: Api,
  url: string,
  alt: string,
  sleep: (ms: number) => Promise<void>,
) {
  const image = await prepareImage(await download(url, api.fetch), MASTODON_MAX_IMAGE_BYTES)
  const form = new FormData()
  form.append('file', new Blob([image.data], { type: image.mimeType }), 'image')
  form.append('description', alt)

  const uploaded = await call<MediaAttachment>(api, '/api/v2/media', { method: 'POST', body: form })
  let media = uploaded.data
  for (let i = 0; uploaded.status === 202 && !media.url; i++) {
    if (i >= PROCESSING_MAX_POLLS) throw new Error('Mastodon media is still processing; giving up')
    await sleep(PROCESSING_POLL_MS)
    // 206 means still processing; 200 means ready.
    media = (await call<MediaAttachment>(api, `/api/v1/media/${media.id}`)).data
  }
  return media.id
}

/** Upload a video as is; Mastodon transcodes it. Returns the attachment's ID. */
async function uploadVideo(api: Api, url: string, alt: string): Promise<string> {
  const { data, contentType } = await downloadFile(url, api.fetch, {
    // mastodon.online's limit; the server rejects anything its own limit doesn't allow.
    maxBytes: CHANNEL_LIMITS.mastodon.video.maxBytes!,
    video: true,
  })
  const form = new FormData()
  form.append('file', new Blob([data], { type: videoMimeType(url, contentType) }), 'video')
  form.append('description', alt)
  const { data: media } = await call<MediaAttachment>(api, '/api/v2/media', {
    method: 'POST',
    body: form,
  })
  return media.id
}

/** Whether a video is processed, checking up to `polls` more times. 206 = still processing. */
async function videoReady(api: Api, id: string, polls: number): Promise<boolean> {
  for (let i = 0; ; i++) {
    const { status, data } = await call<MediaAttachment>(api, `/api/v1/media/${id}`)
    if (status === 200 && data.url) return true
    if (i >= polls) return false
    await timing.sleep(VIDEO_POLL_MS)
  }
}

function apiFor({ config, env, fetch: fetchFn = fetch }: PublishContext): Api {
  const instanceUrl = config.mastodon?.instanceUrl
  if (!instanceUrl) throw new Error('Set mastodon.instanceUrl in tecpoyotl.config.json')
  return {
    base: instanceUrl.replace(/\/+$/, ''),
    token: requireEnv(env, 'MASTODON_TOKEN'),
    fetch: fetchFn,
  }
}

async function postStatus(api: Api, postId: string, text: string, mediaIds: string[]) {
  const { data } = await call<{ url?: string; uri?: string }>(api, '/api/v1/statuses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `tecpoyotl-${postId}` },
    body: JSON.stringify({ status: text, media_ids: mediaIds, visibility: 'public' }),
  })
  return { url: data.url ?? data.uri }
}

/** Test hook: replace the wait between processing polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

/**
 * Mastodon. Uploads images with their alt text, then posts a public status.
 * A video is uploaded as is; if Mastodon is still transcoding it after about
 * a minute, a later run posts it. The `Idempotency-Key` is the post ID, so if
 * a run fails after Mastodon accepted the status, the retry within the hour
 * returns that status instead of posting twice.
 */
export const mastodonAdapter: PlatformAdapter = {
  channel: 'mastodon',

  async publish(post, context) {
    const api = apiFor(context)

    const [video] = post.media
    if (video?.type === 'video') {
      let mediaId: string
      try {
        mediaId = await uploadVideo(api, video.url, video.alt)
      } catch (error) {
        throw new Error(`Mastodon video: ${errorMessage(error)}`)
      }
      if (!(await videoReady(api, mediaId, VIDEO_MAX_POLLS))) return { processing: { mediaId } }
      return postStatus(api, post.id, post.text, [mediaId])
    }

    const mediaIds: string[] = []
    for (const [i, item] of post.media.entries()) {
      try {
        mediaIds.push(await uploadMedia(api, item.url, item.alt, timing.sleep))
      } catch (error) {
        throw new Error(`Mastodon image ${i + 1}: ${errorMessage(error)}`)
      }
    }

    return postStatus(api, post.id, post.text, mediaIds)
  },

  async resume(post, { mediaId }, context) {
    if (!mediaId) throw new Error('Mastodon: nothing to resume')
    const api = apiFor(context)
    if (!(await videoReady(api, mediaId, 0))) return { processing: { mediaId } }
    return postStatus(api, post.id, post.text, [mediaId])
  },
}
