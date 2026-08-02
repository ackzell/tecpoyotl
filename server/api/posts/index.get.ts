import { desc, eq } from 'drizzle-orm'

import { db } from '../../db/client'
import { platformConnections, posts, postTargets } from '../../db/schema'
import type { Post, PostTarget } from '../../db/schema'

interface PostTargetWithConnection extends PostTarget {
  connection: {
    id: string
    platform: (typeof platformConnections.$inferSelect)['platform']
    displayName: string
  } | null
}

interface PostWithTargets {
  post: Post
  targets: PostTargetWithConnection[]
}

export default defineEventHandler(async () => {
  const rows = await db
    .select({
      post: posts,
      target: postTargets,
      connection: {
        id: platformConnections.id,
        platform: platformConnections.platform,
        displayName: platformConnections.displayName,
      },
    })
    .from(posts)
    .leftJoin(postTargets, eq(postTargets.postId, posts.id))
    .leftJoin(
      platformConnections,
      eq(postTargets.connectionId, platformConnections.id),
    )
    .orderBy(desc(posts.createdAt))

  const postMap = new Map<string, PostWithTargets>()
  for (const row of rows) {
    const entry = postMap.get(row.post.id)
    if (!entry) {
      postMap.set(row.post.id, { post: row.post, targets: [] })
    }
    if (row.target) {
      postMap.get(row.post.id)!.targets.push({
        ...row.target,
        connection: row.connection,
      })
    }
  }

  return { posts: [...postMap.values()] }
})
