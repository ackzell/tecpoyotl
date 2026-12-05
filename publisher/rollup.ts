/**
 * Per-channel state, as stored in `status/<post>.json`. A channel with no
 * entry is `pending`.
 */
export type ChannelState = 'pending' | 'publishing' | 'processing' | 'success' | 'failed'

/** A post's overall state, computed from its channels and never stored. */
export type PostState = 'scheduled' | 'publishing' | 'done' | 'failed'

/**
 * Roll a post's channel states up into one state. Ported from the former
 * Postgres orchestrator (`server/utils/publish.ts`):
 * all resolved + none failed → done; all resolved + any failed → failed;
 * otherwise → publishing. Nothing started yet → scheduled.
 */
export function rollUp(states: readonly ChannelState[]): PostState {
  if (states.every((s) => s === 'pending')) {
    return 'scheduled'
  }

  const allFinal = states.every((s) => s === 'success' || s === 'failed')
  if (!allFinal) {
    return 'publishing'
  }

  return states.some((s) => s === 'failed') ? 'failed' : 'done'
}
