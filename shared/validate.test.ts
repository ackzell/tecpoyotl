import { describe, expect, it } from 'vite-plus/test'

import type { Channel } from './channels'
import type { MediaItem, Post } from './post'
import { channelText, linkPlacement, textLength, validatePost } from './validate'

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: 'p',
    channels: ['bluesky'],
    media: [],
    text: {},
    body: 'Hello',
    ...overrides,
  }
}

const image: MediaItem = { src: 'media/p/a.jpg', alt: 'An image' }
const video: MediaItem = { src: 'https://cdn.example/clip.mp4', alt: 'A clip' }
const link = 'https://example-podcast.fm/42'

describe('linkPlacement and channelText', () => {
  it('uses a card on Bluesky, Facebook and LinkedIn when there is no media', () => {
    const p = post({ link })
    for (const c of ['bluesky', 'facebook', 'linkedin'] as Channel[]) {
      expect(linkPlacement(p, c)).toBe('card')
      expect(channelText(p, c)).toBe('Hello')
    }
  })

  it('adds the link to the text on Mastodon, Threads and X', () => {
    const p = post({ link })
    for (const c of ['mastodon', 'threads', 'x'] as Channel[]) {
      expect(channelText(p, c)).toBe(`Hello\n\n${link}`)
    }
  })

  it('leaves the link out on Instagram', () => {
    expect(channelText(post({ link, media: [image] }), 'instagram')).toBe('Hello')
  })

  it('puts the link in the text instead of a card when there is media', () => {
    const p = post({ link, media: [image] })
    expect(linkPlacement(p, 'bluesky')).toBe('text')
    expect(channelText(p, 'facebook')).toBe(`Hello\n\n${link}`)
  })

  it('uses a channel override instead of the body', () => {
    const p = post({ channels: ['bluesky', 'x'], text: { x: 'Short' } })
    expect(channelText(p, 'x')).toBe('Short')
    expect(channelText(p, 'bluesky')).toBe('Hello')
  })

  it('has no text placement without a link', () => {
    expect(linkPlacement(post(), 'x')).toBe('none')
  })
})

describe('textLength', () => {
  it('counts graphemes, not UTF-16 units', () => {
    expect(textLength('👩‍👩‍👧‍👦é', {})).toBe(2)
  })

  it('counts Spanish accents, ñ, ¿ and ¡ as one character, even decomposed', () => {
    expect(textLength('¿Año nuevo? ¡Sí!', {})).toBe(16)
    expect(textLength('An\u0303o', {})).toBe(3)
  })

  it('counts each URL as urlLength where set', () => {
    const text = `Hi ${link} and https://a.co`
    expect(textLength(text, { urlLength: 23 })).toBe('Hi  and '.length + 46)
    expect(textLength(text, {})).toBe(text.length)
  })

  it('counts emoji as UTF-8 bytes where emojiAsBytes is set (Threads)', () => {
    expect(textLength('Hola 🎙️', { emojiAsBytes: true })).toBe(5 + 7)
    expect(textLength('¡Año! 🇲🇽', { emojiAsBytes: true })).toBe(6 + 8)
    expect(textLength('Hola 🎙️', {})).toBe(6)
  })

  it('counts each emoji as emojiLength where set (X)', () => {
    expect(textLength('Visit! 🎧', { emojiLength: 2 })).toBe(7 + 2)
    expect(textLength('¡Año! 🇲🇽 🎙️', { emojiLength: 2 })).toBe(6 + 2 + 1 + 2)
    expect(textLength('Visit! 🎧', {})).toBe(8)
  })

  it('counts line breaks as newlineLength', () => {
    expect(textLength('a\nb\r\nc', { newlineLength: 2 })).toBe(7)
    expect(textLength('a\nb', {})).toBe(3)
  })
})

describe('validatePost', () => {
  it('accepts a valid post', () => {
    expect(validatePost(post({ channels: ['bluesky', 'x', 'mastodon'] }))).toEqual([])
  })

  it('checks each channel limit against its own final text', () => {
    const body = 'a'.repeat(290)
    expect(validatePost(post({ channels: ['bluesky', 'x'], body }))).toEqual([
      'x: text is 290 characters, the limit is 280',
    ])
    // The link counts on X (as 23) but not on Bluesky, where it's a card.
    const errors = validatePost(post({ channels: ['bluesky', 'x'], body: 'a'.repeat(260), link }))
    expect(errors).toEqual(['x: text is 285 characters, the limit is 280'])
  })

  it('never limits Facebook', () => {
    expect(validatePost(post({ channels: ['facebook'], body: 'a'.repeat(100_000) }))).toEqual([])
  })

  it('requires media on Instagram', () => {
    expect(validatePost(post({ channels: ['instagram'] }))).toEqual([
      'instagram: needs an image or a video',
    ])
    expect(validatePost(post({ channels: ['instagram'], media: [image] }))).toEqual([])
  })

  it('checks the image count per channel', () => {
    const media = Array.from({ length: 5 }, () => image)
    expect(validatePost(post({ channels: ['bluesky', 'threads'], media }))).toEqual([
      'bluesky: 5 images, the limit is 4',
    ])
  })

  it('checks the number of links on Threads', () => {
    const body = Array.from({ length: 6 }, (_, i) => `https://a.co/${i}`).join(' ')
    expect(validatePost(post({ channels: ['threads', 'mastodon'], body }))).toEqual([
      'threads: 6 links, the limit is 5',
    ])
    expect(validatePost(post({ channels: ['threads'], body: `${link} ${link}` }))).toEqual([])
  })

  it('counts emoji as bytes against the Threads limit', () => {
    const body = '🎙'.repeat(126)
    expect(validatePost(post({ channels: ['threads', 'mastodon'], body }))).toEqual([
      'threads: text is 504 characters, the limit is 500',
    ])
  })

  it('rejects a channel with nothing to post', () => {
    expect(validatePost(post({ body: '' }))).toEqual([
      'bluesky: nothing to post (no text and no media)',
    ])
    expect(validatePost(post({ body: '', media: [image] }))).toEqual([])
  })

  it('checks that repo media files exist, but not URLs', () => {
    const media: MediaItem[] = [image, { src: 'https://cdn.example.com/a.jpg', alt: 'a' }]
    const seen: string[] = []
    const errors = validatePost(post({ media }), {
      fileExists: (p) => {
        seen.push(p)
        return false
      },
    })
    expect(seen).toEqual(['media/p/a.jpg'])
    expect(errors).toEqual(['media: media/p/a.jpg does not exist'])
  })
})

describe('validatePost with video', () => {
  const all: Channel[] = [
    'bluesky',
    'mastodon',
    'facebook',
    'threads',
    'linkedin',
    'x',
    'instagram',
  ]

  it('accepts one video on every channel, Instagram included', () => {
    expect(validatePost(post({ channels: all, media: [video] }))).toEqual([])
  })

  it('wants videos as https URLs, not repo files', () => {
    const errors = validatePost(post({ media: [{ src: 'media/p/clip.mp4', alt: 'A' }] }))
    expect(errors).toContain('media: media/p/clip.mp4: videos stay out of Git; use an https URL')
  })

  it('refuses a video together with other media', () => {
    expect(validatePost(post({ media: [video, image] }))).toEqual([
      'media: a post with a video holds only that video',
    ])
  })

  it('puts the link in the text instead of a card, as with images', () => {
    expect(linkPlacement(post({ link, media: [video] }), 'bluesky')).toBe('text')
  })
})
