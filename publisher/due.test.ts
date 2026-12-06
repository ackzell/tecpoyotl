import { describe, expect, it } from 'vite-plus/test'

import type { Post } from '../shared/post'
import { channelsToPublish, findDue, findStuck, nextWake } from './due'
import type { StatusFile } from './status'

const now = new Date('2026-12-12T16:00:00Z')

function post(id: string, overrides: Partial<Post> = {}): Post {
  return {
    id,
    publishAt: '2026-12-12T09:00:00-06:00', // 15:00 UTC, an hour before `now`
    channels: ['bluesky', 'x'],
    media: [],
    text: {},
    body: '¡Nuevo episodio!',
    ...overrides,
  }
}

describe('channelsToPublish', () => {
  it('includes pending channels and failed ones with attempts left', () => {
    const status: StatusFile = {
      bluesky: { state: 'failed', at: '', attempts: 2 },
      x: { state: 'failed', at: '', attempts: 3 },
    }
    expect(channelsToPublish(post('a'), status)).toEqual(['bluesky'])
    expect(channelsToPublish(post('a'), {})).toEqual(['bluesky', 'x'])
  })

  it('includes channels whose video is still processing, but not publishing ones', () => {
    const status: StatusFile = {
      bluesky: { state: 'processing', at: '', processing: { jobId: 'j1' } },
      x: { state: 'publishing', at: '' },
    }
    expect(channelsToPublish(post('a'), status)).toEqual(['bluesky'])
  })

  it('skips success and publishing', () => {
    const status: StatusFile = {
      bluesky: { state: 'success', at: '' },
      x: { state: 'publishing', at: '' },
    }
    expect(channelsToPublish(post('a'), status)).toEqual([])
  })
})

describe('findDue', () => {
  it('compares publishAt by instant, honouring its offset', () => {
    const later = post('later', { publishAt: '2026-12-12T11:00:00-06:00' }) // 17:00 UTC
    expect(findDue([post('a'), later], new Map(), now).map((d) => d.post.id)).toEqual(['a'])
  })

  it('treats publishAt equal to now as due', () => {
    expect(
      findDue([post('a', { publishAt: '2026-12-12T16:00:00Z' })], new Map(), now),
    ).toHaveLength(1)
  })

  it('skips drafts', () => {
    const posts = [post('a', { draft: true }), post('b', { publishAt: undefined })]
    expect(findDue(posts, new Map(), now)).toEqual([])
  })

  it('skips posts with nothing left to publish', () => {
    const statuses = new Map<string, StatusFile>([
      ['a', { bluesky: { state: 'success', at: '' }, x: { state: 'success', at: '' } }],
    ])
    expect(findDue([post('a')], statuses, now)).toEqual([])
  })

  it('orders oldest first', () => {
    const posts = [post('b'), post('a', { publishAt: '2026-12-11T09:00:00Z' })]
    expect(findDue(posts, new Map(), now).map((d) => d.post.id)).toEqual(['a', 'b'])
  })
})

describe('findStuck', () => {
  it('lists channels left in publishing', () => {
    const statuses = new Map<string, StatusFile>([
      ['a', { bluesky: { state: 'publishing', at: 't' }, x: { state: 'success', at: '' } }],
    ])
    expect(findStuck(statuses)).toEqual([{ postId: 'a', channel: 'bluesky', since: 't' }])
  })
})

describe('nextWake', () => {
  const delay = 5 * 60_000

  it('returns null when nothing is waiting', () => {
    const done: StatusFile = {
      bluesky: { state: 'success', at: '' },
      x: { state: 'success', at: '' },
    }
    const draft = post('draft', { publishAt: undefined })
    expect(nextWake([], new Map(), now, delay)).toBeNull()
    expect(nextWake([post('a'), draft], new Map([['a', done]]), now, delay)).toBeNull()
  })

  it('picks the earliest future publishAt', () => {
    const posts = [
      post('late', { publishAt: '2026-12-12T12:00:00-06:00' }), // 18:00 UTC
      post('soon', { publishAt: '2026-12-12T16:30:00Z' }),
    ]
    expect(nextWake(posts, new Map(), now, delay)).toEqual(new Date('2026-12-12T16:30:00Z'))
  })

  it('wakes a post that is already due after the delay', () => {
    const later = post('later', { publishAt: '2026-12-12T17:00:00Z' })
    expect(nextWake([post('due'), later], new Map(), now, 0)).toEqual(now)
    expect(nextWake([post('due'), later], new Map(), now, delay)).toEqual(
      new Date(now.getTime() + delay),
    )
  })

  it('wakes for retries and processing videos, not for stuck or used-up channels', () => {
    const retry: StatusFile = {
      bluesky: { state: 'success', at: '' },
      x: { state: 'failed', at: '', attempts: 1 },
    }
    const processing: StatusFile = {
      bluesky: { state: 'processing', at: '', processing: { jobId: 'j1' } },
      x: { state: 'success', at: '' },
    }
    const stuck: StatusFile = {
      bluesky: { state: 'publishing', at: '' },
      x: { state: 'failed', at: '', attempts: 3 },
    }
    const after = new Date(now.getTime() + delay)
    expect(nextWake([post('a')], new Map([['a', retry]]), now, delay)).toEqual(after)
    expect(nextWake([post('a')], new Map([['a', processing]]), now, delay)).toEqual(after)
    expect(nextWake([post('a')], new Map([['a', stuck]]), now, delay)).toBeNull()
  })
})
