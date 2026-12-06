export const GITHUB_REPO = 'ackzell/tecpoyotl'

/**
 * Whether the token's user can push to the repo. The GitHub App is public, so
 * anyone can authorize it: this check is what limits the UI to collaborators.
 */
export async function canPush(token: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const response = await fetcher(`https://api.github.com/repos/${GITHUB_REPO}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'tecpoyotl',
    },
  })
  // A 403 or 404 means the user or the app can't reach the repo.
  if (response.status === 403 || response.status === 404) return false
  if (!response.ok) throw new Error(`GitHub repo check failed: ${response.status}`)
  const repo = (await response.json()) as { permissions?: { push?: boolean } }
  return repo.permissions?.push === true
}
