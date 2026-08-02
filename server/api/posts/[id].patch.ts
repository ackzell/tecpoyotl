import { eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../db/client'
import { posts } from '../../db/schema'

const patchPostSchema = z.object({
  body: z.string().min(1).max(3000).optional(),
  linkUrl: z.string().url().max(2048).nullable().optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
})

export default defineEventHandler(async (event) => {
  const rawId = getRouterParam(event, 'id')
  const parsedId = z.uuid().safeParse(rawId)
  if (!parsedId.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid post id' })
  }

  const body = await readBody(event).catch(() => ({}))
  const parsed = patchPostSchema.safeParse(body)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid request body',
      data: parsed.error.flatten(),
    })
  }

  const [post] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, parsedId.data))
  if (!post) {
    throw createError({ statusCode: 404, statusMessage: 'Post not found' })
  }

  if (post.status !== 'draft') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only drafts can be edited',
    })
  }

  const update: Partial<typeof posts.$inferInsert> = {}
  if (parsed.data.body !== undefined) {
    update.body = parsed.data.body
  }
  if (parsed.data.linkUrl !== undefined) {
    update.linkUrl = parsed.data.linkUrl
  }
  if (parsed.data.scheduledAt !== undefined) {
    update.scheduledAt = parsed.data.scheduledAt
      ? new Date(parsed.data.scheduledAt)
      : null
    update.status = parsed.data.scheduledAt ? 'scheduled' : 'draft'
  }

  const [updated] = await db
    .update(posts)
    .set(update)
    .where(eq(posts.id, parsedId.data))
    .returning()

  return { post: updated }
})
