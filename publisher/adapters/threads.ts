import { graph, type GraphApi, type Params } from './meta'
import {
  errorMessage,
  FinalError,
  requireEnv,
  type PlatformAdapter,
  type PublishContext,
} from './types'

export const THREADS_GRAPH_BASE = 'https://graph.threads.com/v1.0'

/** How long to wait for a container to be ready (Meta suggests ~30 s for media). */
const STATUS_POLL_MS = 5_000
const STATUS_MAX_POLLS = 24
/** A video container gets about a minute in one run; a later run checks again. */
const VIDEO_MAX_POLLS = 12

/** Test hook: replace the wait between status polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

type ContainerStatus = 'FINISHED' | 'IN_PROGRESS' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'

/**
 * Check a container up to `polls` more times. True once FINISHED, false
 * while still IN_PROGRESS; throws on ERROR or EXPIRED, and on PUBLISHED
 * (published by an earlier run that didn't record it).
 */
async function containerReady(api: GraphApi, id: string, polls: number): Promise<boolean> {
  for (let i = 0; ; i++) {
    const { status, error_message } = await graph<{
      status?: ContainerStatus
      error_message?: string
    }>(api, 'GET', `/${id}`, { fields: 'status,error_message' })
    if (status === 'FINISHED' || status === undefined) return true
    if (status === 'PUBLISHED') {
      throw new FinalError(`Threads container ${id} is already published; check Threads`)
    }
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`Threads container ${status}${error_message ? `: ${error_message}` : ''}`)
    }
    if (i >= polls) return false
    await timing.sleep(STATUS_POLL_MS)
  }
}

/** Wait until a container is FINISHED; throws on ERROR, EXPIRED or timeout. */
async function waitUntilReady(api: GraphApi, id: string) {
  if (!(await containerReady(api, id, STATUS_MAX_POLLS))) {
    throw new Error('Threads container is still processing; giving up')
  }
}

function apiFor({ config, env, fetch: fetchFn = fetch }: PublishContext) {
  const userId = config.threads?.userId
  if (!userId) throw new Error('Set threads.userId in tecpoyotl.config.json')
  const api: GraphApi = {
    base: THREADS_GRAPH_BASE,
    token: requireEnv(env, 'THREADS_TOKEN'),
    fetch: fetchFn,
    label: 'Threads',
  }
  return { api, userId }
}

/** Publish a FINISHED container and read the post's permalink. */
async function publishContainer(api: GraphApi, userId: string, creationId: string) {
  const { id } = await graph<{ id: string }>(api, 'POST', `/${userId}/threads_publish`, {
    creation_id: creationId,
  })

  // The post is out; a failed permalink lookup must not mark it failed.
  try {
    const { permalink } = await graph<{ permalink?: string }>(api, 'GET', `/${id}`, {
      fields: 'permalink',
    })
    return { url: permalink }
  } catch {
    return {}
  }
}

async function createContainer(api: GraphApi, userId: string, params: Params) {
  const { id } = await graph<{ id: string }>(api, 'POST', `/${userId}/threads`, params)
  await waitUntilReady(api, id)
  return id
}

/**
 * Threads (Threads API, long-lived token renewed by hand). Each post is a
 * container that is then published: TEXT, IMAGE, VIDEO, or CAROUSEL (2–20
 * images, each its own item container). Threads fetches media from their
 * public URLs (images JPEG/PNG, 8 MB max; video MOV/MP4, 1 GB, 5 minutes). A
 * video container that is still IN_PROGRESS after about a minute is left to
 * a later run (Meta suggests checking once a minute, up to 5 minutes). The link is already in the text; Threads makes the
 * first link of a text post its preview.
 *
 * There is no idempotency key; the claim step makes a double post rare.
 */
export const threadsAdapter: PlatformAdapter = {
  channel: 'threads',

  async publish(post, context) {
    const { api, userId } = apiFor(context)

    const [video] = post.media
    if (video?.type === 'video') {
      const { id } = await graph<{ id: string }>(api, 'POST', `/${userId}/threads`, {
        media_type: 'VIDEO',
        video_url: video.url,
        alt_text: video.alt,
        text: post.text || undefined,
      })
      if (!(await containerReady(api, id, VIDEO_MAX_POLLS)))
        return { processing: { containerId: id } }
      return publishContainer(api, userId, id)
    }

    let creationId: string
    if (post.media.length === 0) {
      creationId = await createContainer(api, userId, { media_type: 'TEXT', text: post.text })
    } else if (post.media.length === 1) {
      const image = post.media[0]!
      creationId = await createContainer(api, userId, {
        media_type: 'IMAGE',
        image_url: image.url,
        alt_text: image.alt,
        text: post.text || undefined,
      })
    } else {
      const children: string[] = []
      for (const [i, image] of post.media.entries()) {
        try {
          children.push(
            await createContainer(api, userId, {
              media_type: 'IMAGE',
              image_url: image.url,
              alt_text: image.alt,
              is_carousel_item: true,
            }),
          )
        } catch (error) {
          throw new Error(`Threads image ${i + 1}: ${errorMessage(error)}`)
        }
      }
      creationId = await createContainer(api, userId, {
        media_type: 'CAROUSEL',
        children: children.join(','),
        text: post.text || undefined,
      })
    }

    return publishContainer(api, userId, creationId)
  },

  async resume(_post, { containerId }, context) {
    if (!containerId) throw new Error('Threads: nothing to resume')
    const { api, userId } = apiFor(context)
    if (!(await containerReady(api, containerId, 0))) return { processing: { containerId } }
    return publishContainer(api, userId, containerId)
  },
}
