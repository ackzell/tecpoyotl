import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { checkRepo, formatAnnotations, formatCheckSummary, type Problem } from './check-repo'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tecpoyotl-check-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), content)
}

const now = new Date('2026-12-05T12:00:00Z')
const goodPost = '---\npublishAt: 2026-12-12T09:00:00-06:00\nchannels: [bluesky]\n---\nHola\n'

describe('checkRepo', () => {
  it('passes an empty repo', () => {
    expect(checkRepo(root, now)).toEqual([])
  })

  it('passes valid posts, status files and config', () => {
    write('tecpoyotl.config.json', '{ "threads": { "userId": "1", "tokenExpires": "2027-02-03" } }')
    write('posts/ep42.md', goodPost)
    write('status/ep42.json', '{ "bluesky": { "state": "success", "at": "2026-12-05T10:00:00Z" } }')
    expect(checkRepo(root, now)).toEqual([])
  })

  it('reports each error of an invalid post against its file', () => {
    write('posts/good.md', goodPost)
    write('posts/bad.md', '---\npublishAt: 2026-12-12T09:00:00\nchannels: [myspace]\n---\nHi\n')
    const problems = checkRepo(root, now)
    expect(problems.length).toBeGreaterThanOrEqual(2)
    expect(problems.every((p) => p.level === 'error' && p.file === 'posts/bad.md')).toBe(true)
  })

  it('reports every broken status file, not just the first', () => {
    write('status/a.json', '{ not json')
    write('status/b.json', '{ "bluesky": { "state": "maybe", "at": "x" } }')
    expect(checkRepo(root, now)).toEqual([
      { level: 'error', file: 'status/a.json', message: 'not valid JSON' },
      { level: 'error', file: 'status/b.json', message: expect.stringMatching(/^invalid: /) },
    ])
  })

  it('reports an invalid config and still checks the posts', () => {
    write('tecpoyotl.config.json', '{ "threads": { "userId": "1", "token": "abc" } }')
    write('posts/bad.md', 'no front matter')
    const files = checkRepo(root, now).map((p) => p.file)
    expect(files).toContain('tecpoyotl.config.json')
    expect(files).toContain('posts/bad.md')
  })

  it('warns 7 days before the Threads token expires, and fails once it has', () => {
    write('tecpoyotl.config.json', '{ "threads": { "userId": "1", "tokenExpires": "2026-12-12" } }')
    expect(checkRepo(root, now)).toEqual([
      expect.objectContaining({ level: 'warning', message: expect.stringMatching(/in 6 day/) }),
    ])
    expect(checkRepo(root, new Date('2026-12-03T12:00:00Z'))).toEqual([])
    expect(checkRepo(root, new Date('2026-12-13T12:00:00Z'))).toEqual([
      expect.objectContaining({ level: 'error', message: expect.stringMatching(/has expired/) }),
    ])
  })

  it("does the same for the clock Worker's GitHub token", () => {
    write('tecpoyotl.config.json', '{ "dispatchTokenExpires": "2026-12-12" }')
    const message = expect.stringMatching(/GitHub token .*dispatchTokenExpires/)
    expect(checkRepo(root, now)).toEqual([expect.objectContaining({ level: 'warning', message })])
    expect(checkRepo(root, new Date('2026-12-03T12:00:00Z'))).toEqual([])
    expect(checkRepo(root, new Date('2026-12-13T12:00:00Z'))).toEqual([
      expect.objectContaining({ level: 'error', message }),
    ])
  })
})

describe('formatAnnotations', () => {
  it('writes workflow commands and escapes their special characters', () => {
    const problems: Problem[] = [
      { level: 'error', file: 'posts/a,b.md', message: '100% wrong\nsecond line' },
      { level: 'warning', message: 'no file' },
    ]
    expect(formatAnnotations(problems)).toEqual([
      '::error file=posts/a%2Cb.md::100%25 wrong%0Asecond line',
      '::warning::no file',
    ])
  })
})

describe('formatCheckSummary', () => {
  it('says all is well when there are no problems', () => {
    expect(formatCheckSummary([])).toContain('All posts, status files and config are valid.')
  })

  it('lists errors and warnings under their own headings', () => {
    const summary = formatCheckSummary([
      { level: 'warning', file: 'tecpoyotl.config.json', message: 'expires soon' },
      { level: 'error', file: 'posts/a.md', message: 'too long' },
    ])
    expect(summary).toBe(
      '# Validate\n\n## Errors\n\n- `posts/a.md`: too long\n\n## Warnings\n\n- `tecpoyotl.config.json`: expires soon\n',
    )
  })
})
