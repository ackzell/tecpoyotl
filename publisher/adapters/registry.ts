import type { Channel } from '../../shared/channels'
import type { PlatformAdapter } from './types'

import { blueskyAdapter } from './bluesky'
import { instagramAdapter, linkedinAdapter, xAdapter } from './buffer'
import { facebookAdapter } from './facebook'
import { mastodonAdapter } from './mastodon'
import { threadsAdapter } from './threads'

/** Every channel's adapter. A channel without one fails without retries. */
export const adapters: Partial<Record<Channel, PlatformAdapter>> = {
  bluesky: blueskyAdapter,
  facebook: facebookAdapter,
  mastodon: mastodonAdapter,
  threads: threadsAdapter,
  linkedin: linkedinAdapter,
  x: xAdapter,
  instagram: instagramAdapter,
}
