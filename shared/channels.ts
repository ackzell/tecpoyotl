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
  /** Count each emoji as its UTF-8 byte length (Threads does). */
  emojiAsBytes?: boolean
  /** Count each line break as this many characters (Instagram counts 2). */
  newlineLength?: number
  /** Max distinct links in the final text. */
  maxLinks?: number
  /** Max images per post. */
  maxImages: number
  /** Whether a post needs at least one media item. */
  requiresMedia: boolean
  link: LinkMode
}

/**
 * Threads: 500 characters with emoji counted as UTF-8 bytes, at most 5 links,
 * carousels of up to 20 (Meta docs, Dec 2026). Facebook documents no limit
 * for multi-photo posts; 10 is our own cap.
 *
 * LinkedIn, X and Instagram go through Buffer, which checks text limits when
 * a post is created (Buffer docs, Dec 2026): Instagram 2,196 with each line
 * break counted as 2. Buffer documents no image counts; LinkedIn 9 and
 * Instagram 10 are our own caps until a real post shows more work.
 */
export const CHANNEL_LIMITS: Record<Channel, ChannelLimits> = {
  bluesky: { maxLength: 300, maxImages: 4, requiresMedia: false, link: 'card' },
  mastodon: { maxLength: 500, urlLength: 23, maxImages: 4, requiresMedia: false, link: 'text' },
  facebook: { maxLength: null, maxImages: 10, requiresMedia: false, link: 'card' },
  threads: {
    maxLength: 500,
    emojiAsBytes: true,
    maxLinks: 5,
    maxImages: 20,
    requiresMedia: false,
    link: 'text',
  },
  linkedin: { maxLength: 3000, maxImages: 9, requiresMedia: false, link: 'card' },
  x: { maxLength: 280, urlLength: 23, maxImages: 4, requiresMedia: false, link: 'text' },
  instagram: {
    maxLength: 2196,
    newlineLength: 2,
    maxImages: 10,
    requiresMedia: true,
    link: 'none',
  },
}
