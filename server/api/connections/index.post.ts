import { z } from 'zod'

import { db } from '../../db/client'
import { platformConnections } from '../../db/schema'
import { encrypt } from '../../utils/crypto'
import { validateBlueskyCredentials } from '../../utils/platforms/bluesky-auth'

const blueskySchema = z.object({
  platform: z.literal('bluesky'),
  displayName: z.string().min(1).max(100).optional(),
  handle: z.string().min(1).max(100),
  appPassword: z.string().min(1).max(200),
})

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}))

  if (body?.platform === 'linkedin') {
    throw createError({
      statusCode: 400,
      statusMessage:
        'LinkedIn connections are created through OAuth. Start the flow at GET /api/auth/linkedin/start instead.',
    })
  }
  if (body?.platform && body.platform !== 'bluesky') {
    throw createError({
      statusCode: 501,
      statusMessage: `Registration for platform "${body.platform}" is not implemented yet.`,
    })
  }

  const parsed = blueskySchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid request body',
      data: parsed.error.flatten(),
    })
  }

  const { handle, appPassword, displayName } = parsed.data

  let did: string
  try {
    ;({ did } = await validateBlueskyCredentials(handle, appPassword))
  } catch (error) {
    throw createError({
      statusCode: 400,
      statusMessage:
        error instanceof Error ? error.message : 'Bluesky validation failed',
    })
  }

  const [connection] = await db
    .insert(platformConnections)
    .values({
      platform: 'bluesky',
      displayName: displayName ?? handle,
      credentials: encrypt({ identifier: handle, appPassword, did }),
    })
    .returning()

  return {
    id: connection.id,
    platform: connection.platform,
    displayName: connection.displayName,
    createdAt: connection.createdAt,
  }
})
