import { inArray } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db/client'
import { platformConnections, posts, postTargets } from '../../db/schema'

const createPostSchema = z.object({
  body: z.string().min(1).max(3000),
  linkUrl: z.string().url().max(2048).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  connectionIds: z.array(z.uuid()).min(1),
})

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}))
  const parsed = createPostSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid request body',
      data: parsed.error.flatten(),
    })
  }

  const { body: postBody, linkUrl, scheduledAt, connectionIds } = parsed.data

  const uniqueIds = [...new Set(connectionIds)]
  const existing = await db
    .select({ id: platformConnections.id })
    .from(platformConnections)
    .where(inArray(platformConnections.id, uniqueIds))

  if (existing.length !== uniqueIds.length) {
    throw createError({
      statusCode: 400,
      statusMessage: 'One or more connectionIds do not exist',
    })
  }

  const status = scheduledAt ? 'scheduled' : 'draft'

  const [post] = await db
    .insert(posts)
    .values({
      body: postBody,
      linkUrl,
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      status,
    })
    .returning()

  await db.insert(postTargets).values(
    uniqueIds.map((connectionId) => ({
      postId: post.id,
      connectionId,
    })),
  )

  return { post }
})
