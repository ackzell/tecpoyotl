import type { Platform, PlatformAdapter } from './types'

import { blueskyAdapter } from './bluesky'
import { facebookAdapter } from './facebook'
import { threadsAdapter } from './threads'

const adapters: Record<Platform, PlatformAdapter> = {
  bluesky: blueskyAdapter,
  facebook: facebookAdapter,
  threads: threadsAdapter,
}

export function getAdapter(platform: Platform): PlatformAdapter {
  const adapter = adapters[platform]
  if (!adapter) {
    throw new Error(`No adapter registered for platform: ${platform}`)
  }
  return adapter
}
