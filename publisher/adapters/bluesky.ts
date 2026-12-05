import { requireEnv, type PlatformAdapter } from './types'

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

async function createSession(
  pds: string,
  credentials: BlueskyCredentials,
): Promise<BlueskySession> {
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
    throw new Error(`Bluesky createSession failed: ${data?.message ?? res.status}`)
  }
  return { accessJwt: String(data.accessJwt), did: String(data.did) }
}

/**
 * Build a link facet for `linkUrl`, found at `linkStart` in `text`. Facet
 * offsets are UTF-8 byte offsets, not character offsets.
 */
function buildLinkFacet(text: string, linkUrl: string, linkStart: number): LinkFacet {
  const byteStart = Buffer.byteLength(text.slice(0, linkStart), 'utf8')
  return {
    index: { byteStart, byteEnd: byteStart + Buffer.byteLength(linkUrl, 'utf8') },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: linkUrl }],
  }
}

/**
 * Interim port to the new adapter interface; the rewrite on `@atproto/api`
 * (link cards, images) is next in step 1.
 */
export const blueskyAdapter: PlatformAdapter = {
  channel: 'bluesky',

  async publish(post, { env }) {
    if (post.media.length > 0) {
      throw new Error('Bluesky adapter does not support images yet')
    }
    const pds = env.BLUESKY_PDS || 'https://bsky.social'
    const session = await createSession(pds, {
      identifier: requireEnv(env, 'BLUESKY_HANDLE'),
      appPassword: requireEnv(env, 'BLUESKY_APP_PASSWORD'),
    })

    // No card support yet: fall back to the URL in the text, as the plan
    // does when a card fetch fails.
    const text = post.cardLink ? `${post.text}\n\n${post.cardLink}` : post.text
    const facets = [...text.matchAll(/https?:\/\/\S+/g)].map((m) =>
      buildLinkFacet(text, m[0], m.index),
    )

    const record: Record<string, unknown> = {
      $type: POST_RECORD_TYPE,
      text,
      createdAt: new Date().toISOString(),
    }
    if (facets.length) record.facets = facets

    const res = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ repo: session.did, collection: POST_RECORD_TYPE, record }),
    })
    const data = (await res.json().catch(() => ({}))) as BlueskyResponse
    if (!res.ok) {
      throw new Error(`Bluesky createRecord failed: ${data?.message ?? res.status}`)
    }

    const uri = typeof data.uri === 'string' ? data.uri : ''
    const rkey = uri.split('/').pop() ?? ''
    return { url: `https://bsky.app/profile/${session.did}/post/${rkey}` }
  },
}
