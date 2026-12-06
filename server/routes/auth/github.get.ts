import { sendRedirect } from 'nuxt/server'

/** Starts the GitHub login, and is also its callback URL. */
export default defineOAuthGitHubEventHandler({
  async onSuccess(event, { user, tokens }) {
    let allowed: boolean
    try {
      allowed = await canPush(tokens.access_token)
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'GitHub repo check failed')
      return sendRedirect(event, '/login?error=failed')
    }
    if (!allowed) return sendRedirect(event, '/login?error=no-access')

    // The token isn't kept: nothing calls GitHub for the user yet.
    await replaceUserSession(event, { user: { login: user.login } })
    return sendRedirect(event, '/')
  },
  onError(event, error) {
    console.error(error.message)
    return sendRedirect(event, '/login?error=failed')
  },
})
