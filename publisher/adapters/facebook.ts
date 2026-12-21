import { graph, type GraphApi } from './meta'
import { errorMessage, requireEnv, type PlatformAdapter, type PublishContext } from './types'

export const FACEBOOK_GRAPH_BASE = 'https://graph.facebook.com/v27.0'

const postUrl = (postId: string) => `https://www.facebook.com/${postId}`

/** How long a run waits for a video before leaving it to the next run. */
const VIDEO_POLL_MS = 5_000
const VIDEO_MAX_POLLS = 12

/** Test hook: replace the wait between video status polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

interface Phase {
  status?: string
  error?: { message?: string }
}

interface VideoStatus {
  status?: {
    video_status?: string
    processing_phase?: Phase
    publishing_phase?: Phase
  }
  permalink_url?: string
}

/**
 * Check a Page video up to `polls` more times. Returns its URL once
 * processed and published, or `undefined` while Facebook is still working;
 * throws if processing failed.
 */
async function videoDone(
  api: GraphApi,
  pageId: string,
  videoId: string,
  polls: number,
): Promise<string | undefined> {
  for (let i = 0; ; i++) {
    const { status, permalink_url } = await graph<VideoStatus>(api, 'GET', `/${videoId}`, {
      fields: 'status,permalink_url',
    })
    const failed = [status?.processing_phase, status?.publishing_phase].find((p) => p?.error)
    if (status?.video_status === 'error' || failed) {
      throw new Error(
        `Facebook video ${videoId} failed: ${failed?.error?.message ?? 'processing error'}`,
      )
    }
    const published = (status?.publishing_phase?.status ?? 'complete') === 'complete'
    if (!status || (status.video_status === 'ready' && published)) {
      if (permalink_url?.startsWith('/')) return `https://www.facebook.com${permalink_url}`
      return permalink_url ?? `https://www.facebook.com/${pageId}/videos/${videoId}`
    }
    if (i >= polls) return undefined
    await timing.sleep(VIDEO_POLL_MS)
  }
}

function apiFor({ config, env, fetch: fetchFn = fetch }: PublishContext) {
  const pageId = config.facebook?.pageId
  if (!pageId) throw new Error('Set facebook.pageId in tecpoyotl.config.json')
  const api: GraphApi = {
    base: FACEBOOK_GRAPH_BASE,
    token: requireEnv(env, 'FACEBOOK_PAGE_TOKEN'),
    fetch: fetchFn,
    label: 'Facebook',
  }
  return { api, pageId }
}

/**
 * Facebook Page (Graph API, Page access token). Facebook fetches images from
 * their public URLs itself (4 MB max per photo).
 *
 * - No images: a feed post; `cardLink` goes in `link` and Facebook builds the card.
 * - One image: a published photo with the text as its caption.
 * - Several: each photo uploaded unpublished, then one feed post attaching them.
 * - A video: a Page video from its URL (`file_url`), with the text as its
 *   description. Facebook publishes it once processed; if that takes over
 *   about a minute, a later run checks on it.
 *
 * There is no idempotency key, so a retry after Facebook accepted the post but
 * the response was lost posts twice; the claim step makes that rare.
 */
export const facebookAdapter: PlatformAdapter = {
  channel: 'facebook',

  async publish(post, context) {
    const { api, pageId } = apiFor(context)

    const [video] = post.media
    if (video?.type === 'video') {
      const { id } = await graph<{ id: string }>(api, 'POST', `/${pageId}/videos`, {
        file_url: video.url,
        description: post.text || undefined,
      })
      const url = await videoDone(api, pageId, id, VIDEO_MAX_POLLS)
      return url ? { url } : { processing: { videoId: id } }
    }

    if (post.media.length === 0) {
      const { id } = await graph<{ id: string }>(api, 'POST', `/${pageId}/feed`, {
        message: post.text,
        link: post.cardLink,
      })
      return { url: postUrl(id) }
    }

    if (post.media.length === 1) {
      const image = post.media[0]!
      const { id, post_id } = await graph<{ id: string; post_id?: string }>(
        api,
        'POST',
        `/${pageId}/photos`,
        { url: image.url, caption: post.text, alt_text_custom: image.alt },
      )
      return { url: postUrl(post_id ?? id) }
    }

    const photoIds: string[] = []
    for (const [i, image] of post.media.entries()) {
      try {
        const { id } = await graph<{ id: string }>(api, 'POST', `/${pageId}/photos`, {
          url: image.url,
          alt_text_custom: image.alt,
          published: false,
        })
        photoIds.push(id)
      } catch (error) {
        throw new Error(`Facebook image ${i + 1}: ${errorMessage(error)}`)
      }
    }
    const attached: Record<string, string> = {}
    for (const [i, id] of photoIds.entries()) {
      attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })
    }
    const { id } = await graph<{ id: string }>(api, 'POST', `/${pageId}/feed`, {
      message: post.text,
      ...attached,
    })
    return { url: postUrl(id) }
  },

  async resume(_post, { videoId }, context) {
    if (!videoId) throw new Error('Facebook: nothing to resume')
    const { api, pageId } = apiFor(context)
    const url = await videoDone(api, pageId, videoId, 0)
    return url ? { url } : { processing: { videoId } }
  },
}
