import { createError, defineEventHandler, useRuntimeConfig } from 'nuxt/server'

import config from '../../tecpoyotl.config.json'
import type { ClockState } from '../../worker/src/clock'

/** The clock Worker's state. Its secret stays here, on the server. */
export default defineEventHandler(async (event): Promise<{ state: ClockState | null }> => {
  await requireUserSession(event)
  const { wakeSecret } = useRuntimeConfig()
  if (!wakeSecret) throw createError({ status: 503, message: 'The wake secret is not set' })
  // Typed by hand: the JSON import's type only has the keys this copy's config holds.
  const { wakeUrl } = config as { wakeUrl?: string }
  if (!wakeUrl) throw createError({ status: 503, message: 'wakeUrl is not set in the config' })

  let response: Response
  try {
    response = await fetch(wakeUrl, {
      headers: { authorization: `Bearer ${wakeSecret}` },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw createError({ status: 502, message: 'Could not reach the clock' })
  }
  if (!response.ok) {
    throw createError({ status: 502, message: `The clock answered ${response.status}` })
  }
  return { state: (await response.json()) as ClockState | null }
})
