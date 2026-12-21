/**
 * HTTP routes. Kept apart from `index.ts` so tests can call them with a fake
 * clock.
 *
 * - `GET /`: a plain health check.
 * - `POST /api/wake` with `{ "at": "<ISO time>" | null }`: sets the alarm.
 * - `GET /api/wake`: the clock's state (no secrets in it).
 *
 * `/api/wake` needs `Authorization: Bearer <WAKE_SECRET>`.
 */
import type { ClockState } from './clock'

export interface ClockApi {
  wake(at: number | null): Promise<ClockState>
  state(): Promise<ClockState | undefined>
}

const json = (body: unknown, status = 200) => Response.json(body, { status })

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

/** Compares in constant time (both sides hashed to the same length first). */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** `at` must be null or a time with a UTC offset (`Z` or `±hh:mm`). */
function parseAt(body: unknown): number | null | undefined {
  if (typeof body !== 'object' || body === null || !('at' in body)) return undefined
  const { at } = body
  if (at === null) return null
  if (typeof at !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(at)) return undefined
  const time = Date.parse(at)
  return Number.isNaN(time) ? undefined : time
}

export async function handle(
  request: Request,
  secret: string | undefined,
  clock: () => ClockApi,
): Promise<Response> {
  const { pathname } = new URL(request.url)

  if (pathname === '/' && request.method === 'GET') {
    return new Response('tecpoyotl clock\n')
  }
  if (pathname !== '/api/wake') return json({ error: 'not found' }, 404)

  if (!secret) return json({ error: 'WAKE_SECRET is not set' }, 503)
  const auth = request.headers.get('authorization') ?? ''
  const given = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : ''
  if (!(await sameSecret(given, secret))) return json({ error: 'unauthorized' }, 401)

  if (request.method === 'GET') return json((await clock().state()) ?? null)
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const at = parseAt(await request.json().catch(() => undefined))
  if (at === undefined) {
    return json({ error: 'expected { "at": "<ISO time with offset>" | null }' }, 400)
  }
  return json(await clock().wake(at))
}
