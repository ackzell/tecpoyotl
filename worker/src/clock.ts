/**
 * The clock: one alarm, set to when the publisher should next run. When it
 * fires, it dispatches `publish.yml`. Storage and fetch are injected, so this
 * runs in tests without the Workers runtime; `index.ts` wires it to a
 * Durable Object.
 */

/** A failed dispatch (GitHub down, token expired) is tried again after this. */
export const RETRY_MS = 5 * 60 * 1000
/**
 * After a dispatch, the publish run reports the next moment when it ends. If
 * no report has come after this long, the clock dispatches once more.
 */
export const CHECK_MS = 30 * 60 * 1000

export interface ClockState {
  /** When the alarm fires (ISO), or null when none is set. */
  next: string | null
  /**
   * Why it fires: a reported due moment, a retry of a failed dispatch, or the
   * check after a dispatch.
   */
  reason: 'wake' | 'retry' | 'check' | null
  lastWake?: { at: string | null; received: string }
  lastDispatch?: { at: string; ok: boolean; error?: string }
}

export interface ClockStore {
  load(): Promise<ClockState | undefined>
  save(state: ClockState): Promise<void>
  setAlarm(time: number): Promise<void>
  deleteAlarm(): Promise<void>
}

const iso = (time: number) => new Date(time).toISOString()

/** Sets the alarm to `at` (fires at once if past), or clears it when null. */
export async function wake(store: ClockStore, at: number | null, now: number): Promise<ClockState> {
  const state: ClockState = {
    ...(await store.load()),
    next: null,
    reason: null,
    lastWake: { at: at === null ? null : iso(at), received: iso(now) },
  }
  if (at === null) {
    await store.deleteAlarm()
  } else {
    const time = Math.max(at, now)
    await store.setAlarm(time)
    state.next = iso(time)
    state.reason = 'wake'
  }
  await store.save(state)
  return state
}

/**
 * The alarm fired: dispatch, then set the check (or nothing, if this was the
 * check), or a retry if the dispatch failed. Never throws, so the runtime's
 * own retries never stack on ours.
 */
export async function fire(
  store: ClockStore,
  dispatch: () => Promise<void>,
  now: number,
): Promise<ClockState> {
  const previous = await store.load()
  const state: ClockState = { ...previous, next: null, reason: null }
  try {
    await dispatch()
    state.lastDispatch = { at: iso(now), ok: true }
    if (previous?.reason !== 'check') {
      state.next = iso(now + CHECK_MS)
      state.reason = 'check'
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    state.lastDispatch = { at: iso(now), ok: false, error: message }
    state.next = iso(now + RETRY_MS)
    state.reason = 'retry'
  }
  if (state.next) await store.setAlarm(Date.parse(state.next))
  await store.save(state)
  return state
}

export interface DispatchTarget {
  /** `owner/name` */
  repo: string
  /** Workflow file name, e.g. `publish.yml`. */
  workflow: string
  ref: string
  /** Fine-grained PAT for this repo with Actions: Read and write. */
  token: string
}

/** Starts the workflow through GitHub's `workflow_dispatch` API. Throws on failure. */
export async function dispatchWorkflow(
  fetchFn: typeof fetch,
  target: DispatchTarget,
): Promise<void> {
  const url = `https://api.github.com/repos/${target.repo}/actions/workflows/${encodeURIComponent(target.workflow)}/dispatches`
  const response = await fetchFn(url, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${target.token}`,
      'content-type': 'application/json',
      'user-agent': 'tecpoyotl-clock',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({ ref: target.ref }),
  })
  if (!response.ok) {
    const body = (await response.text()).slice(0, 300)
    throw new Error(`GitHub answered ${response.status}: ${body}`)
  }
}
