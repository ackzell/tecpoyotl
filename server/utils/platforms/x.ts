import type { PlatformAdapter } from './types'

/**
 * X (v2 API, pay-per-use — posting with a link costs more). Not implemented
 * yet; never call it speculatively.
 */
export const xAdapter: PlatformAdapter = {
  platform: 'x',
  async publish() {
    throw new Error('Not implemented: x adapter')
  },
}
