import type { Channel } from '../../shared/channels'
import type { PlatformAdapter } from './types'

import { blueskyAdapter } from './bluesky'
import { facebookAdapter } from './facebook'
import { mastodonAdapter } from './mastodon'
import { threadsAdapter } from './threads'

/**
 * Channels without an adapter (LinkedIn, X and Instagram until the Buffer
 * adapter in step 2) fail without retries.
 */
export const adapters: Partial<Record<Channel, PlatformAdapter>> = {
  bluesky: blueskyAdapter,
  facebook: facebookAdapter,
  mastodon: mastodonAdapter,
  threads: threadsAdapter,
}
