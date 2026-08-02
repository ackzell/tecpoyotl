import { timingSafeEqual } from 'node:crypto'

import { publishDuePosts } from '../../utils/publish'

function secretsMatch(provided: string | undefined, expected: string): boolean {
  if (!provided) {
    return false
  }
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) {
    return false
  }
  return timingSafeEqual(a, b)
}

export default defineEventHandler(async (event) => {
  const expected = process.env.CRON_SECRET
  const provided = getHeader(event, 'x-cron-secret')

  if (!expected || !secretsMatch(provided, expected)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Invalid or missing x-cron-secret header',
    })
  }

  const result = await publishDuePosts()
  return { ok: true, ...result }
})
