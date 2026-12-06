import { describe, expect, it } from 'vite-plus/test'

import { fakeFetch, json } from '../../publisher/adapters/fake-fetch'
import {
  CHECK_MS,
  dispatchWorkflow,
  fire,
  RETRY_MS,
  wake,
  type ClockState,
  type ClockStore,
} from './clock'

const now = Date.parse('2026-12-12T16:00:00Z')

function memoryStore(initial?: ClockState) {
  const memory: { state?: ClockState; alarm: number | null } = { state: initial, alarm: null }
  const store: ClockStore = {
    load: async () => memory.state,
    save: async (state) => {
      memory.state = state
    },
    setAlarm: async (time) => {
      memory.alarm = time
    },
    deleteAlarm: async () => {
      memory.alarm = null
    },
  }
  return Object.assign(memory, store)
}

describe('wake', () => {
  it('sets the alarm to the reported moment', async () => {
    const store = memoryStore()
    const at = now + 60 * 60_000
    const state = await wake(store, at, now)
    expect(store.alarm).toBe(at)
    expect(state).toMatchObject({ next: new Date(at).toISOString(), reason: 'wake' })
    expect(state.lastWake).toEqual({
      at: new Date(at).toISOString(),
      received: new Date(now).toISOString(),
    })
  })

  it('fires at once for a moment already past', async () => {
    const store = memoryStore()
    await wake(store, now - 60_000, now)
    expect(store.alarm).toBe(now)
  })

  it('clears the alarm when nothing is waiting, keeping the last dispatch', async () => {
    const lastDispatch = { at: '2026-12-12T15:00:00.000Z', ok: true }
    const store = memoryStore({ next: 'x', reason: 'check', lastDispatch })
    store.alarm = now + 1000
    const state = await wake(store, null, now)
    expect(store.alarm).toBeNull()
    expect(state).toMatchObject({ next: null, reason: null, lastDispatch })
  })
})

describe('fire', () => {
  it('dispatches, then sets the check', async () => {
    const store = memoryStore({ next: 'x', reason: 'wake' })
    let dispatched = 0
    const state = await fire(
      store,
      async () => {
        dispatched++
      },
      now,
    )
    expect(dispatched).toBe(1)
    expect(store.alarm).toBe(now + CHECK_MS)
    expect(state).toMatchObject({ reason: 'check', lastDispatch: { ok: true } })
  })

  it('sets nothing after the check itself dispatches', async () => {
    const store = memoryStore({ next: 'x', reason: 'check' })
    const state = await fire(store, async () => {}, now)
    expect(store.alarm).toBeNull()
    expect(state).toMatchObject({ next: null, reason: null })
  })

  it('retries a failed dispatch without throwing', async () => {
    const store = memoryStore({ next: 'x', reason: 'check' })
    const state = await fire(
      store,
      async () => {
        throw new Error('GitHub answered 401')
      },
      now,
    )
    expect(store.alarm).toBe(now + RETRY_MS)
    expect(state).toMatchObject({
      reason: 'retry',
      lastDispatch: { ok: false, error: 'GitHub answered 401' },
    })
  })
})

describe('dispatchWorkflow', () => {
  const target = { repo: 'o/r', workflow: 'publish.yml', ref: 'main', token: 't0k' }
  const url = 'https://api.github.com/repos/o/r/actions/workflows/publish.yml/dispatches'

  it('posts a workflow_dispatch for the ref', async () => {
    const { fetch, calls } = fakeFetch({
      [`POST ${url}`]: () => new Response(null, { status: 204 }),
    })
    await dispatchWorkflow(fetch, target)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer t0k')
    expect(await calls[0]!.body.json()).toEqual({ ref: 'main' })
  })

  it('throws with the status when GitHub refuses', async () => {
    const { fetch } = fakeFetch({ [`POST ${url}`]: () => json({ message: 'Not Found' }, 404) })
    await expect(dispatchWorkflow(fetch, target)).rejects.toThrow(/GitHub answered 404/)
  })
})
