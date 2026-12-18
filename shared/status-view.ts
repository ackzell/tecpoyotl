import type { Channel } from './channels'
import { channelsToPublish } from './due'
import { mediaUrlResolver } from './media-url'
import { isDraft, mediaKind, type MediaKind, type Post } from './post'
import { rollUp, type ChannelState, type PostState } from './rollup'
import { channelState, parseStatusFile, type StatusFile } from './status'
import { checkPost } from './validate'

/** What the UI's server reads from the repo: files as text, parsed in the page. */
export interface RepoFiles {
  /** `owner/name` and branch the files come from, for media URLs. */
  repo: string
  branch: string
  posts: { id: string; text: string }[]
  statuses: { id: string; text: string }[]
  /** Every file path under `media/`. */
  media: string[]
}

export interface ChannelView {
  channel: Channel
  state: ChannelState
  /** When the state was written, ISO UTC. */
  at?: string
  url?: string
  error?: string
  attempts?: number
  /** Failed, and the publisher will try again. */
  willRetry: boolean
  /** Left in `publishing` by a run that died; needs a person. */
  stuck: boolean
}

/** What the post says, as written in its file. */
export interface PostContent {
  /** The text of every channel without its own; unset when no channel uses it. */
  body?: string
  /** Channels with their own text. */
  overrides: { channel: Channel; text: string }[]
  link?: string
  media: { url: string; alt: string; kind: MediaKind }[]
}

export interface PostView {
  id: string
  publishAt?: string
  state: PostState | 'draft'
  /** Past its `publishAt` and not started. */
  overdue: boolean
  content: PostContent
  channels: ChannelView[]
}

export interface StatusView {
  /** Newest first; posts without a date on top. */
  posts: PostView[]
  /** Posts the publisher skips, and status files that stop it. */
  problems: { file: string; errors: string[] }[]
}

/** A publish run is killed after 15 minutes (`timeout-minutes` in publish.yml). */
export const STUCK_AFTER_MS = 15 * 60 * 1000

function postContent(post: Post, mediaUrl: (src: string) => string): PostContent {
  const usesBody = post.channels.some((channel) => post.text[channel] === undefined)
  return {
    body: (usesBody && post.body) || undefined,
    overrides: post.channels.flatMap((channel) => {
      const text = post.text[channel]
      return text === undefined ? [] : [{ channel, text }]
    }),
    link: post.link,
    media: post.media.map((item) => ({
      url: mediaUrl(item.src),
      alt: item.alt,
      kind: mediaKind(item),
    })),
  }
}

export function buildStatusView(files: RepoFiles, now: Date): StatusView {
  const problems: StatusView['problems'] = []
  const media = new Set(files.media)
  const mediaUrl = mediaUrlResolver(files.repo, files.branch)

  // null: a broken file, so the post's real state is unknown.
  const statuses = new Map<string, StatusFile | null>()
  for (const { id, text } of files.statuses) {
    const result = parseStatusFile(text)
    statuses.set(id, result.ok ? result.status : null)
    if (!result.ok) {
      const errors = [`${result.error}. Nothing publishes until this is fixed.`]
      problems.push({ file: `status/${id}.json`, errors })
    }
  }

  const posts: PostView[] = []
  for (const { id, text } of files.posts) {
    const result = checkPost(id, text, { fileExists: (path) => media.has(path) })
    if (!result.ok) {
      problems.push({ file: `posts/${id}.md`, errors: result.errors })
      continue
    }
    const { post } = result
    const status = statuses.get(id) ?? (statuses.has(id) ? null : {})
    if (!status) continue

    const draft = isDraft(post)
    const toPublish = draft ? [] : channelsToPublish(post, status)
    const state = rollUp(post.channels.map((channel) => channelState(status, channel)))
    posts.push({
      id,
      publishAt: post.publishAt,
      state: draft && state === 'scheduled' ? 'draft' : state,
      overdue: !draft && state === 'scheduled' && Date.parse(post.publishAt!) < now.getTime(),
      content: postContent(post, mediaUrl),
      channels: post.channels.map((channel) => {
        const entry = status[channel]
        return {
          channel,
          state: channelState(status, channel),
          at: entry?.at,
          url: entry?.url,
          error: entry?.error,
          attempts: entry?.attempts,
          willRetry: entry?.state === 'failed' && toPublish.includes(channel),
          stuck:
            entry?.state === 'publishing' && now.getTime() - Date.parse(entry.at) > STUCK_AFTER_MS,
        }
      }),
    })
  }

  const time = (post: PostView) => (post.publishAt ? Date.parse(post.publishAt) : Infinity)
  // Not a subtraction: Infinity - Infinity is NaN.
  posts.sort((a, b) => (time(a) === time(b) ? 0 : time(a) < time(b) ? 1 : -1))
  return { posts, problems }
}
