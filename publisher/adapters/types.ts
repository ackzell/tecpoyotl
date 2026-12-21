import type { Channel } from '../../shared/channels'
import type { MediaKind } from '../../shared/post'
import type { Config } from '../config'

/** A post as one channel publishes it, after link and media handling. */
export interface PostToPublish {
  /** The post's ID (its filename). Stable across retries. */
  id: string
  /** Final text, link included where the channel puts it in the text. */
  text: string
  /** Set only when the channel should attach `link` as a preview card. */
  cardLink?: string
  /** Media as public URLs. A video is always the only item. */
  media: { url: string; alt: string; type: MediaKind }[]
}

/**
 * What adapters get besides the post. Credentials come from `env` (GitHub
 * Secrets in CI, `.env` locally) and must never be logged or put in errors.
 */
export interface PublishContext {
  config: Config
  env: NodeJS.ProcessEnv
  /** HTTP client for adapters; tests pass a fake. Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

/**
 * What an adapter keeps while the platform processes a video: the platform's
 * IDs (container, job, media), stored in the status file. Never secrets.
 */
export type Processing = Record<string, string>

export interface PublishResult {
  /** Link to the published post, if the platform gives one. */
  url?: string
  /**
   * Set when the platform is still processing a video: the post isn't out
   * yet. A later run calls `resume` with this.
   */
  processing?: Processing
}

/**
 * One channel. `publish` throws on failure; the error message is stored in
 * status. An adapter that can return `processing` must implement `resume`.
 */
export interface PlatformAdapter {
  channel: Channel
  publish(post: PostToPublish, context: PublishContext): Promise<PublishResult>
  /** Check on a video still processing; finish the post once it's ready. */
  resume?(
    post: PostToPublish,
    processing: Processing,
    context: PublishContext,
  ): Promise<PublishResult>
}

/**
 * A failure that retrying won't fix, or where a retry could post twice (the
 * platform may already have the post). The channel fails without retries.
 */
export class FinalError extends Error {
  override name = 'FinalError'
}

/** The message of a caught error. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Read a required env var, failing with its name (never its value). */
export function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
