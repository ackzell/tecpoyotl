import { and, eq, lte } from 'drizzle-orm'

import { db } from '../db/client'
import { platformConnections, posts, postTargets } from '../db/schema'
import type { Connection, Post, PostTarget } from '../db/schema'
import { decrypt, encrypt } from './crypto'
import { getAdapter } from './platforms/registry'
import type {
  Platform,
  PlatformConnection,
  PublishResult,
} from './platforms/types'

interface PendingTargetRow {
  target: PostTarget
  connection: Connection
}

/**
 * Publish a single post to all of its still-pending targets, then roll the
 * post's overall status up. Safe to call repeatedly: targets that are already
 * resolved are skipped, so this is idempotent.
 *
 * Returns the number of targets that were processed.
 */
export async function publishPost(postId: string): Promise<number> {
  const [post] = await db.select().from(posts).where(eq(posts.id, postId))
  if (!post) {
    throw new Error(`Post not found: ${postId}`)
  }

  const pendingRows = await db
    .select({ target: postTargets, connection: platformConnections })
    .from(postTargets)
    .innerJoin(
      platformConnections,
      eq(postTargets.connectionId, platformConnections.id),
    )
    .where(
      and(
        eq(postTargets.postId, postId),
        eq(postTargets.status, 'pending'),
      ),
    )

  if (pendingRows.length > 0) {
    await db
      .update(posts)
      .set({ status: 'publishing' })
      .where(eq(posts.id, postId))
  }

  for (const row of pendingRows) {
    await publishTarget(post, row)
  }

  await updatePostStatus(postId)
  return pendingRows.length
}

async function publishTarget(post: Post, row: PendingTargetRow): Promise<void> {
  const { target, connection } = row

  await db
    .update(postTargets)
    .set({ status: 'publishing', attemptedAt: new Date() })
    .where(eq(postTargets.id, target.id))

  let result: PublishResult
  try {
    const credentials = decrypt(connection.credentials) as Record<string, unknown>
    const platformConnection: PlatformConnection = {
      id: connection.id,
      platform: connection.platform as Platform,
      displayName: connection.displayName,
      credentials,
    }
    result = await getAdapter(connection.platform as Platform).publish(
      platformConnection,
      { body: post.body, linkUrl: post.linkUrl ?? undefined },
    )
  } catch (error) {
    result = {
      success: false,
      errorMessage: error instanceof Error ? error.message : String(error),
    }
  }

  await db
    .update(postTargets)
    .set({
      status: result.success ? 'success' : 'failed',
      platformPostUrl: result.platformPostUrl,
      errorMessage: result.success ? null : result.errorMessage,
      attemptedAt: new Date(),
    })
    .where(eq(postTargets.id, target.id))

  if (result.updatedCredentials) {
    await db
      .update(platformConnections)
      .set({ credentials: encrypt(result.updatedCredentials) })
      .where(eq(platformConnections.id, connection.id))
  }
}

/**
 * Recompute a post's overall status from its targets:
 * all resolved + none failed → done; all resolved + any failed → failed;
 * otherwise → publishing.
 */
async function updatePostStatus(postId: string): Promise<void> {
  const targets = await db
    .select({ status: postTargets.status })
    .from(postTargets)
    .where(eq(postTargets.postId, postId))

  if (targets.length === 0) {
    return
  }

  const allFinal = targets.every(
    (t) => t.status === 'success' || t.status === 'failed',
  )
  const anyFailed = targets.some((t) => t.status === 'failed')

  const status: 'done' | 'failed' | 'publishing' = allFinal
    ? anyFailed
      ? 'failed'
      : 'done'
    : 'publishing'

  await db.update(posts).set({ status }).where(eq(posts.id, postId))
}

/**
 * Scheduler entrypoint: find posts that are scheduled and due, and publish
 * their pending targets. Idempotent — safe to run on a recurring cron.
 */
export async function publishDuePosts(): Promise<{
  processedPosts: number
  processedTargets: number
}> {
  const duePosts = await db
    .select()
    .from(posts)
    .where(and(eq(posts.status, 'scheduled'), lte(posts.scheduledAt, new Date())))

  let processedTargets = 0
  for (const post of duePosts) {
    processedTargets += await publishPost(post.id)
  }

  return { processedPosts: duePosts.length, processedTargets }
}
