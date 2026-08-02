import type {
  PlatformAdapter,
  PlatformConnection,
  PublishResult,
} from './types'
import { refreshLinkedInToken } from './linkedin-oauth'

interface LinkedInCredentials {
  accessToken: string
  refreshToken?: string
  /** Epoch milliseconds at which the access token expires. */
  expiresAt?: number
  /** Member ID used to build the `urn:li:person:{id}` author URN. */
  personId: string
}

const REFRESH_SKEW_MS = 60_000

function postUrl(postId: string | null): string | undefined {
  return postId ? `https://www.linkedin.com/feed/update/${postId}` : undefined
}

export const linkedinAdapter: PlatformAdapter = {
  platform: 'linkedin',

  async publish(
    connection: PlatformConnection,
    post: { body: string; linkUrl?: string },
  ): Promise<PublishResult> {
    try {
      let credentials = connection.credentials as unknown as LinkedInCredentials
      let updatedCredentials: Record<string, unknown> | undefined

      const expiresAt = credentials.expiresAt ?? 0
      if (Date.now() >= expiresAt - REFRESH_SKEW_MS) {
        if (!credentials.refreshToken) {
          return {
            success: false,
            errorMessage:
              'LinkedIn access token has expired and no refresh token is available. Re-authorize the connection.',
          }
        }
        const refreshed = await refreshLinkedInToken(credentials.refreshToken)
        updatedCredentials = {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken ?? credentials.refreshToken,
          expiresAt: Date.now() + refreshed.expiresIn * 1000,
          personId: credentials.personId,
        }
        credentials = {
          ...credentials,
          ...updatedCredentials,
        } as unknown as LinkedInCredentials
      }

      const commentary = post.linkUrl ? `${post.body}\n${post.linkUrl}` : post.body

      const res = await fetch('https://api.linkedin.com/rest/posts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${credentials.accessToken}`,
          'Content-Type': 'application/json',
          'LinkedIn-Version': process.env.LINKEDIN_API_VERSION ?? '202607',
          'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify({
          author: `urn:li:person:${credentials.personId}`,
          commentary,
          visibility: 'PUBLIC',
          distribution: {
            feedDistribution: 'MAIN_FEED',
            targetEntities: [],
            thirdPartyDistributionChannels: [],
          },
          lifecycleState: 'PUBLISHED',
          isReshareDisabledByAuthor: false,
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return {
          success: false,
          errorMessage: `LinkedIn post failed (${res.status}): ${JSON.stringify(data)}`,
          ...(updatedCredentials ? { updatedCredentials } : {}),
        }
      }

      const postId = res.headers.get('x-restli-id')
      return {
        success: true,
        platformPostUrl: postUrl(postId),
        ...(updatedCredentials ? { updatedCredentials } : {}),
      }
    } catch (error) {
      return {
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
      }
    }
  },
}
