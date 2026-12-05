/**
 * Every channel a post can go to, and the limits the validator and the UI
 * composer check against. Used by the publisher and (in step 4) the Nuxt UI.
 */
export const CHANNELS = [
  'bluesky',
  'mastodon',
  'facebook',
  'threads',
  'linkedin',
  'x',
  'instagram',
] as const

export type Channel = (typeof CHANNELS)[number]

/**
 * How a channel uses a post's `link` when the post has no media:
 * - `card`: attached as a preview card; the URL is not added to the text
 * - `text`: added to the text on its own line
 * - `none`: left out (Instagram captions don't make links clickable)
 *
 * A post with media never gets a card: `card` channels then add the link to
 * the text too.
 */
export type LinkMode = 'card' | 'text' | 'none'

export interface ChannelLimits {
  /** Max length of the final text, in graphemes. `null` = effectively unlimited. */
  maxLength: number | null
  /**
   * If set, every URL in the text counts as this many characters instead of
   * its real length (X and Mastodon shorten links when counting).
   */
  urlLength?: number
  /** Max images per post. */
  maxImages: number
  /** Whether a post needs at least one media item. */
  requiresMedia: boolean
  link: LinkMode
}

/**
 * Image limits for Instagram (carousel), Threads (carousel) and Facebook are
 * not confirmed yet; the plan says to check them when building the adapters.
 */
export const CHANNEL_LIMITS: Record<Channel, ChannelLimits> = {
  bluesky: { maxLength: 300, maxImages: 4, requiresMedia: false, link: 'card' },
  mastodon: { maxLength: 500, urlLength: 23, maxImages: 4, requiresMedia: false, link: 'text' },
  facebook: { maxLength: null, maxImages: 10, requiresMedia: false, link: 'card' },
  threads: { maxLength: 500, maxImages: 10, requiresMedia: false, link: 'text' },
  linkedin: { maxLength: 3000, maxImages: 9, requiresMedia: false, link: 'text' },
  x: { maxLength: 280, urlLength: 23, maxImages: 4, requiresMedia: false, link: 'text' },
  instagram: { maxLength: 2200, maxImages: 10, requiresMedia: true, link: 'none' },
}
