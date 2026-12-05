import { z } from 'zod'

import { channelSchema } from '../shared/post'
import type { Channel } from '../shared/channels'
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

export function channelState(status: StatusFile, channel: Channel): ChannelState {
  return status[channel]?.state ?? 'pending'
}
