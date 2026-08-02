import { eq } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '../../../db/client'
import { posts, postTargets } from '../../../db/schema'
import { publishPost } from '../../../utils/publish'

export default defineEventHandler(async (event) => {
  const rawId = getRouterParam(event, 'id')
  const parsedId = z.uuid().safeParse(rawId)
  if (!parsedId.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid post id' })
  }

  const [post] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, parsedId.data))
  if (!post) {
    throw createError({ statusCode: 404, statusMessage: 'Post not found' })
  }

  if (post.status !== 'draft' && post.status !== 'scheduled') {
    throw createError({
      statusCode: 409,
      statusMessage: 'This post has already been published',
    })
  }

  const targets = await db
    .select()
    .from(postTargets)
    .where(eq(postTargets.postId, post.id))
  if (targets.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'This post has no targets. Provide connectionIds when creating the post.',
    })
  }

  await publishPost(post.id)

  const [updated] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, post.id))

  return { post: updated }
})
