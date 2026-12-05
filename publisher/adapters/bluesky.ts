import type { PlatformAdapter, PlatformConnection, PublishResult } from './types'

/** Handle + app password. The account DID comes from the session. */
interface BlueskyCredentials {
  identifier: string
  appPassword: string
}

const POST_RECORD_TYPE = 'app.bsky.feed.post'

/** Loose shape of an XRPC JSON response (success or error). */
type BlueskyResponse = Record<string, unknown> & { message?: string }

interface BlueskySession {
  accessJwt: string
  did: string
}

interface LinkFacet {
  index: { byteStart: number; byteEnd: number }
  features: Array<{ $type: string; uri: string }>
}

async function createSession(credentials: BlueskyCredentials): Promise<BlueskySession> {
  const pds = process.env.BLUESKY_PDS ?? 'https://bsky.social'
  const res = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: credentials.identifier,
      password: credentials.appPassword,
    }),
  })
  const data = (await res.json().catch(() => ({}))) as BlueskyResponse
  if (!res.ok) {
    const message = data?.message ?? JSON.stringify(data)
    throw new Error(`Bluesky createSession failed: ${message}`)
  }
  return { accessJwt: String(data.accessJwt), did: String(data.did) }
}

/**
 * Build a link facet for `linkUrl` within `text`. Facet offsets are UTF-8
 * byte offsets, not character offsets.
 */
function buildLinkFacet(text: string, linkUrl: string): LinkFacet | undefined {
  const linkStart = text.indexOf(linkUrl)
  if (linkStart === -1) {
    return undefined
  }
  const byteStart = Buffer.byteLength(text.slice(0, linkStart), 'utf8')
  return {
    index: { byteStart, byteEnd: byteStart + Buffer.byteLength(linkUrl, 'utf8') },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: linkUrl }],
  }
}

export const blueskyAdapter: PlatformAdapter = {
  platform: 'bluesky',

  async publish(
    connection: PlatformConnection,
    post: { body: string; linkUrl?: string },
  ): Promise<PublishResult> {
    try {
      const credentials = connection.credentials as unknown as BlueskyCredentials
      const session = await createSession(credentials)

      const text =
        post.linkUrl && !post.body.includes(post.linkUrl)
          ? `${post.body}\n\n${post.linkUrl}`
          : post.body

      const record: Record<string, unknown> = {
        $type: POST_RECORD_TYPE,
        text,
        createdAt: new Date().toISOString(),
      }

      if (post.linkUrl) {
        const facet = buildLinkFacet(text, post.linkUrl)
        if (facet) {
          record.facets = [facet]
        }
      }

      const pds = process.env.BLUESKY_PDS ?? 'https://bsky.social'
      const res = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessJwt}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          repo: session.did,
          collection: POST_RECORD_TYPE,
          record,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as BlueskyResponse
      if (!res.ok) {
        const message = data?.message ?? JSON.stringify(data)
        throw new Error(`Bluesky createRecord failed: ${message}`)
      }

      const uri = typeof data.uri === 'string' ? data.uri : ''
      const rkey = uri.split('/').pop() ?? ''
      return {
        success: true,
        platformPostUrl: `https://bsky.app/profile/${session.did}/post/${rkey}`,
      }
    } catch (error) {
      return {
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
      }
    }
  },
}
