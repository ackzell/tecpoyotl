import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { parsePost, type Post } from '../shared/post'
import { validatePost } from '../shared/validate'
import { parseConfig, type Config } from './config'
import { statusFileSchema, type StatusFile } from './status'

export interface InvalidPost {
  id: string
  errors: string[]
}

const POST_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Read and validate every `posts/*.md`. */
export function loadPosts(root: string): { posts: Post[]; invalid: InvalidPost[] } {
  const dir = join(root, 'posts')
  const posts: Post[] = []
  const invalid: InvalidPost[] = []
  if (!existsSync(dir)) return { posts, invalid }

  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const id = file.slice(0, -3)
    if (!POST_ID.test(id)) {
      invalid.push({ id, errors: ['filename: use only letters, digits, ".", "_" and "-"'] })
      continue
    }
    const result = parsePost(id, readFileSync(join(dir, file), 'utf8'))
    if (!result.ok) {
      invalid.push({ id, errors: result.errors })
      continue
    }
    const errors = validatePost(result.post, { fileExists: (p) => existsSync(join(root, p)) })
    if (errors.length) invalid.push({ id, errors })
    else posts.push(result.post)
  }
  return { posts, invalid }
}

export interface StatusError {
  /** Repo-relative path, e.g. `status/ep42.json`. */
  file: string
  message: string
}

/** Read every `status/*.json`, collecting the broken ones instead of stopping. */
export function readStatuses(root: string): {
  statuses: Map<string, StatusFile>
  errors: StatusError[]
} {
  const dir = join(root, 'status')
  const statuses = new Map<string, StatusFile>()
  const errors: StatusError[] = []
  if (!existsSync(dir)) return { statuses, errors }

  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const file = `status/${name}`
    let data: unknown
    try {
      data = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    } catch {
      errors.push({ file, message: 'not valid JSON' })
      continue
    }
    const result = statusFileSchema.safeParse(data)
    if (!result.success) {
      const issue = result.error.issues[0]
      const where = issue?.path.length ? `${issue.path.join('.')}: ` : ''
      errors.push({ file, message: `invalid: ${where}${issue?.message}` })
      continue
    }
    statuses.set(name.slice(0, -5), result.data)
  }
  return { statuses, errors }
}

/**
 * Read every `status/*.json`. A broken status file stops the run: guessing
 * its contents could post twice.
 */
export function loadStatuses(root: string): Map<string, StatusFile> {
  const { statuses, errors } = readStatuses(root)
  const first = errors[0]
  if (first) throw new Error(`${first.file} is ${first.message}`)
  return statuses
}

export function statusPath(postId: string): string {
  return join('status', `${postId}.json`)
}

export function writeStatus(root: string, postId: string, status: StatusFile): void {
  mkdirSync(join(root, 'status'), { recursive: true })
  writeFileSync(join(root, statusPath(postId)), `${JSON.stringify(status, null, 2)}\n`)
}

export function loadConfig(root: string): Config {
  const path = join(root, 'tecpoyotl.config.json')
  return parseConfig(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})
}

/**
 * Repo media paths become `raw.githubusercontent.com` URLs (the repo is
 * public); https URLs pass through.
 */
export function mediaUrlResolver(repo: string | undefined, branch: string) {
  return (src: string): string => {
    if (src.startsWith('https://')) return src
    if (!repo) {
      throw new Error('No repo for media URLs: set "repo" in tecpoyotl.config.json')
    }
    const path = src.split('/').map(encodeURIComponent).join('/')
    return `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/${path}`
  }
}
