import {
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const platformEnum = pgEnum('platform', [
  'bluesky',
  'linkedin',
  'facebook',
  'threads',
  'x',
])

export const postStatusEnum = pgEnum('post_status', [
  'draft',
  'scheduled',
  'publishing',
  'done',
  'failed',
])

export const targetStatusEnum = pgEnum('target_status', [
  'pending',
  'publishing',
  'success',
  'failed',
])

export const platformConnections = pgTable('platform_connections', {
  id: uuid('id').primaryKey().defaultRandom(),
  platform: platformEnum('platform').notNull(),
  displayName: text('display_name').notNull(),
  credentials: text('credentials').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
})

export const posts = pgTable('posts', {
  id: uuid('id').primaryKey().defaultRandom(),
  body: text('body').notNull(),
  linkUrl: text('link_url'),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  status: postStatusEnum('status').notNull().default('draft'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
})

export const postTargets = pgTable(
  'post_targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => platformConnections.id, { onDelete: 'cascade' }),
    status: targetStatusEnum('status').notNull().default('pending'),
    platformPostUrl: text('platform_post_url'),
    errorMessage: text('error_message'),
    attemptedAt: timestamp('attempted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('post_targets_post_connection_unique').on(
      table.postId,
      table.connectionId,
    ),
  ],
)

export type Connection = typeof platformConnections.$inferSelect
export type Post = typeof posts.$inferSelect
export type PostTarget = typeof postTargets.$inferSelect
