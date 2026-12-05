import { graph, type GraphApi, type Params } from './meta'
import { errorMessage, requireEnv, type PlatformAdapter } from './types'

export const THREADS_GRAPH_BASE = 'https://graph.threads.com/v1.0'

/** How long to wait for a container to be ready (Meta suggests ~30 s for media). */
const STATUS_POLL_MS = 5_000
const STATUS_MAX_POLLS = 24

/** Test hook: replace the wait between status polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

type ContainerStatus = 'FINISHED' | 'IN_PROGRESS' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'

/** Wait until a container is FINISHED; throws on ERROR, EXPIRED or timeout. */
async function waitUntilReady(api: GraphApi, id: string) {
  for (let i = 0; ; i++) {
    const { status, error_message } = await graph<{
      status?: ContainerStatus
      error_message?: string
    }>(api, 'GET', `/${id}`, { fields: 'status,error_message' })
    if (status === 'FINISHED' || status === undefined) return
    if (status === 'ERROR' || status === 'EXPIRED') {
      throw new Error(`Threads container ${status}${error_message ? `: ${error_message}` : ''}`)
    }
    if (i >= STATUS_MAX_POLLS) throw new Error('Threads container is still processing; giving up')
    await timing.sleep(STATUS_POLL_MS)
  }
}

async function createContainer(api: GraphApi, userId: string, params: Params) {
  const { id } = await graph<{ id: string }>(api, 'POST', `/${userId}/threads`, params)
  await waitUntilReady(api, id)
  return id
}

/**
 * Threads (Threads API, long-lived token renewed by hand). Each post is a
 * container that is then published: TEXT, IMAGE, or CAROUSEL (2–20 images,
 * each its own item container). Threads fetches images from their public URLs
 * (JPEG/PNG, 8 MB max). The link is already in the text; Threads makes the
 * first link of a text post its preview.
 *
 * There is no idempotency key; the claim step makes a double post rare.
 */
export const threadsAdapter: PlatformAdapter = {
  channel: 'threads',

  async publish(post, { config, env, fetch: fetchFn = fetch }) {
    const userId = config.threads?.userId
    if (!userId) throw new Error('Set threads.userId in tecpoyotl.config.json')
    const api: GraphApi = {
      base: THREADS_GRAPH_BASE,
      token: requireEnv(env, 'THREADS_TOKEN'),
      fetch: fetchFn,
      label: 'Threads',
    }

    let creationId: string
    if (post.media.length === 0) {
      creationId = await createContainer(api, userId, { media_type: 'TEXT', text: post.text })
    } else if (post.media.length === 1) {
      const [image] = post.media as [{ url: string; alt: string }]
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
  },
}
