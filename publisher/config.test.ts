import { describe, expect, it } from 'vite-plus/test'

import { parseConfig, threadsTokenDaysLeft } from './config'
import { mediaUrlResolver } from '../shared/media-url'

describe('parseConfig', () => {
  it('defaults the branch to main', () => {
    expect(parseConfig({})).toEqual({ branch: 'main' })
  })

  it('rejects unknown keys, so a token cannot slip in', () => {
    expect(() => parseConfig({ threads: { userId: '1', token: 'abc' } })).toThrow(
      /Invalid tecpoyotl.config.json/,
    )
  })
})

describe('threadsTokenDaysLeft', () => {
  const config = parseConfig({ threads: { userId: '1', tokenExpires: '2026-12-12' } })

  it('counts whole days until expiry', () => {
    expect(threadsTokenDaysLeft(config, new Date('2026-12-05T00:00:00Z'))).toBe(7)
    expect(threadsTokenDaysLeft(config, new Date('2026-12-13T00:00:00Z'))).toBe(-1)
  })

  it('is undefined without an expiry date', () => {
    expect(threadsTokenDaysLeft(parseConfig({}), new Date())).toBeUndefined()
  })
})

describe('mediaUrlResolver', () => {
  it('turns repo paths into raw.githubusercontent.com URLs', () => {
    const resolve = mediaUrlResolver('owner/tecpoyotl', 'main')
    expect(resolve('media/ep42/foto invitada.jpg')).toBe(
      'https://raw.githubusercontent.com/owner/tecpoyotl/main/media/ep42/foto%20invitada.jpg',
    )
    expect(resolve('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
  })

  it('fails for repo paths when the repo is unknown', () => {
    expect(() => mediaUrlResolver(undefined, 'main')('media/a.jpg')).toThrow(/repo/)
  })
})
