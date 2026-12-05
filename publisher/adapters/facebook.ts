import type { PlatformAdapter } from './types'

/**
 * Facebook (Graph API, Page token). Not implemented yet.
 */
export const facebookAdapter: PlatformAdapter = {
  channel: 'facebook',
  async publish() {
    throw new Error('Not implemented: facebook adapter')
  },
}
