import type { Channel } from '../../shared/channels'
import type { PlatformAdapter } from './types'

import { blueskyAdapter } from './bluesky'
import { facebookAdapter } from './facebook'
import { threadsAdapter } from './threads'

/**
 * Channels without an adapter (Mastodon until built; LinkedIn, X and
 * Instagram until the Buffer adapter in step 2) fail without retries.
 */
export const adapters: Partial<Record<Channel, PlatformAdapter>> = {
  bluesky: blueskyAdapter,
  facebook: facebookAdapter,
  threads: threadsAdapter,
}
