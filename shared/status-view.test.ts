import { describe, expect, it } from 'vite-plus/test'

import { buildStatusView, type RepoFiles } from './status-view'

const now = new Date('2026-12-12T16:00:00Z')

const post = (id: string, frontmatter: string) => ({
  id,
  text: `---\nchannels: [bluesky, mastodon]\n${frontmatter}\n---\n\nhello\n`,
})
const view = (files: Partial<RepoFiles>) =>
  buildStatusView(
    { repo: 'owner/repo', branch: 'main', posts: [], statuses: [], media: [], ...files },
    now,
  )
const past = 'publishAt: 2026-12-12T15:00:00Z'

describe('buildStatusView', () => {
  it('sorts newest first with undated drafts on top, and flags overdue posts', () => {
    const { posts } = view({
      posts: [
        post('late', past),
        post('idea', ''),
        post('next', 'publishAt: 2026-12-13T10:00:00-06:00'),
        post('held', 'publishAt: 2026-12-11T10:00:00Z\ndraft: true'),
      ],
    })
    expect(posts.map((p) => [p.id, p.state, p.overdue])).toEqual([
      ['idea', 'draft', false],
      ['next', 'scheduled', false],
      ['late', 'scheduled', true],
      ['held', 'draft', false],
    ])
  })

  it('shows what the post says, with media as URLs', () => {
    const own = 'text:\n  mastodon: hi masto'
    const { posts } = view({
      posts: [
        post(
          'a',
          `${own}\nlink: https://example.com/\nmedia:\n  - { src: media/a/y.jpg, alt: y }\n  - { src: https://example.com/z.png, alt: z }`,
        ),
        post('b', `${own}\n  bluesky: hi sky`),
      ],
      media: ['media/a/y.jpg'],
    })
    expect(posts[0]!.content).toEqual({
      body: 'hello',
      overrides: [{ channel: 'mastodon', text: 'hi masto' }],
      link: 'https://example.com/',
      media: [
        {
          url: 'https://raw.githubusercontent.com/owner/repo/main/media/a/y.jpg',
          alt: 'y',
          kind: 'image',
        },
        { url: 'https://example.com/z.png', alt: 'z', kind: 'image' },
      ],
    })
    // Every channel has its own text: nobody posts the body.
    expect(posts[1]!.content.body).toBeUndefined()
  })

  it('tells failures that will be retried from final ones', () => {
    const at = '2026-12-12T15:01:00Z'
    const status = {
      bluesky: { state: 'failed', at, attempts: 1, error: 'down' },
      mastodon: { state: 'failed', at, attempts: 3, error: 'no' },
    }
    const { posts } = view({
      posts: [post('a', past)],
      statuses: [{ id: 'a', text: JSON.stringify(status) }],
    })
    expect(posts[0]!.state).toBe('failed')
    expect(posts[0]!.channels.map((c) => c.willRetry)).toEqual([true, false])
  })

  it('calls publishing stuck only once no run can still be working on it', () => {
    const status = {
      bluesky: { state: 'publishing', at: '2026-12-12T15:59:00Z' },
      mastodon: { state: 'publishing', at: '2026-12-12T15:30:00Z' },
    }
    const { posts } = view({
      posts: [post('a', past)],
      statuses: [{ id: 'a', text: JSON.stringify(status) }],
    })
    expect(posts[0]!.channels.map((c) => c.stuck)).toEqual([false, true])
  })

  it('lists invalid posts, missing media and broken status files as problems', () => {
    const { posts, problems } = view({
      posts: [
        post('broken', 'publishAt: soon'),
        post('no-file', `${past}\nmedia:\n  - { src: media/a/x.jpg, alt: x }`),
        post('has-file', `${past}\nmedia:\n  - { src: media/a/y.jpg, alt: y }`),
        post('unknown', past),
      ],
      statuses: [{ id: 'unknown', text: '{' }],
      media: ['media/a/y.jpg'],
    })
    expect(posts.map((p) => p.id)).toEqual(['has-file'])
    expect(problems.map((p) => p.file)).toEqual([
      'status/unknown.json',
      'posts/broken.md',
      'posts/no-file.md',
    ])
  })
})
