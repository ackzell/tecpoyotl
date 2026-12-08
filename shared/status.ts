import { z } from 'zod'

import { channelSchema } from './post'
import type { Channel } from './channels'
import type { ChannelState } from './rollup'

/** One channel's entry in `status/<post>.json`. No entry means pending. */
export const channelStatusSchema = z.object({
  state: z.enum(['publishing', 'processing', 'success', 'failed']),
  /** When the state was written, ISO UTC. */
  at: z.string(),
  url: z.string().optional(),
  error: z.string().optional(),
  /** Failed attempts so far. */
  attempts: z.number().int().nonnegative().optional(),
  /** The platform's IDs while it processes a video (`processing`, or kept while claimed). */
  processing: z.record(z.string(), z.string()).optional(),
  /** When processing started, ISO UTC. */
  since: z.string().optional(),
})

export const statusFileSchema = z.partialRecord(channelSchema, channelStatusSchema)

export type ChannelStatus = z.infer<typeof channelStatusSchema>
export type StatusFile = z.infer<typeof statusFileSchema>

/** Parse a status file's JSON text. */
export function parseStatusFile(
  text: string,
): { ok: true; status: StatusFile } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not valid JSON' }
  }
  const result = statusFileSchema.safeParse(data)
  if (result.success) return { ok: true, status: result.data }
  const issue = result.error.issues[0]
  const where = issue?.path.length ? `${issue.path.join('.')}: ` : ''
  return { ok: false, error: `invalid: ${where}${issue?.message}` }
}

export function channelState(status: StatusFile, channel: Channel): ChannelState {
  return status[channel]?.state ?? 'pending'
}
