import type { Channel } from '../../shared/channels'
import type { Config } from '../config'

/** A post as one channel publishes it, after link and media handling. */
export interface PostToPublish {
  /** Final text, link included where the channel puts it in the text. */
  text: string
  /** Set only when the channel should attach `link` as a preview card. */
  cardLink?: string
  /** Images as public URLs. */
  media: { url: string; alt: string }[]
}

/**
 * What adapters get besides the post. Credentials come from `env` (GitHub
 * Secrets in CI, `.env` locally) and must never be logged or put in errors.
 */
export interface PublishContext {
  config: Config
  env: NodeJS.ProcessEnv
}

export interface PublishResult {
  /** Link to the published post, if the platform gives one. */
  url?: string
}

/** One channel. `publish` throws on failure; the error message is stored in status. */
export interface PlatformAdapter {
  channel: Channel
  publish(post: PostToPublish, context: PublishContext): Promise<PublishResult>
}

/** Read a required env var, failing with its name (never its value). */
export function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
