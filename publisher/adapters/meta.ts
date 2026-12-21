/**
 * A minimal client for Meta's Graph APIs (Facebook Pages and Threads share
 * the request and error shapes). The token goes in the form body or query,
 * never in an error message.
 */
export interface GraphApi {
  /** e.g. `https://graph.facebook.com/v27.0`; no trailing slash. */
  base: string
  token: string
  fetch: typeof fetch
  /** Prefix for error messages, e.g. `Facebook`. */
  label: string
}

export type Params = Record<string, string | number | boolean | undefined>

interface GraphError {
  error?: { message?: string; code?: number; error_user_msg?: string }
}

function encode(params: Params, token: string): URLSearchParams {
  const out = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) out.set(key, String(value))
  }
  out.set('access_token', token)
  return out
}

/** Call a Graph endpoint. POST sends params as a form body, GET as the query. */
export async function graph<T>(
  api: GraphApi,
  method: 'GET' | 'POST',
  path: string,
  params: Params = {},
): Promise<T> {
  const body = encode(params, api.token)
  const res = await api.fetch(
    method === 'GET' ? `${api.base}${path}?${body.toString()}` : `${api.base}${path}`,
    {
      method,
      body: method === 'POST' ? body : undefined,
      signal: AbortSignal.timeout(60_000),
    },
  )
  const data = (await res.json().catch(() => ({}))) as T & GraphError
  if (!res.ok || data.error) {
    const e = data.error
    const message = e?.error_user_msg || e?.message || res.statusText
    const code = e?.code === undefined ? '' : ` (code ${e.code})`
    throw new Error(`${api.label} ${path} failed (${res.status}): ${message}${code}`)
  }
  return data
}
