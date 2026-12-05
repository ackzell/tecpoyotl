/**
 * Test helper: a `fetch` that answers from a route table and records every
 * request, so adapter tests never reach a real API.
 */
export interface Recorded {
  method: string
  url: string
  headers: Headers
  body: Request
}

export type Route = (req: Request) => Response | Promise<Response>

/** `routes` keys are `METHOD url-prefix`, e.g. `POST https://x.example/api/v2/media`. */
export function fakeFetch(routes: Record<string, Route>) {
  const calls: Recorded[] = []
  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init)
    calls.push({ method: req.method, url: req.url, headers: req.headers, body: req.clone() })
    const key = Object.keys(routes)
      .filter((k) => {
        const [method, prefix] = k.split(' ', 2) as [string, string]
        return method === req.method && req.url.startsWith(prefix)
      })
      .sort((a, b) => b.length - a.length)[0]
    if (!key) return new Response(`No route for ${req.method} ${req.url}`, { status: 599 })
    return routes[key]!(req)
  }
  return { fetch: fn as typeof fetch, calls }
}

export const json = (data: unknown, status = 200) => Response.json(data, { status })
export const bytes = (data: Uint8Array, type = 'application/octet-stream') =>
  new Response(data, { headers: { 'Content-Type': type } })
