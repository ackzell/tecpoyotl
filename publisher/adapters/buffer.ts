import type { Channel } from '../../shared/channels'
import {
  errorMessage,
  FinalError,
  requireEnv,
  type PlatformAdapter,
  type PostToPublish,
} from './types'

export const BUFFER_API = 'https://api.buffer.com'

/** How long to wait for Buffer to send a post (Instagram can take a minute). */
const STATUS_POLL_MS = 5_000
const STATUS_MAX_POLLS = 24

/** Test hook: replace the wait between status polls. */
export const timing = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

type BufferChannel = Extract<Channel, 'linkedin' | 'x' | 'instagram'>

interface GraphQLResponse<T> {
  data?: T | null
  errors?: { message: string; extensions?: { code?: string } }[]
}

type Gql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

function client(token: string, fetchFn: typeof fetch): Gql {
  return async <T>(query: string, variables: Record<string, unknown>) => {
    const res = await fetchFn(BUFFER_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
    })
    // Buffer answers errors with 200 and an `errors` array, but 401 and 429 too.
    let body: GraphQLResponse<T>
    try {
      body = (await res.json()) as GraphQLResponse<T>
    } catch {
      throw new Error(`Buffer HTTP ${res.status}`)
    }
    if (body.errors?.length) {
      const [first] = body.errors
      const code = first?.extensions?.code
      throw new Error(`Buffer ${code ?? `HTTP ${res.status}`}: ${first?.message}`)
    }
    if (!res.ok || !body.data) throw new Error(`Buffer HTTP ${res.status}`)
    return body.data
  }
}

const CREATE_POST = `mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    __typename
    ... on PostActionSuccess { post { id status externalLink } }
    ... on MutationError { message }
  }
}`

const GET_POST = `query GetPost($id: PostId!) {
  post(input: { id: $id }) { status externalLink error { message } }
}`

interface BufferPost {
  status: 'draft' | 'error' | 'needs_approval' | 'scheduled' | 'sending' | 'sent'
  externalLink?: string | null
  error?: { message: string } | null
}

/** The `createPost` input for one channel. */
export function createPostInput(channel: BufferChannel, channelId: string, post: PostToPublish) {
  const input: Record<string, unknown> = {
    channelId,
    mode: 'shareNow',
    schedulingType: 'automatic',
    text: post.text,
    // Buffer fetches each image from its URL, so it must stay reachable until sent.
    assets: post.media.map((m) => ({ image: { url: m.url, metadata: { altText: m.alt } } })),
  }
  if (channel === 'instagram') {
    // Several images in a `post` make a carousel; there is no `carousel` type.
    input.metadata = { instagram: { type: 'post', shouldShareToFeed: true } }
  } else if (channel === 'linkedin' && post.cardLink) {
    // Buffer reads the page's title, description and image for the card.
    input.metadata = { linkedin: { linkAttachment: { url: post.cardLink } } }
  }
  return input
}

/**
 * LinkedIn page, X and Instagram through Buffer's GraphQL API. Creates the
 * post with `mode: shareNow`, then reads it back until Buffer reports it
 * `sent` (with the network's URL) or `error`.
 *
 * Every request counts toward Buffer's quota (3,000 per 30 days on the free
 * plan), so this runs only for due posts. Once `createPost` succeeds the post
 * may go out, so later failures are final: retrying could post twice.
 */
export function bufferAdapter(channel: BufferChannel): PlatformAdapter {
  return {
    channel,

    async publish(post, { config, env, fetch: fetchFn = fetch }) {
      const channelId = config.buffer?.[channel]
      if (!channelId) throw new Error(`Set buffer.${channel} in tecpoyotl.config.json`)
      const gql = client(requireEnv(env, 'BUFFER_API_KEY'), fetchFn)

      const { createPost } = await gql<{
        createPost: { __typename: string; message?: string; post?: BufferPost & { id: string } }
      }>(CREATE_POST, { input: createPostInput(channel, channelId, post) })
      if (!createPost.post) {
        const message = `Buffer ${createPost.__typename}: ${createPost.message ?? 'no post returned'}`
        // Invalid input fails the same way next time; limits and outages may not.
        if (createPost.__typename === 'InvalidInputError') throw new FinalError(message)
        throw new Error(message)
      }

      const { id } = createPost.post
      let current: BufferPost = createPost.post
      for (let i = 0; ; i++) {
        if (current.status === 'sent') return { url: current.externalLink ?? undefined }
        if (current.status === 'error') {
          throw new FinalError(
            `Buffer post ${id} failed: ${current.error?.message ?? 'no reason given'}`,
          )
        }
        if (i >= STATUS_MAX_POLLS) {
          throw new FinalError(
            `Buffer post ${id} is still ${current.status}; check Buffer before retrying`,
          )
        }
        await timing.sleep(STATUS_POLL_MS)
        try {
          current = (await gql<{ post: BufferPost }>(GET_POST, { id })).post
        } catch (error) {
          throw new FinalError(
            `Buffer post ${id} was created but its status could not be read (${errorMessage(error)}); check Buffer before retrying`,
          )
        }
      }
    },
  }
}

export const linkedinAdapter = bufferAdapter('linkedin')
export const xAdapter = bufferAdapter('x')
export const instagramAdapter = bufferAdapter('instagram')
