import { createError, useRuntimeConfig, type RequestEvent } from 'nuxt/server'

/** Refresh this long before the token expires. */
const MARGIN_MS = 60_000

/** Ends the session, so the page sends the user back to /login. */
export async function endSession(event: RequestEvent): Promise<never> {
  await clearUserSession(event)
  throw createError({ status: 401, message: 'Log in again' })
}

/** The logged-in user's GitHub token, refreshed when it's about to expire (they last 8 hours). */
export async function requireGitHubToken(event: RequestEvent): Promise<string> {
  const { user, secure } = await requireUserSession(event)
  const tokens = secure?.github
  // Sessions from before the token was kept.
  if (!tokens) return endSession(event)
  if (!tokens.expiresAt || tokens.expiresAt > Date.now() + MARGIN_MS) return tokens.accessToken
  if (!tokens.refreshToken) return endSession(event)

  const { clientId, clientSecret } = useRuntimeConfig().oauth.github
  if (!clientId || !clientSecret) throw new Error('The GitHub App credentials are not set')
  const fresh = await refreshGitHubTokens(
    tokens.refreshToken,
    { clientId, clientSecret },
    Date.now(),
  )
  if (!fresh) return endSession(event)
  await replaceUserSession(event, { user, secure: { github: fresh } })
  return fresh.accessToken
}
