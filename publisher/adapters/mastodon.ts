import { download, prepareImage } from './media'
import { errorMessage, requireEnv, type PlatformAdapter } from './types'

/**
 * Images are shrunk under this before upload. Mastodon's default limit is
 * 16 MB; staying well below it works on instances with lower limits too.
 */
export const MASTODON_MAX_IMAGE_BYTES = 8 * 1024 * 1024

/** How long to wait for an uploaded image to finish processing. */
const PROCESSING_POLL_MS = 1_000
const PROCESSING_MAX_POLLS = 30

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

/** Test hook: replace the wait between processing polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

/**
 * Mastodon. Uploads images with their alt text, then posts a public status.
 * The `Idempotency-Key` is the post ID, so if a run fails after Mastodon
 * accepted the status, the retry within the hour returns that status instead
 * of posting twice.
 */
export const mastodonAdapter: PlatformAdapter = {
  channel: 'mastodon',

  async publish(post, { config, env, fetch: fetchFn = fetch }) {
    const instanceUrl = config.mastodon?.instanceUrl
    if (!instanceUrl) throw new Error('Set mastodon.instanceUrl in tecpoyotl.config.json')
    const api: Api = {
      base: instanceUrl.replace(/\/+$/, ''),
      token: requireEnv(env, 'MASTODON_TOKEN'),
      fetch: fetchFn,
    }

    const mediaIds: string[] = []
    for (const [i, item] of post.media.entries()) {
      try {
        mediaIds.push(await uploadMedia(api, item.url, item.alt, timing.sleep))
      } catch (error) {
        throw new Error(`Mastodon image ${i + 1}: ${errorMessage(error)}`)
      }
    }

    const { data } = await call<{ url?: string; uri?: string }>(api, '/api/v1/statuses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `tecpoyotl-${post.id}` },
      body: JSON.stringify({ status: post.text, media_ids: mediaIds, visibility: 'public' }),
    })
    return { url: data.url ?? data.uri }
  },
}
