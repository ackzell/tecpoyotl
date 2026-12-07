import { describe, expect, it } from 'vite-plus/test'

import type { Channel } from '../shared/channels'
import type { Post } from '../shared/post'
import { FinalError, type PlatformAdapter, type PostToPublish } from './adapters/types'
import { PROCESSING_TIMEOUT_MS, run, safeError, type RunOptions } from './publish'
import type { StatusFile } from '../shared/status'

const now = new Date('2026-12-12T16:00:00Z')
const link = 'https://example-podcast.fm/42'

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: 'ep42',
    publishAt: '2026-12-12T09:00:00-06:00',
    channels: ['bluesky', 'mastodon'],
    media: [],
    text: {},
    body: '¡Nuevo episodio!',
    ...overrides,
  }
}

/** Records every store and adapter call, in order. */
function harness(overrides: Partial<RunOptions> = {}, fail: Channel[] = []) {
  const events: string[] = []
  const written = new Map<string, StatusFile>()
  const received: Partial<Record<Channel, PostToPublish>> = {}

  const adapter = (channel: Channel): PlatformAdapter => ({
    channel,
    async publish(p) {
      events.push(`publish ${channel}`)
      received[channel] = p
      if (fail.includes(channel)) throw new Error(`boom with secret-token-value`)
      return { url: `https://${channel}.example/1` }
    },
  })

  const options: RunOptions = {
    posts: [post()],
    statuses: new Map(),
    adapters: { bluesky: adapter('bluesky'), mastodon: adapter('mastodon') },
    context: { config: { branch: 'main' }, env: { MASTODON_TOKEN: 'secret-token-value' } },
    resolveMediaUrl: (src) => `https://raw.example/${src}`,
    now: () => now,
    store: {
      writeStatus: (id, status) => {
        events.push(`write ${id}`)
        written.set(id, structuredClone(status))
      },
      commit: async (ids, message) => {
        events.push(`commit ${message}`)
      },
    },
    ...overrides,
  }
  return { options, events, written, received }
}

describe('run', () => {
  it('claims and commits before calling any adapter, then commits results', async () => {
    const h = harness()
    const claims: StatusFile[] = []
    h.options.store.writeStatus = (id, status) => {
      h.events.push(`write ${id}`)
      claims.push(structuredClone(status))
      h.written.set(id, structuredClone(status))
    }
    const report = await run(h.options)

    expect(h.events).toEqual([
      'write ep42',
      'commit status: claim ep42',
      'publish bluesky',
      'publish mastodon',
      'write ep42',
      'commit status: ep42 (bluesky ok, mastodon ok)',
    ])
    expect(claims[0]).toEqual({
      bluesky: { state: 'publishing', at: now.toISOString() },
      mastodon: { state: 'publishing', at: now.toISOString() },
    })
    expect(h.written.get('ep42')).toEqual({
      bluesky: { state: 'success', at: now.toISOString(), url: 'https://bluesky.example/1' },
      mastodon: { state: 'success', at: now.toISOString(), url: 'https://mastodon.example/1' },
    })
    expect(report.outcomes.every((o) => o.ok)).toBe(true)
  })

  it('does not publish if the claim cannot be pushed', async () => {
    const h = harness()
    h.options.store.commit = async () => {
      throw new Error('push rejected')
    }
    await expect(run(h.options)).rejects.toThrow('push rejected')
    expect(h.events.some((e) => e.startsWith('publish'))).toBe(false)
  })

  it('passes each channel its own text, card link and media URLs', async () => {
    const h = harness({ posts: [post({ link })] })
    await run(h.options)
    expect(h.received.bluesky).toEqual({
      id: 'ep42',
      text: '¡Nuevo episodio!',
      cardLink: link,
      media: [],
    })
    expect(h.received.mastodon).toEqual({
      id: 'ep42',
      text: `¡Nuevo episodio!\n\n${link}`,
      cardLink: undefined,
      media: [],
    })

    const withImage = harness({
      posts: [post({ link, media: [{ src: 'media/ep42/a.jpg', alt: 'Invitada' }] })],
    })
    await run(withImage.options)
    expect(withImage.received.bluesky).toEqual({
      id: 'ep42',
      text: `¡Nuevo episodio!\n\n${link}`,
      cardLink: undefined,
      media: [{ url: 'https://raw.example/media/ep42/a.jpg', alt: 'Invitada', type: 'image' }],
    })
  })

  it('records failures with a scrubbed error and counts attempts', async () => {
    const statuses = new Map<string, StatusFile>([
      ['ep42', { mastodon: { state: 'failed', at: 'earlier', error: 'x', attempts: 1 } }],
    ])
    const h = harness({ statuses }, ['mastodon'])
    const report = await run(h.options)

    expect(h.written.get('ep42')?.mastodon).toEqual({
      state: 'failed',
      at: now.toISOString(),
      error: 'boom with ***',
      attempts: 2,
    })
    expect(h.written.get('ep42')?.bluesky?.state).toBe('success')
    expect(h.events.at(-1)).toBe('commit status: ep42 (bluesky ok, mastodon failed)')
    expect(report.outcomes.filter((o) => !o.ok)).toHaveLength(1)
  })

  it('fails a channel with no adapter without retries', async () => {
    const h = harness({ posts: [post({ channels: ['x'] })] })
    await run(h.options)
    expect(h.written.get('ep42')?.x).toEqual({
      state: 'failed',
      at: now.toISOString(),
      error: 'No adapter for x yet',
      attempts: 3,
    })
  })

  it('fails a channel without retries when the adapter throws a FinalError', async () => {
    const h = harness()
    h.options.adapters.mastodon = {
      channel: 'mastodon',
      publish: async () => {
        throw new FinalError('may already be out')
      },
    }
    await run(h.options)
    expect(h.written.get('ep42')?.mastodon).toEqual({
      state: 'failed',
      at: now.toISOString(),
      error: 'may already be out',
      attempts: 3,
    })
  })

  it('keeps entries for channels not published in this run', async () => {
    const done = { state: 'success' as const, at: 'earlier', url: 'u' }
    const h = harness({ statuses: new Map([['ep42', { bluesky: done }]]) })
    await run(h.options)
    expect(h.events).not.toContain('publish bluesky')
    expect(h.written.get('ep42')?.bluesky).toEqual(done)
  })

  it('reports a results commit failure and carries on', async () => {
    const h = harness({ posts: [post(), post({ id: 'ep43' })] })
    h.options.store.commit = async (_ids, message) => {
      h.events.push(`commit ${message}`)
      if (message.startsWith('status: ep42')) throw new Error('push rejected')
    }
    const report = await run(h.options)
    expect(report.commitErrors).toEqual([{ postId: 'ep42', error: 'push rejected' }])
    expect(h.events.at(-1)).toBe('commit status: ep43 (bluesky ok, mastodon ok)')
  })

  it('in a dry run, plans posts and writes or publishes nothing', async () => {
    const h = harness({ dryRun: true, posts: [post({ link })] })
    const report = await run(h.options)
    expect(h.events).toEqual([])
    expect(report.planned.map((p) => p.channel)).toEqual(['bluesky', 'mastodon'])
    expect(report.planned[1]?.post?.text).toBe(`¡Nuevo episodio!\n\n${link}`)
  })

  it('in a dry run, flags channels without an adapter', async () => {
    const h = harness({ dryRun: true, posts: [post({ channels: ['x'] })] })
    const report = await run(h.options)
    expect(report.planned).toEqual([
      { postId: 'ep42', channel: 'x', error: 'No adapter for x yet' },
    ])
  })

  describe('video processing', () => {
    const later = new Date(now.getTime() + 5 * 60_000)

    function processingAdapter(resume: PlatformAdapter['resume']): PlatformAdapter {
      return {
        channel: 'bluesky',
        publish: async () => ({ processing: { jobId: 'j1' } }),
        resume,
      }
    }

    it('records processing with the IDs and when it started', async () => {
      const h = harness()
      h.options.adapters.bluesky = processingAdapter(async () => ({ url: 'never' }))
      const report = await run(h.options)
      expect(h.written.get('ep42')?.bluesky).toEqual({
        state: 'processing',
        at: now.toISOString(),
        since: now.toISOString(),
        processing: { jobId: 'j1' },
      })
      expect(h.events.at(-1)).toBe('commit status: ep42 (bluesky processing, mastodon ok)')
      expect(report.outcomes[0]).toMatchObject({ ok: true, processing: { jobId: 'j1' } })
    })

    it('resumes a processing channel, keeping its IDs in the claim', async () => {
      const entry = {
        state: 'processing' as const,
        at: now.toISOString(),
        since: now.toISOString(),
        processing: { jobId: 'j1' },
      }
      const statuses = new Map<string, StatusFile>([
        ['ep42', { bluesky: entry, mastodon: { state: 'success', at: 'x' } }],
      ])
      const h = harness({ statuses, now: () => later })
      const claims: StatusFile[] = []
      const { store } = h.options
      const write = store.writeStatus.bind(store)
      store.writeStatus = (id, status) => {
        claims.push(structuredClone(status))
        write(id, status)
      }
      let resumedWith: unknown
      h.options.adapters.bluesky = processingAdapter(async (_p, processing) => {
        resumedWith = processing
        return { url: 'https://bsky.example/v' }
      })
      await run(h.options)
      expect(claims[0]?.bluesky).toMatchObject({ state: 'publishing', processing: { jobId: 'j1' } })
      expect(resumedWith).toEqual({ jobId: 'j1' })
      expect(h.written.get('ep42')?.bluesky).toEqual({
        state: 'success',
        at: later.toISOString(),
        url: 'https://bsky.example/v',
      })
    })

    it('keeps the start time while still processing, and fails for good past the timeout', async () => {
      const started = new Date(now.getTime() - PROCESSING_TIMEOUT_MS + 60_000)
      const statuses = new Map<string, StatusFile>([
        [
          'ep42',
          {
            bluesky: {
              state: 'processing',
              at: now.toISOString(),
              since: started.toISOString(),
              processing: { jobId: 'j1' },
            },
            mastodon: { state: 'success', at: 'x' },
          },
        ],
      ])
      const stillProcessing = processingAdapter(async () => ({ processing: { jobId: 'j1' } }))

      const h = harness({ statuses })
      h.options.adapters.bluesky = stillProcessing
      await run(h.options)
      expect(h.written.get('ep42')?.bluesky).toMatchObject({
        state: 'processing',
        since: started.toISOString(),
      })

      const late = harness({ statuses, now: () => later })
      late.options.adapters.bluesky = stillProcessing
      await run(late.options)
      expect(late.written.get('ep42')?.bluesky).toMatchObject({ state: 'failed', attempts: 3 })
      expect(late.written.get('ep42')?.bluesky?.error).toContain(
        'Still processing after 60 minutes',
      )
    })
  })

  it('does nothing when nothing is due', async () => {
    const h = harness({ posts: [post({ draft: true })] })
    await run(h.options)
    expect(h.events).toEqual([])
  })
})

describe('safeError', () => {
  it('scrubs secret env values and truncates', () => {
    expect(safeError(new Error('bad token abcd1234'), { THREADS_TOKEN: 'abcd1234' })).toBe(
      'bad token ***',
    )
    expect(safeError('a'.repeat(600), {})).toHaveLength(501)
  })
})
