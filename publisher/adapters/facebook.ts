import { graph, type GraphApi } from './meta'
import { errorMessage, requireEnv, type PlatformAdapter } from './types'

export const FACEBOOK_GRAPH_BASE = 'https://graph.facebook.com/v27.0'

const postUrl = (postId: string) => `https://www.facebook.com/${postId}`

/**
 * Facebook Page (Graph API, Page access token). Facebook fetches images from
 * their public URLs itself (4 MB max per photo).
 *
 * - No images: a feed post; `cardLink` goes in `link` and Facebook builds the card.
 * - One image: a published photo with the text as its caption.
 * - Several: each photo uploaded unpublished, then one feed post attaching them.
 *
 * There is no idempotency key, so a retry after Facebook accepted the post but
 * the response was lost posts twice; the claim step makes that rare.
 */
export const facebookAdapter: PlatformAdapter = {
  channel: 'facebook',

  async publish(post, { config, env, fetch: fetchFn = fetch }) {
    const pageId = config.facebook?.pageId
    if (!pageId) throw new Error('Set facebook.pageId in tecpoyotl.config.json')
    const api: GraphApi = {
      base: FACEBOOK_GRAPH_BASE,
      token: requireEnv(env, 'FACEBOOK_PAGE_TOKEN'),
      fetch: fetchFn,
      label: 'Facebook',
    }

    if (post.media.length === 0) {
      const { id } = await graph<{ id: string }>(api, 'POST', `/${pageId}/feed`, {
        message: post.text,
        link: post.cardLink,
      })
      return { url: postUrl(id) }
    }

    if (post.media.length === 1) {
      const [image] = post.media as [{ url: string; alt: string }]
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
}
