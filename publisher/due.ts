import type { Channel } from '../shared/channels'
import { isDraft, type Post } from '../shared/post'
import type { StatusFile } from './status'

/** A failed channel is retried until it has failed this many times. */
export const MAX_ATTEMPTS = 3

export interface DuePost {
  post: Post
  /** Channels to publish in this run. */
  channels: Channel[]
}

/**
 * Channels to work on: pending, failed with attempts left, or `processing`
 * (a video the platform was still processing; checked every run).
 */
export function channelsToPublish(post: Post, status: StatusFile): Channel[] {
  return post.channels.filter((channel) => {
    const entry = status[channel]
    if (!entry) return true
    if (entry.state === 'processing') return true
    return entry.state === 'failed' && (entry.attempts ?? 1) < MAX_ATTEMPTS
  })
}

/**
 * Posts to publish now, oldest first: not drafts, `publishAt <= now`, and at
 * least one channel to publish.
 */
export function findDue(
  posts: readonly Post[],
  statuses: ReadonlyMap<string, StatusFile>,
  now: Date,
): DuePost[] {
  return posts
    .filter((post) => !isDraft(post) && Date.parse(post.publishAt!) <= now.getTime())
    .map((post) => ({ post, channels: channelsToPublish(post, statuses.get(post.id) ?? {}) }))
    .filter((due) => due.channels.length > 0)
    .sort((a, b) => Date.parse(a.post.publishAt!) - Date.parse(b.post.publishAt!))
}

export interface StuckChannel {
  postId: string
  channel: Channel
  since: string
}

/**
 * Channels left in `publishing`, e.g. by a run that crashed after claiming.
 * They are never retried automatically (that could post twice); a person
 * checks the platform and deletes the entry to retry.
 */
export function findStuck(statuses: ReadonlyMap<string, StatusFile>): StuckChannel[] {
  const stuck: StuckChannel[] = []
  for (const [postId, status] of statuses) {
    for (const [channel, entry] of Object.entries(status)) {
      if (entry?.state === 'publishing') {
        stuck.push({ postId, channel: channel as Channel, since: entry.at })
      }
    }
  }
  return stuck
}

/** How long to wait before a run looks again at retries and videos still processing. */
export const RECHECK_DELAY_MS = 5 * 60 * 1000

/**
 * When the publisher should next run, for the clock Worker; null when nothing
 * is waiting. A future post wakes it at its `publishAt`. A post already due
 * wakes it `dueDelayMs` from now: 0 when posts change (publish now), or
 * `RECHECK_DELAY_MS` after a run, for retries and videos still processing.
 * Stuck channels are never retried automatically, so they never wake it.
 */
export function nextWake(
  posts: readonly Post[],
  statuses: ReadonlyMap<string, StatusFile>,
  now: Date,
  dueDelayMs: number,
): Date | null {
  let next: number | null = null
  for (const post of posts) {
    if (isDraft(post)) continue
    if (channelsToPublish(post, statuses.get(post.id) ?? {}).length === 0) continue
    const publishAt = Date.parse(post.publishAt!)
    const at = publishAt > now.getTime() ? publishAt : now.getTime() + dueDelayMs
    if (next === null || at < next) next = at
  }
  return next === null ? null : new Date(next)
}
