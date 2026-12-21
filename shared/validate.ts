import { CHANNEL_LIMITS, type Channel, type ChannelLimits } from './channels'
import { mediaKind, parsePost, type ParseResult, type Post } from './post'

/** Where `link` ends up on a channel, for this post. */
export function linkPlacement(post: Post, channel: Channel): 'card' | 'text' | 'none' {
  if (!post.link) return 'none'
  const mode = CHANNEL_LIMITS[channel].link
  // A post with media never gets a card: the link goes into the text instead.
  if (mode === 'card' && post.media.length > 0) return 'text'
  return mode
}

/**
 * The text a channel publishes: its override or the body, plus the link on
 * its own line where the channel adds it to the text.
 */
export function channelText(post: Post, channel: Channel): string {
  const text = post.text[channel] ?? post.body
  if (post.link && linkPlacement(post, channel) === 'text') {
    return text ? `${text}\n\n${post.link}` : post.link
  }
  return text
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const URL_PATTERN = /https?:\/\/\S+/g

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u
const utf8 = new TextEncoder()

type CountOptions = Pick<
  ChannelLimits,
  'urlLength' | 'emojiAsBytes' | 'emojiLength' | 'newlineLength'
>

function graphemes(
  text: string,
  { emojiAsBytes, emojiLength, newlineLength }: CountOptions,
): number {
  let n = 0
  for (const { segment } of segmenter.segment(text)) {
    if (newlineLength !== undefined && (segment === '\n' || segment === '\r\n')) n += newlineLength
    else if (EMOJI.test(segment) && emojiAsBytes) n += utf8.encode(segment).length
    else if (EMOJI.test(segment) && emojiLength !== undefined) n += emojiLength
    else n += 1
  }
  return n
}

/**
 * Length of a text as a channel counts it: graphemes, with each URL counted
 * as `urlLength` where the channel shortens links. Right for Spanish and
 * English (accented letters, ñ, ¿ and ¡ count as one, even when decomposed).
 * X weighs some scripts (e.g. CJK) double; we don't post in those, so that
 * is not modelled. With `emojiAsBytes`, each emoji counts as its UTF-8
 * byte length, as Threads counts it; with `emojiLength`, each emoji counts
 * that much, as X counts it (2); with `newlineLength`, each line break
 * counts that much, as Instagram (through Buffer) counts it.
 */
export function textLength(text: string, limits: CountOptions): number {
  if (limits.urlLength === undefined) return graphemes(text, limits)
  const urls = text.match(URL_PATTERN) ?? []
  const rest = text.replace(URL_PATTERN, '')
  return graphemes(rest, limits) + urls.length * limits.urlLength
}

/** Distinct URLs in a text. */
export function countLinks(text: string): number {
  return new Set(text.match(URL_PATTERN)).size
}

export interface ValidateOptions {
  /** Whether a repo path (e.g. `media/2026-12-12-ep42/guest.jpg`) exists. */
  fileExists?: (path: string) => boolean
}

/**
 * Checks beyond the schema: each channel's text length and image count,
 * Instagram's media requirement, the video rules, and that repo media files
 * exist. Returns a list of errors; empty means the post is valid.
 */
export function validatePost(post: Post, options: ValidateOptions = {}): string[] {
  const errors: string[] = []
  const images = post.media.filter((m) => mediaKind(m) === 'image').length
  const videos = post.media.filter((m) => mediaKind(m) === 'video')

  for (const video of videos) {
    if (!video.src.startsWith('https://')) {
      errors.push(`media: ${video.src}: videos stay out of Git; use an https URL`)
    }
  }
  if (videos.length > 0 && post.media.length > 1) {
    errors.push('media: a post with a video holds only that video')
  }

  for (const channel of post.channels) {
    const limits = CHANNEL_LIMITS[channel]
    const text = channelText(post, channel)

    if (!text.trim() && post.media.length === 0) {
      errors.push(`${channel}: nothing to post (no text and no media)`)
    }
    if (limits.maxLength !== null) {
      const length = textLength(text, limits)
      if (length > limits.maxLength) {
        errors.push(`${channel}: text is ${length} characters, the limit is ${limits.maxLength}`)
      }
    }
    if (limits.maxLinks !== undefined) {
      const links = countLinks(text)
      if (links > limits.maxLinks) {
        errors.push(`${channel}: ${links} links, the limit is ${limits.maxLinks}`)
      }
    }
    if (limits.requiresMedia && post.media.length === 0) {
      errors.push(`${channel}: needs an image or a video`)
    }
    if (images > limits.maxImages) {
      errors.push(`${channel}: ${images} images, the limit is ${limits.maxImages}`)
    }
  }

  if (options.fileExists) {
    for (const item of post.media) {
      if (item.src.startsWith('media/') && !options.fileExists(item.src)) {
        errors.push(`media: ${item.src} does not exist`)
      }
    }
  }

  return errors
}

const POST_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Everything a post file must pass to be published: filename, schema and `validatePost`. */
export function checkPost(id: string, source: string, options: ValidateOptions = {}): ParseResult {
  if (!POST_ID.test(id)) {
    return { ok: false, errors: ['filename: use only letters, digits, ".", "_" and "-"'] }
  }
  const result = parsePost(id, source)
  if (!result.ok) return result
  const errors = validatePost(result.post, options)
  return errors.length ? { ok: false, errors } : result
}
