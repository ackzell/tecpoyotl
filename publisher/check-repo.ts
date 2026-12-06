import { daysUntil, type Config } from './config'
import { loadConfig, loadPosts, readStatuses } from './repo'

export interface Problem {
  level: 'error' | 'warning'
  /** Repo-relative path the problem is in, if any. */
  file?: string
  message: string
}

/** Warn when a token has this many days left, or fewer. */
export const TOKEN_WARN_DAYS = 7

/**
 * Everything `pnpm validate` checks: the config, every post, every status
 * file and the tokens' expiry dates. Errors fail the check; warnings don't.
 */
export function checkRepo(root: string, now: Date): Problem[] {
  const problems: Problem[] = []

  let config: Config | undefined
  try {
    config = loadConfig(root)
  } catch (error) {
    problems.push({
      level: 'error',
      file: 'tecpoyotl.config.json',
      message: error instanceof Error ? error.message : String(error),
    })
  }

  for (const post of loadPosts(root).invalid) {
    for (const message of post.errors) {
      problems.push({ level: 'error', file: `posts/${post.id}.md`, message })
    }
  }

  for (const { file, message } of readStatuses(root).errors) {
    problems.push({ level: 'error', file, message })
  }

  const tokens = [
    {
      name: 'Threads token',
      expires: config?.threads?.tokenExpires,
      renew: 'Renew it and update `threads.tokenExpires`.',
    },
    {
      name: "clock Worker's GitHub token",
      expires: config?.dispatchTokenExpires,
      renew: 'Renew it (see worker/README.md) and update `dispatchTokenExpires`.',
    },
  ]
  for (const { name, expires, renew } of tokens) {
    const days = daysUntil(expires, now)
    if (days === undefined || days > TOKEN_WARN_DAYS) continue
    const state = days < 0 ? 'has expired' : `expires in ${days} day(s)`
    problems.push({
      level: days < 0 ? 'error' : 'warning',
      file: 'tecpoyotl.config.json',
      message: `The ${name} ${state}. ${renew}`,
    })
  }

  return problems
}

/** GitHub Actions workflow commands, so problems show up as annotations. */
export function formatAnnotations(problems: Problem[]): string[] {
  return problems.map((p) => {
    const props = p.file ? ` file=${escapeProperty(p.file)}` : ''
    return `::${p.level}${props}::${escapeData(p.message)}`
  })
}

/** Markdown for the GitHub Actions run summary. */
export function formatCheckSummary(problems: Problem[]): string {
  const errors = problems.filter((p) => p.level === 'error')
  const warnings = problems.filter((p) => p.level === 'warning')
  const lines = ['# Validate', '']
  if (problems.length === 0) lines.push('All posts, status files and config are valid.')
  for (const [title, list] of [
    ['Errors', errors],
    ['Warnings', warnings],
  ] as const) {
    if (list.length === 0) continue
    lines.push(`## ${title}`, '')
    for (const p of list) lines.push(`- ${p.file ? `\`${p.file}\`: ` : ''}${p.message}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function escapeData(text: string): string {
  return text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
}

function escapeProperty(text: string): string {
  return escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C')
}
