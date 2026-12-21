import { describe, expect, it } from 'vite-plus/test'

import type { ClockState } from './clock'
import { handle, type ClockApi } from './handler'

const secret = 's3cret'

function fakeClock() {
  const wakes: (number | null)[] = []
  const state: ClockState = { next: null, reason: null }
  const clock: ClockApi = {
    wake: async (at) => {
      wakes.push(at)
      return state
    },
    state: async () => state,
  }
  return { wakes, clock: () => clock }
}

function request(method: string, path: string, body?: unknown, auth = `Bearer ${secret}`) {
  return new Request(`https://clock.example${path}`, {
    method,
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe('handle', () => {
  it('answers the health check without auth', async () => {
    const { clock } = fakeClock()
    const response = await handle(new Request('https://clock.example/'), secret, clock)
    expect(response.status).toBe(200)
  })

  it('rejects a wrong or missing secret', async () => {
    const { clock, wakes } = fakeClock()
    const wrong = await handle(
      request('POST', '/api/wake', { at: null }, 'Bearer nope'),
      secret,
      clock,
    )
    const missing = await handle(request('POST', '/api/wake', { at: null }, ''), secret, clock)
    expect([wrong.status, missing.status]).toEqual([401, 401])
    expect(wakes).toEqual([])
  })

  it('refuses everything when WAKE_SECRET is not set', async () => {
    const { clock } = fakeClock()
    const response = await handle(request('POST', '/api/wake', { at: null }), undefined, clock)
    expect(response.status).toBe(503)
  })

  it('passes a time with an offset, or null, to the clock', async () => {
    const { clock, wakes } = fakeClock()
    const at = '2026-12-12T10:30:00-06:00'
    expect((await handle(request('POST', '/api/wake', { at }), secret, clock)).status).toBe(200)
    expect((await handle(request('POST', '/api/wake', { at: null }), secret, clock)).status).toBe(
      200,
    )
    expect(wakes).toEqual([Date.parse(at), null])
  })

  it('rejects bodies without a valid time', async () => {
    const { clock, wakes } = fakeClock()
    for (const body of [{}, { at: '2026-12-12T10:30:00' }, { at: 'soon' }, { at: 5 }]) {
      expect((await handle(request('POST', '/api/wake', body), secret, clock)).status).toBe(400)
    }
    expect(wakes).toEqual([])
  })

  it('returns the state on GET and 404 elsewhere', async () => {
    const { clock } = fakeClock()
    const state = await handle(request('GET', '/api/wake'), secret, clock)
    expect(await state.json()).toEqual({ next: null, reason: null })
    expect((await handle(request('GET', '/nope'), secret, clock)).status).toBe(404)
  })
})
