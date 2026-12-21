import { describe, expect, it } from 'vite-plus/test'

import { canPush, GitHubAuthError, readRepoFiles, refreshGitHubTokens } from './github'

const answer = (status: number, body: unknown) => async () => Response.json(body, { status })

describe('canPush', () => {
  it('accepts a user with write access', async () => {
    expect(await canPush('t', answer(200, { permissions: { push: true } }))).toBe(true)
  })

  it('rejects readers, missing permissions and an unreachable repo', async () => {
    expect(await canPush('t', answer(200, { permissions: { push: false } }))).toBe(false)
    expect(await canPush('t', answer(200, {}))).toBe(false)
    expect(await canPush('t', answer(404, {}))).toBe(false)
  })

  it('throws when GitHub fails', async () => {
    await expect(canPush('t', answer(500, {}))).rejects.toThrow('500')
  })
})

describe('refreshGitHubTokens', () => {
  const app = { clientId: 'id', clientSecret: 'secret' }

  it('returns the new tokens with their expiry', async () => {
    const body = { access_token: 'a2', refresh_token: 'r2', expires_in: 28_800 }
    expect(await refreshGitHubTokens('r1', app, 1000, answer(200, body))).toEqual({
      accessToken: 'a2',
      refreshToken: 'r2',
      expiresAt: 28_801_000,
    })
  })

  it('returns null for a refused refresh token and throws on other errors', async () => {
    const refused = answer(200, { error: 'bad_refresh_token' })
    expect(await refreshGitHubTokens('r1', app, 0, refused)).toBeNull()
    const misconfigured = answer(200, { error: 'incorrect_client_credentials' })
    await expect(refreshGitHubTokens('r1', app, 0, misconfigured)).rejects.toThrow('incorrect')
    await expect(refreshGitHubTokens('r1', app, 0, answer(500, {}))).rejects.toThrow('500')
  })
})

describe('readRepoFiles', () => {
  const entry = (name: string, text: string) => ({ name, object: { text } })

  it('returns posts, status files and media paths', async () => {
    const content = {
      data: {
        repository: {
          posts: { entries: [entry('.gitkeep', ''), entry('a.md', 'post')] },
          status: { entries: [entry('a.json', '{}')] },
        },
      },
    }
    const tree = {
      tree: [
        { path: 'media/a', type: 'tree' },
        { path: 'media/a/x.jpg', type: 'blob' },
        { path: 'README.md', type: 'blob' },
      ],
    }
    const fetcher: typeof fetch = async (_url, init) =>
      Response.json(init?.method === 'POST' ? content : tree)
    expect(await readRepoFiles('t', 'main', fetcher)).toEqual({
      repo: 'ackzell/tecpoyotl-personal',
      branch: 'main',
      posts: [{ id: 'a', text: 'post' }],
      statuses: [{ id: 'a', text: '{}' }],
      media: ['media/a/x.jpg'],
    })
  })

  it('tells a rejected token from other failures', async () => {
    await expect(readRepoFiles('t', 'main', answer(401, {}))).rejects.toThrow(GitHubAuthError)
    await expect(readRepoFiles('t', 'main', answer(502, {}))).rejects.toThrow('502')
  })
})
