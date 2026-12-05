import { beforeAll, describe, expect, it } from 'vite-plus/test'

import { BUFFER_API, bufferAdapter, timing } from './buffer'
import { fakeFetch, json, type Recorded } from './fake-fetch'
import { FinalError, type PublishContext } from './types'

const img = (n: number) => ({ url: `https://raw.example/media/ep42/${n}.jpg`, alt: `Alt ${n}` })

beforeAll(() => {
  timing.sleep = async () => {}
})

function context(fetchFn: typeof fetch): PublishContext {
  return {
    config: { branch: 'main', buffer: { linkedin: 'li1', x: 'x1', instagram: 'ig1' } },
    env: { BUFFER_API_KEY: 'key' },
    fetch: fetchFn,
  }
}

const body = async (call: Recorded) =>
  (await call.body.json()) as { query: string; variables: Record<string, any> }

/** Answers createPost with `created`, then each post query with the next of `polls`. */
function buffer(created: object, polls: object[] = []) {
  return fakeFetch({
    [`POST ${BUFFER_API}`]: async (req) => {
      const { query } = (await req.json()) as { query: string }
      if (query.includes('createPost')) return json({ data: { createPost: created } })
      return json({ data: { post: polls.shift() } })
    },
  })
}

const success = (status: string, externalLink: string | null = null) => ({
  __typename: 'PostActionSuccess',
  post: { id: 'p1', status, externalLink },
})

describe('bufferAdapter', () => {
  it('shares a text post now on X and waits until it is sent', async () => {
    const { fetch, calls } = buffer(success('sending'), [
      { status: 'sending' },
      { status: 'sent', externalLink: 'https://x.com/show/status/1' },
    ])
    const result = await bufferAdapter('x').publish(
      { id: 'ep42', text: 'Nuevo episodio\n\nhttps://pod.fm/42', media: [] },
      context(fetch),
    )
    expect(result.url).toBe('https://x.com/show/status/1')
    expect(calls).toHaveLength(3)
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer key')
    expect((await body(calls[0]!)).variables.input).toEqual({
      channelId: 'x1',
      mode: 'shareNow',
      schedulingType: 'automatic',
      text: 'Nuevo episodio\n\nhttps://pod.fm/42',
      assets: [],
    })
    expect((await body(calls[1]!)).variables).toEqual({ id: 'p1' })
  })

  it('returns at once when createPost says sent', async () => {
    const { fetch, calls } = buffer(success('sent', 'https://x.com/s/2'))
    const result = await bufferAdapter('x').publish(
      { id: 'ep42', text: 'Hi', media: [] },
      context(fetch),
    )
    expect(result.url).toBe('https://x.com/s/2')
    expect(calls).toHaveLength(1)
  })

  it('attaches the card link on LinkedIn', async () => {
    const { fetch, calls } = buffer(success('sent'))
    const result = await bufferAdapter('linkedin').publish(
      { id: 'ep42', text: 'Hola', cardLink: 'https://pod.fm/42', media: [] },
      context(fetch),
    )
    expect(result.url).toBeUndefined()
    const { input } = (await body(calls[0]!)).variables
    expect(input.channelId).toBe('li1')
    expect(input.metadata).toEqual({ linkedin: { linkAttachment: { url: 'https://pod.fm/42' } } })
  })

  it('sends images by URL with alt text, as an Instagram post', async () => {
    const { fetch, calls } = buffer(success('sent'))
    await bufferAdapter('instagram').publish(
      { id: 'ep42', text: 'Hola', media: [img(1), img(2)] },
      context(fetch),
    )
    const { input } = (await body(calls[0]!)).variables
    expect(input.channelId).toBe('ig1')
    expect(input.assets).toEqual([
      { image: { url: img(1).url, metadata: { altText: 'Alt 1' } } },
      { image: { url: img(2).url, metadata: { altText: 'Alt 2' } } },
    ])
    expect(input.metadata).toEqual({ instagram: { type: 'post', shouldShareToFeed: true } })
  })

  it('fails without retries on invalid input', async () => {
    const { fetch } = buffer({ __typename: 'InvalidInputError', message: 'Too long' })
    const error = await bufferAdapter('x')
      .publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch))
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(FinalError)
    expect((error as Error).message).toBe('Buffer InvalidInputError: Too long')
  })

  it('leaves other createPost errors retryable', async () => {
    const { fetch } = buffer({ __typename: 'LimitReachedError', message: 'Queue full' })
    const error = await bufferAdapter('x')
      .publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch))
      .catch((e: unknown) => e)
    expect(error).not.toBeInstanceOf(FinalError)
    expect((error as Error).message).toBe('Buffer LimitReachedError: Queue full')
  })

  it('reports GraphQL errors such as rate limits', async () => {
    const { fetch } = fakeFetch({
      [`POST ${BUFFER_API}`]: () =>
        json(
          {
            errors: [{ message: 'Too many requests', extensions: { code: 'RATE_LIMIT_EXCEEDED' } }],
          },
          429,
        ),
    })
    await expect(
      bufferAdapter('x').publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch)),
    ).rejects.toThrow('Buffer RATE_LIMIT_EXCEEDED: Too many requests')
  })

  it('fails without retries when the network refuses the post', async () => {
    const { fetch } = buffer(success('sending'), [
      { status: 'error', error: { message: 'Duplicate post' } },
    ])
    await expect(
      bufferAdapter('x').publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch)),
    ).rejects.toThrow(new FinalError('Buffer post p1 failed: Duplicate post'))
  })

  it('gives up without retries when the post stays sending', async () => {
    const { fetch } = fakeFetch({
      [`POST ${BUFFER_API}`]: async (req) => {
        const { query } = (await req.json()) as { query: string }
        return json({
          data: query.includes('createPost')
            ? { createPost: success('sending') }
            : { post: { status: 'sending' } },
        })
      },
    })
    const error = await bufferAdapter('x')
      .publish({ id: 'ep42', text: 'Hi', media: [] }, context(fetch))
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(FinalError)
    expect((error as Error).message).toContain('still sending; check Buffer before retrying')
  })

  it('needs the channel ID in config', async () => {
    const { fetch, calls } = buffer(success('sent'))
    await expect(
      bufferAdapter('x').publish(
        { id: 'ep42', text: 'Hi', media: [] },
        { ...context(fetch), config: { branch: 'main' } },
      ),
    ).rejects.toThrow('Set buffer.x in tecpoyotl.config.json')
    expect(calls).toHaveLength(0)
  })
})
