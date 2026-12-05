/**
 * Channels with a direct adapter. Mastodon is added in step 1; the LinkedIn
 * page, X and Instagram go through the Buffer adapter (step 2).
 */
export type Platform = 'bluesky' | 'facebook' | 'threads'

/**
 * A channel's connection as passed to its adapter. Credentials come from
 * environment variables (GitHub Secrets in CI) and must never be logged.
 */
export interface PlatformConnection {
  id: string
  platform: Platform
  displayName: string
  credentials: Record<string, unknown>
}

export interface PostToPublish {
  body: string
  linkUrl?: string
}

export interface PublishResult {
  success: boolean
  platformPostUrl?: string
  errorMessage?: string
}

export interface PlatformAdapter {
  platform: Platform
  publish(
    connection: PlatformConnection,
    post: PostToPublish,
  ): Promise<PublishResult>
}
