import { AtpAgent, RichText, type AppBskyEmbedExternal, type AppBskyFeedPost } from '@atproto/api'

import { download, prepareImage } from './media'
import { fetchLinkPreview } from './opengraph'
import { errorMessage, requireEnv, type PlatformAdapter, type PostToPublish } from './types'

/** Bluesky's blob limit for images and card thumbnails (lexicon `maxSize`). */
export const BLUESKY_MAX_IMAGE_BYTES = 1_000_000

type Embed = AppBskyFeedPost.Record['embed']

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

/**
 * Bluesky, on `@atproto/api`. Links and mentions in the text become facets.
 * `cardLink` becomes a link card; if the page can't be read, the URL goes
 * into the text instead so the post still goes out. Images are shrunk under
 * Bluesky's 1 MB limit when needed.
 */
export const blueskyAdapter: PlatformAdapter = {
  channel: 'bluesky',

  async publish(post, { env, fetch: fetchFn = fetch }) {
    const agent = new AtpAgent({
      service: env.BLUESKY_PDS || 'https://bsky.social',
      fetch: fetchFn,
    })
    await agent.login({
      identifier: requireEnv(env, 'BLUESKY_HANDLE'),
      password: requireEnv(env, 'BLUESKY_APP_PASSWORD'),
    })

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

    const rt = new RichText({ text })
    await rt.detectFacets(agent)
    const { uri } = await agent.post({ text: rt.text, facets: rt.facets, embed })

    const rkey = uri.split('/').pop()
    const profile = agent.session?.handle ?? agent.session?.did
    return { url: `https://bsky.app/profile/${profile}/post/${rkey}` }
  },
}
