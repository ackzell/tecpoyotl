import { z } from 'zod'

/**
 * `tecpoyotl.config.json`: non-secret settings, committed. The repo is public,
 * so this must never hold a token; unknown keys are rejected to catch one
 * being added by mistake.
 */
export const configSchema = z.strictObject({
  /** `owner/name`, for media URLs. Defaults to `GITHUB_REPOSITORY` in Actions. */
  repo: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/, 'must be owner/name')
    .optional(),
  /** Branch media files are served from. */
  branch: z.string().min(1).default('main'),
  mastodon: z.strictObject({ instanceUrl: z.url({ protocol: /^https$/ }) }).optional(),
  facebook: z.strictObject({ pageId: z.string().min(1) }).optional(),
  threads: z
    .strictObject({
      userId: z.string().min(1),
      /** When the hand-renewed token expires (YYYY-MM-DD). Update it on renewal. */
      tokenExpires: z.iso.date().optional(),
    })
    .optional(),
  /**
   * The clock Worker's wake endpoint (`https://…/api/wake`). The publisher
   * reports the next due moment there; requests need `WAKE_SECRET`.
   */
  wakeUrl: z.url({ protocol: /^https$/ }).optional(),
  /** When the Worker's `DISPATCH_TOKEN` expires (YYYY-MM-DD). Update it on renewal. */
  dispatchTokenExpires: z.iso.date().optional(),
  /** Buffer channel IDs (from Buffer's `channels` query). */
  buffer: z
    .strictObject({
      linkedin: z.string().min(1).optional(),
      x: z.string().min(1).optional(),
      instagram: z.string().min(1).optional(),
    })
    .optional(),
})

export type Config = z.infer<typeof configSchema>

export function parseConfig(data: unknown): Config {
  const result = configSchema.safeParse(data)
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ')
    throw new Error(`Invalid tecpoyotl.config.json: ${details}`)
  }
  return result.data
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Days until a YYYY-MM-DD date (negative once past), or undefined without one. */
export function daysUntil(date: string | undefined, now: Date): number | undefined {
  if (!date) return undefined
  return Math.floor((Date.parse(`${date}T00:00:00Z`) - now.getTime()) / DAY_MS)
}

/** Days until the Threads token expires (negative once past), or undefined if unknown. */
export function threadsTokenDaysLeft(config: Config, now: Date): number | undefined {
  return daysUntil(config.threads?.tokenExpires, now)
}
