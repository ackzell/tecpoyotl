/**
 * Publisher entry point: `pnpm publisher` (or `pnpm publisher:dry` for `--dry-run`).
 * Runs from the repo root, in GitHub Actions on a cron or locally.
 */
import { appendFileSync, existsSync } from 'node:fs'

import { adapters } from './adapters/registry'
import { threadsTokenDaysLeft } from './config'
import { findStuck } from '../shared/due'
import { commitAndPush } from './git'
import { run } from './publish'
import { loadConfig, loadPosts, loadStatuses, statusPath, writeStatus } from './repo'
import { mediaUrlResolver } from '../shared/media-url'
import { formatSummary } from './summary'

async function main(): Promise<number> {
  const root = process.cwd()
  const dryRun = process.argv.includes('--dry-run')
  if (existsSync('.env')) process.loadEnvFile('.env')

  const config = loadConfig(root)
  const { posts, invalid } = loadPosts(root)
  const statuses = loadStatuses(root)
  const stuck = findStuck(statuses)

  const report = await run({
    posts,
    statuses,
    adapters,
    dryRun,
    context: { config, env: process.env },
    resolveMediaUrl: mediaUrlResolver(config.repo ?? process.env.GITHUB_REPOSITORY, config.branch),
    store: {
      writeStatus: (id, status) => writeStatus(root, id, status),
      commit: (ids, message) => commitAndPush(root, ids.map(statusPath), message),
    },
  })

  const summary = formatSummary({
    report,
    invalid,
    stuck,
    dryRun,
    threadsDaysLeft: threadsTokenDaysLeft(config, new Date()),
  })
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)

  // Fail the run (so GitHub notifies us) only for this run's failures, which
  // retry at most 3 times; invalid posts are reported by validate.yml.
  const failed = report.outcomes.some((o) => !o.ok) || report.commitErrors.length > 0
  return failed ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
