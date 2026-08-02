import { desc } from 'drizzle-orm'

import { db } from '../../db/client'
import { platformConnections } from '../../db/schema'

export default defineEventHandler(async () => {
  const connections = await db
    .select({
      id: platformConnections.id,
      platform: platformConnections.platform,
      displayName: platformConnections.displayName,
      createdAt: platformConnections.createdAt,
      updatedAt: platformConnections.updatedAt,
    })
    .from(platformConnections)
    .orderBy(desc(platformConnections.createdAt))

  return { connections }
})
