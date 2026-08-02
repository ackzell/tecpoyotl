import type { PlatformAdapter } from './types'

/**
 * Threads (Meta Graph API variant, container + publish two-step flow).
 * Not implemented yet.
 */
export const threadsAdapter: PlatformAdapter = {
  platform: 'threads',
  async publish() {
    throw new Error('Not implemented: threads adapter')
  },
}
