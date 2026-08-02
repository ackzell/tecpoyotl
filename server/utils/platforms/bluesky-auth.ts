export interface BlueskyCredentials {
  identifier: string
  appPassword: string
  did: string
}

/**
 * Validate Bluesky handle + app password by creating a session, and return
 * the account DID. Used at connection registration so bad credentials fail
 * fast with a clear error.
 */
export async function validateBlueskyCredentials(
  identifier: string,
  appPassword: string,
): Promise<{ did: string }> {
  const pds = process.env.BLUESKY_PDS ?? 'https://bsky.social'
  const res = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password: appPassword }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = data?.message ?? JSON.stringify(data)
    throw new Error(`Bluesky authentication failed: ${message}`)
  }
  return { did: String(data.did) }
}
