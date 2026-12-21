import { describe, expect, it } from 'vite-plus/test'

import { isDraft, mediaKind, parsePost, type Post } from './post'

function parseOk(source: string): Post {
  const result = parsePost('2026-12-12-ep42', source)
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.post
}

function parseErrors(source: string): string[] {
  const result = parsePost('2026-12-12-ep42', source)
  if (result.ok) throw new Error('expected errors')
  return result.errors
}

const full = `---
publishAt: 2026-12-12T09:00:00-06:00
channels: [bluesky, mastodon, facebook, threads, linkedin, x, instagram]
link: https://example-podcast.fm/42
media:
  - src: media/2026-12-12-ep42/guest.jpg
    alt: Our guest laughing at the mic
  - src: https://cdn.example-podcast.fm/covers/42.jpg
    alt: Episode 42 cover art
text:
  x: Shorter version for X's 280 characters
---

New episode! We talk about ...
`

describe('mediaKind', () => {
  it('treats video extensions as video and everything else as an image', () => {
    expect(mediaKind({ src: 'https://cdn.example/clip.MP4' })).toBe('video')
    expect(mediaKind({ src: 'https://cdn.example/clip.mov?v=2' })).toBe('video')
    expect(mediaKind({ src: 'https://cdn.example/clip.webm#t' })).toBe('video')
    expect(mediaKind({ src: 'media/ep42/a.jpg' })).toBe('image')
    expect(mediaKind({ src: 'https://cdn.example/stream?id=mp4' })).toBe('image')
  })

  it('lets an explicit type win', () => {
    expect(mediaKind({ src: 'https://host.example/v/123', type: 'video' })).toBe('video')
  })
})

describe('parsePost', () => {
  it('parses the example from the plan', () => {
    const post = parseOk(full)
    expect(post.id).toBe('2026-12-12-ep42')
    expect(post.channels).toHaveLength(7)
    expect(post.media).toHaveLength(2)
    expect(post.text.x).toBe("Shorter version for X's 280 characters")
    expect(post.body).toBe('New episode! We talk about ...')
  })

  it('keeps an unquoted publishAt as a string with its offset', () => {
    expect(parseOk(full).publishAt).toBe('2026-12-12T09:00:00-06:00')
  })

  it('defaults media and text to empty', () => {
    const post = parseOk('---\nchannels: [bluesky]\n---\nHi')
    expect(post.media).toEqual([])
    expect(post.text).toEqual({})
  })

  it('handles CRLF line endings', () => {
    expect(parseOk('---\r\nchannels: [bluesky]\r\n---\r\nHi\r\n').body).toBe('Hi')
  })

  it('rejects a publishAt without an offset', () => {
    const errors = parseErrors('---\npublishAt: 2026-12-12T09:00:00\nchannels: [x]\n---\nHi')
    expect(errors[0]).toMatch(/^publishAt: /)
  })

  it('accepts a Z offset', () => {
    expect(parseOk('---\npublishAt: 2026-12-12T15:00:00Z\nchannels: [x]\n---\nHi').publishAt).toBe(
      '2026-12-12T15:00:00Z',
    )
  })

  it('rejects a file without frontmatter', () => {
    expect(parseErrors('Just text')[0]).toMatch(/frontmatter/)
  })

  it('rejects invalid YAML', () => {
    expect(parseErrors('---\nchannels: [x\n---\nHi')[0]).toMatch(/invalid YAML/)
  })

  it('rejects unknown channels, keys, and duplicates', () => {
    expect(parseErrors('---\nchannels: [myspace]\n---\nHi')[0]).toMatch(/^channels\.0: /)
    expect(parseErrors('---\nchannels: [x]\npublishedAt: soon\n---\nHi')[0]).toMatch(/publishedAt/)
    expect(parseErrors('---\nchannels: [x, x]\n---\nHi')[0]).toMatch(/twice/)
    expect(parseErrors('---\nchannels: []\n---\nHi')[0]).toMatch(/at least one/)
  })

  it('rejects media without alt text or outside media/', () => {
    const noAlt = '---\nchannels: [x]\nmedia:\n  - src: media/a.jpg\n    alt: " "\n---\nHi'
    expect(parseErrors(noAlt)[0]).toMatch(/^media\.0\.alt: /)
    const bad = '---\nchannels: [x]\nmedia:\n  - src: /etc/passwd\n    alt: a\n---\nHi'
    expect(parseErrors(bad)[0]).toMatch(/^media\.0\.src: /)
    const http = '---\nchannels: [x]\nmedia:\n  - src: http://a.com/a.jpg\n    alt: a\n---\nHi'
    expect(parseErrors(http)[0]).toMatch(/^media\.0\.src: /)
    const up = '---\nchannels: [x]\nmedia:\n  - src: media/../.env\n    alt: a\n---\nHi'
    expect(parseErrors(up)[0]).toMatch(/\.\./)
  })

  it('rejects a text override for a channel not in channels', () => {
    expect(parseErrors('---\nchannels: [bluesky]\ntext:\n  x: Hi\n---\nHi')).toEqual([
      'text.x: x is not in channels',
    ])
  })
})

describe('isDraft', () => {
  it('is a draft without publishAt or with draft: true', () => {
    expect(isDraft(parseOk('---\nchannels: [x]\n---\nHi'))).toBe(true)
    expect(
      isDraft(parseOk('---\npublishAt: 2026-12-12T09:00:00Z\ndraft: true\nchannels: [x]\n---\nHi')),
    ).toBe(true)
    expect(isDraft(parseOk('---\npublishAt: 2026-12-12T09:00:00Z\nchannels: [x]\n---\nHi'))).toBe(
      false,
    )
  })
})
