import type { Channel } from '../shared/channels'
import { mediaKind, type Post } from '../shared/post'
import { channelText, linkPlacement } from '../shared/validate'
import {
  FinalError,
  type PlatformAdapter,
  type PostToPublish,
  type Processing,
  type PublishContext,
} from './adapters/types'
import { findDue, MAX_ATTEMPTS } from '../shared/due'
import type { ChannelStatus, StatusFile } from '../shared/status'

/** Env vars holding secrets; their values are scrubbed from stored errors. */
export const SECRET_ENV_NAMES = [
  'BLUESKY_HANDLE',
  'BLUESKY_APP_PASSWORD',
  'MASTODON_TOKEN',
  'FACEBOOK_PAGE_TOKEN',
  'THREADS_TOKEN',
  'BUFFER_API_KEY',
  'WAKE_SECRET',
] as const

const MAX_ERROR_LENGTH = 500

/** A video still processing after this long fails, without retries. */
export const PROCESSING_TIMEOUT_MS = 60 * 60 * 1000

export interface Store {
  writeStatus(postId: string, status: StatusFile): void
  /** Commit the given posts' status files and push. Throws if the push fails. */
  commit(postIds: string[], message: string): Promise<void>
}

export interface RunOptions {
  posts: readonly Post[]
  statuses: ReadonlyMap<string, StatusFile>
  adapters: Partial<Record<Channel, PlatformAdapter>>
  context: PublishContext
  store: Store
  /** Turns a media `src` into a public URL. */
  resolveMediaUrl: (src: string) => string
  now?: () => Date
  /** Print what would be published; call no API and write nothing. */
  dryRun?: boolean
}

export interface ChannelOutcome {
  postId: string
  channel: Channel
  ok: boolean
  url?: string
  /** Set when the platform is still processing a video; `ok` is true. */
  processing?: Processing
  error?: string
  /** Set when retrying won't help or could post twice. */
  final?: boolean
}

export interface PlannedChannel {
  postId: string
  channel: Channel
  post?: PostToPublish
  /** The run would check on a video still processing, not start over. */
  resume?: boolean
  error?: string
}

export interface RunReport {
  outcomes: ChannelOutcome[]
  planned: PlannedChannel[]
  /** Posts whose results were published but could not be committed. */
  commitErrors: { postId: string; error: string }[]
}

export function buildPost(
  post: Post,
  channel: Channel,
  resolveMediaUrl: (src: string) => string,
): PostToPublish {
  return {
    id: post.id,
    text: channelText(post, channel),
    cardLink: linkPlacement(post, channel) === 'card' ? post.link : undefined,
    media: post.media.map((m) => ({
      url: resolveMediaUrl(m.src),
      alt: m.alt,
      type: mediaKind(m),
    })),
  }
}

/** An error message safe to store in a public status file. */
export function safeError(error: unknown, env: NodeJS.ProcessEnv): string {
  let message = error instanceof Error ? error.message : String(error)
  for (const name of SECRET_ENV_NAMES) {
    const value = env[name]
    if (value && value.length >= 4) message = message.split(value).join('***')
  }
  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH)}…` : message
}

/**
 * One publisher run: find due posts, claim their channels (write
 * `publishing`, commit, push), then publish each post and commit its results.
 * A crash after the claim leaves channels in `publishing` instead of posting
 * twice on the next run.
 */
export async function run(options: RunOptions): Promise<RunReport> {
  const now = options.now ?? (() => new Date())
  const report: RunReport = { outcomes: [], planned: [], commitErrors: [] }
  const due = findDue(options.posts, options.statuses, now())
  if (due.length === 0) return report

  if (options.dryRun) {
    for (const { post, channels } of due) {
      for (const channel of channels) {
        if (!options.adapters[channel]) {
          report.planned.push({ postId: post.id, channel, error: `No adapter for ${channel} yet` })
          continue
        }
        try {
          report.planned.push({
            postId: post.id,
            channel,
            post: buildPost(post, channel, options.resolveMediaUrl),
            resume: options.statuses.get(post.id)?.[channel]?.state === 'processing' || undefined,
          })
        } catch (error) {
          report.planned.push({ postId: post.id, channel, error: safeError(error, {}) })
        }
      }
    }
    return report
  }

  // Claim every due channel in one commit before calling any API.
  const working = new Map<string, StatusFile>()
  const claimedAt = now().toISOString()
  for (const { post, channels } of due) {
    const status: StatusFile = { ...options.statuses.get(post.id) }
    for (const channel of channels) {
      const { attempts, processing, since } = status[channel] ?? {}
      // A processing entry keeps its IDs, so a crash leaves them for a person to check.
      status[channel] = { state: 'publishing', at: claimedAt, attempts, processing, since }
    }
    working.set(post.id, status)
    options.store.writeStatus(post.id, status)
  }
  const ids = due.map((d) => d.post.id)
  await options.store.commit(ids, `status: claim ${ids.join(', ')}`)

  for (const { post, channels } of due) {
    const status = working.get(post.id)!
    const previous = options.statuses.get(post.id) ?? {}
    const marks: string[] = []

    for (const channel of channels) {
      const before = previous[channel]
      const outcome = await publishChannel(post, channel, before, options)
      const at = now().toISOString()
      const since = before?.state === 'processing' ? (before.since ?? before.at) : at
      if (
        outcome.ok &&
        outcome.processing &&
        Date.parse(at) - Date.parse(since) > PROCESSING_TIMEOUT_MS
      ) {
        outcome.ok = false
        outcome.final = true
        outcome.error = `Still processing after ${PROCESSING_TIMEOUT_MS / 60_000} minutes (${JSON.stringify(outcome.processing)}); check ${channel} before retrying`
        delete outcome.processing
      }
      report.outcomes.push(outcome)
      if (outcome.ok && outcome.processing) {
        status[channel] = {
          state: 'processing',
          at,
          since,
          processing: outcome.processing,
          attempts: before?.attempts,
        }
        marks.push(`${channel} processing`)
      } else if (outcome.ok) {
        status[channel] = { state: 'success', at, url: outcome.url }
        marks.push(`${channel} ok`)
      } else {
        const attempts = outcome.final
          ? MAX_ATTEMPTS // retrying won't help, or could post twice
          : (previous[channel]?.attempts ?? 0) + 1
        status[channel] = { state: 'failed', at, error: outcome.error, attempts }
        marks.push(`${channel} failed`)
      }
    }

    options.store.writeStatus(post.id, status)
    try {
      await options.store.commit([post.id], `status: ${post.id} (${marks.join(', ')})`)
    } catch (error) {
      report.commitErrors.push({ postId: post.id, error: safeError(error, options.context.env) })
    }
  }

  return report
}

async function publishChannel(
  post: Post,
  channel: Channel,
  before: ChannelStatus | undefined,
  options: RunOptions,
): Promise<ChannelOutcome> {
  const adapter = options.adapters[channel]
  if (!adapter) {
    return {
      postId: post.id,
      channel,
      ok: false,
      error: `No adapter for ${channel} yet`,
      final: true,
    }
  }
  try {
    const built = buildPost(post, channel, options.resolveMediaUrl)
    let result
    if (before?.state === 'processing' && before.processing) {
      if (!adapter.resume) throw new FinalError(`The ${channel} adapter can't resume processing`)
      result = await adapter.resume(built, before.processing, options.context)
    } else {
      result = await adapter.publish(built, options.context)
    }
    return { postId: post.id, channel, ok: true, url: result.url, processing: result.processing }
  } catch (error) {
    return {
      postId: post.id,
      channel,
      ok: false,
      error: safeError(error, options.context.env),
      final: error instanceof FinalError,
    }
  }
}
