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
  /** Count each emoji as this many characters (X counts 2). */
  emojiLength?: number
  /** Count each line break as this many characters (Instagram counts 2). */
  newlineLength?: number
  /** Max distinct links in the final text. */
  maxLinks?: number
  /** Max images per post. */
  maxImages: number
  /**
   * Video limits as documented; `null` where no source gives one. A post
   * holds at most one video, and then nothing else. Duration isn't checked
   * (that needs the file); the publisher checks size where it downloads the
   * video (Bluesky, Mastodon), the platform checks it everywhere else.
   */
  video: VideoLimits
  /** Whether a post needs at least one media item. */
  requiresMedia: boolean
  link: LinkMode
}

export interface VideoLimits {
  maxBytes: number | null
  maxSeconds: number | null
}

const MB = 1024 * 1024

/** Buffer takes uploads up to 1 GB, whatever the network allows (Buffer docs, Dec 2026). */
const BUFFER_MAX_VIDEO_BYTES = 1024 * MB

/**
 * Threads: 500 characters with emoji counted as UTF-8 bytes, at most 5 links,
 * carousels of up to 20 (Meta docs, Dec 2026). Facebook documents no limit
 * for multi-photo posts; 10 is our own cap.
 *
 * LinkedIn, X and Instagram go through Buffer, which checks text limits when
 * a post is created (Buffer docs, Dec 2026): Instagram 2,196 with each line
 * break counted as 2. Buffer documents no image counts; LinkedIn 9 and
 * Instagram 10 are our own caps until a real post shows more work.
 *
 * Video (collected Dec 2026, step 3):
 * - Bluesky: 300 MB (`app.bsky.embed.video` lexicon), 10 minutes (announced
 *   Aug 2026), mp4 only (`app.bsky.video.uploadVideo`).
 * - Mastodon: 99 MB on mastodon.online (`video_size_limit` from
 *   `/api/v2/instance`); other instances differ. No duration limit.
 * - Facebook: the Graph API docs give no limits for Page videos.
 * - Threads: 1 GB, 5 minutes, MOV or MP4 (Threads API docs).
 * - X: 20 minutes on a post (X API docs); Buffer caps the file at 1 GB.
 * - LinkedIn: no official figure found; Buffer caps the file at 1 GB.
 * - Instagram: a video becomes a Reel, 15 minutes and 300 MB (Meta's IG
 *   User Media reference).
 */
export const CHANNEL_LIMITS: Record<Channel, ChannelLimits> = {
  bluesky: {
    maxLength: 300,
    maxImages: 4,
    video: { maxBytes: 300 * MB, maxSeconds: 600 },
    requiresMedia: false,
    link: 'card',
  },
  mastodon: {
    maxLength: 500,
    urlLength: 23,
    maxImages: 4,
    video: { maxBytes: 103_809_024, maxSeconds: null },
    requiresMedia: false,
    link: 'text',
  },
  facebook: {
    maxLength: null,
    maxImages: 10,
    video: { maxBytes: null, maxSeconds: null },
    requiresMedia: false,
    link: 'card',
  },
  threads: {
    maxLength: 500,
    emojiAsBytes: true,
    maxLinks: 5,
    maxImages: 20,
    video: { maxBytes: 1024 * MB, maxSeconds: 300 },
    requiresMedia: false,
    link: 'text',
  },
  linkedin: {
    maxLength: 3000,
    maxImages: 9,
    video: { maxBytes: BUFFER_MAX_VIDEO_BYTES, maxSeconds: null },
    requiresMedia: false,
    link: 'card',
  },
  x: {
    maxLength: 280,
    urlLength: 23,
    emojiLength: 2,
    maxImages: 4,
    video: { maxBytes: BUFFER_MAX_VIDEO_BYTES, maxSeconds: 1200 },
    requiresMedia: false,
    link: 'text',
  },
  instagram: {
    maxLength: 2196,
    newlineLength: 2,
    maxImages: 10,
    video: { maxBytes: 300 * MB, maxSeconds: 900 },
    requiresMedia: true,
    link: 'none',
  },
}
