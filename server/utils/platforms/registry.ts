import type { Platform, PlatformAdapter } from './types'

import { blueskyAdapter } from './bluesky'
import { facebookAdapter } from './facebook'
import { linkedinAdapter } from './linkedin'
import { threadsAdapter } from './threads'
import { xAdapter } from './x'

const adapters: Record<Platform, PlatformAdapter> = {
  bluesky: blueskyAdapter,
  linkedin: linkedinAdapter,
  facebook: facebookAdapter,
  threads: threadsAdapter,
  x: xAdapter,
}

export function getAdapter(platform: Platform): PlatformAdapter {
  const adapter = adapters[platform]
  if (!adapter) {
    throw new Error(`No adapter registered for platform: ${platform}`)
  }
  return adapter
}
