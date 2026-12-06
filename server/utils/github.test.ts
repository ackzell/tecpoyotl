import { describe, expect, it } from 'vite-plus/test'

import { canPush } from './github'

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
