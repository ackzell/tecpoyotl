import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { CHANNELS } from './channels'

/** A file committed under `media/`, or an https URL. */
const mediaSrc = z
  .string()
  .refine((s) => s.startsWith('media/') || /^https:\/\/\S+$/.test(s), {
    message: 'must be a path under media/ or an https:// URL',
  })
  .refine((s) => !s.split('/').includes('..'), { message: 'must not contain ..' })

export const mediaItemSchema = z.strictObject({
  src: mediaSrc,
  alt: z.string().trim().min(1, 'alt text is required'),
  /** Only needed when the extension doesn't say (e.g. a URL without one). */
  type: z.enum(['image', 'video']).optional(),
})

export const channelSchema = z.enum(CHANNELS)

/** The frontmatter of a file in `posts/`. Unknown keys are errors, to catch typos. */
export const postFrontmatterSchema = z.strictObject({
  publishAt: z.iso
    .datetime({ offset: true, error: 'must be an ISO time with a UTC offset' })
    .optional(),
  channels: z
    .array(channelSchema)
    .min(1, 'pick at least one channel')
    .refine((cs) => new Set(cs).size === cs.length, { message: 'lists a channel twice' }),
  link: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' }).optional(),
  media: z.array(mediaItemSchema).default([]),
  text: z.partialRecord(channelSchema, z.string().trim().min(1)).default({}),
  draft: z.boolean().optional(),
})

export type PostFrontmatter = z.infer<typeof postFrontmatterSchema>
export type MediaItem = z.infer<typeof mediaItemSchema>
export type MediaKind = 'image' | 'video'

const VIDEO_EXTENSION = /\.(mp4|m4v|mov|webm)$/i

/** A media item's kind: its `type`, else video by extension, else image. */
export function mediaKind(item: Pick<MediaItem, 'src' | 'type'>): MediaKind {
  if (item.type) return item.type
  const path = item.src.split(/[?#]/, 1)[0]!
  return VIDEO_EXTENSION.test(path) ? 'video' : 'image'
}

export interface Post extends PostFrontmatter {
  /** The filename without `.md`. */
  id: string
  body: string
}

export type ParseResult = { ok: true; post: Post } | { ok: false; errors: string[] }

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/

/**
 * Parse a post file. Uses YAML 1.2, so an unquoted `publishAt` stays a string
 * and keeps its offset. The body is trimmed but otherwise kept as written.
 */
export function parsePost(id: string, source: string): ParseResult {
  const match = FRONTMATTER.exec(source)
  if (!match) {
    return { ok: false, errors: ['missing frontmatter (the file must start with ---)'] }
  }
  const [, yamlText = '', rawBody = ''] = match

  let data: unknown
  try {
    data = parseYaml(yamlText)
  } catch (err) {
    return { ok: false, errors: [`invalid YAML: ${(err as Error).message}`] }
  }

  const result = postFrontmatterSchema.safeParse(data ?? {})
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((i) =>
        i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message,
      ),
    }
  }

  const post: Post = { id, ...result.data, body: rawBody.trim() }
  const errors = checkTextOverrides(post)
  return errors.length ? { ok: false, errors } : { ok: true, post }
}

/** A `text.<channel>` override for a channel the post doesn't go to is likely a mistake. */
function checkTextOverrides(post: Post): string[] {
  return Object.keys(post.text)
    .filter((c) => !post.channels.includes(c as Post['channels'][number]))
    .map((c) => `text.${c}: ${c} is not in channels`)
}

/** A draft never publishes: `draft: true`, or no `publishAt`. */
export function isDraft(post: Post): boolean {
  return post.draft === true || post.publishAt === undefined
}
