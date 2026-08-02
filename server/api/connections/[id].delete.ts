import { eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db/client'
import { platformConnections } from '../../db/schema'

export default defineEventHandler(async (event) => {
  const rawId = getRouterParam(event, 'id')
  const parsedId = z.uuid().safeParse(rawId)
  if (!parsedId.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid connection id' })
  }

  await db
    .delete(platformConnections)
    .where(eq(platformConnections.id, parsedId.data))

  return { success: true }
})
