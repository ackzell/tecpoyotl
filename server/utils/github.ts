import type { RepoFiles } from '../../shared/status-view'

export const GITHUB_REPO = 'ackzell/tecpoyotl-personal'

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

export interface GitHubTokens {
  accessToken: string
  refreshToken?: string
  /** Epoch ms; unset if the token doesn't expire. */
  expiresAt?: number
}

/** GitHub's token response (login or refresh), as kept in the session. */
export function toGitHubTokens(
  response: { access_token: string; refresh_token?: string; expires_in?: number },
  now: number,
): GitHubTokens {
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
  }
}

/** Trades the refresh token for new tokens. Null when GitHub refuses it: log in again. */
export async function refreshGitHubTokens(
  refreshToken: string,
  app: { clientId: string; clientSecret: string },
  now: number,
  fetcher: typeof fetch = fetch,
): Promise<GitHubTokens | null> {
  const response = await fetcher('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'tecpoyotl',
    },
    body: JSON.stringify({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  })
  if (!response.ok) throw new Error(`GitHub token refresh failed: ${response.status}`)
  // A refused refresh is a 200 with an `error`.
  const body = (await response.json()) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
  }
  if (body.error === 'bad_refresh_token') return null
  if (!body.access_token) throw new Error(`GitHub token refresh failed: ${body.error}`)
  return toGitHubTokens({ ...body, access_token: body.access_token }, now)
}

/** GitHub no longer accepts the user's token. */
export class GitHubAuthError extends Error {}

interface FolderObject {
  entries?: { name: string; object: { text?: string | null } | null }[]
}

/**
 * Every post and status file's text, plus the paths under media/. Two requests
 * however many posts there are (the Workers free plan allows 50).
 */
export async function readRepoFiles(
  token: string,
  branch: string,
  fetcher: typeof fetch = fetch,
): Promise<RepoFiles> {
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'tecpoyotl',
  }
  const read = async (url: string, init?: RequestInit): Promise<unknown> => {
    const response = await fetcher(url, { ...init, headers })
    if (response.status === 401) throw new GitHubAuthError('GitHub rejected the token')
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    return response.json()
  }
  const folder = (name: string) =>
    `${name}: object(expression: "${branch}:${name}") { ... on Tree { entries { name object { ... on Blob { text } } } } }`
  const [owner, name] = GITHUB_REPO.split('/')
  const query = `{ repository(owner: "${owner}", name: "${name}") { ${folder('posts')} ${folder('status')} } }`

  const [content, tree] = (await Promise.all([
    read('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query }) }),
    read(`https://api.github.com/repos/${GITHUB_REPO}/git/trees/${branch}?recursive=1`),
  ])) as [
    {
      data?: { repository?: { posts: FolderObject | null; status: FolderObject | null } | null }
      errors?: { message: string }[]
    },
    { tree: { path: string; type: string }[] },
  ]
  const repository = content.data?.repository
  if (content.errors?.length || !repository) {
    throw new Error(`GitHub query failed: ${content.errors?.[0]?.message ?? 'no repository'}`)
  }
  const files = (object: FolderObject | null, extension: string) =>
    (object?.entries ?? [])
      .filter((entry) => entry.name.endsWith(extension))
      .map((entry) => ({
        id: entry.name.slice(0, -extension.length),
        text: entry.object?.text ?? '',
      }))
  return {
    repo: GITHUB_REPO,
    branch,
    posts: files(repository.posts, '.md'),
    statuses: files(repository.status, '.json'),
    media: tree.tree
      .filter((item) => item.type === 'blob' && item.path.startsWith('media/'))
      .map((item) => item.path),
  }
}
