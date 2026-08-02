export type Platform = 'bluesky' | 'linkedin' | 'facebook' | 'threads' | 'x'

/**
 * A platform connection with credentials already decrypted, as passed to
 * platform adapters. Never leaked in API responses.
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
  /**
   * When a platform rotated/refreshed the credentials during publishing
   * (e.g. LinkedIn access-token refresh), the raw credential JSON to
   * re-encrypt and persist. The orchestrator writes it back to the DB.
   */
  updatedCredentials?: Record<string, unknown>
}

export interface PlatformAdapter {
  platform: Platform
  publish(
    connection: PlatformConnection,
    post: PostToPublish,
  ): Promise<PublishResult>
}
