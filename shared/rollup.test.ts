import { describe, expect, it } from 'vite-plus/test'

import { rollUp } from './rollup'

describe('rollUp', () => {
  it('is scheduled when nothing has started', () => {
    expect(rollUp(['pending', 'pending'])).toBe('scheduled')
  })

  it('is publishing while any channel is unresolved', () => {
    expect(rollUp(['success', 'publishing'])).toBe('publishing')
    expect(rollUp(['success', 'pending'])).toBe('publishing')
  })

  it('is done when every channel succeeded', () => {
    expect(rollUp(['success', 'success'])).toBe('done')
  })

  it('is failed when all are resolved and any failed', () => {
    expect(rollUp(['success', 'failed'])).toBe('failed')
  })
})
