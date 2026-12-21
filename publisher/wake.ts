/**
 * `pnpm publisher:wake`: tells the clock Worker when the publisher should next
 * run, so posts go out near their `publishAt` instead of whenever GitHub's
 * cron fires. Runs after each publish run (`--after-run`) and when `posts/`
 * or `status/` change on main.
 *
 * Needs `wakeUrl` in tecpoyotl.config.json and the `WAKE_SECRET` env var;
 * without them it only prints the moment. Never fails the job: if the Worker
 * can't be reached, the GitHub cron still publishes, only later.
 *
 * `--state` prints the clock's state instead (next alarm, last dispatch).
 */
import { existsSync } from 'node:fs'

import { nextWake, RECHECK_DELAY_MS } from '../shared/due'
import { loadConfig, loadPosts, loadStatuses } from './repo'

function warn(message: string): void {
  console.log(process.env.GITHUB_ACTIONS ? `::warning title=Wake::${message}` : message)
}

async function main(): Promise<void> {
  const root = process.cwd()
  const afterRun = process.argv.includes('--after-run')
  if (existsSync('.env')) process.loadEnvFile('.env')

  const config = loadConfig(root)
  const secret = process.env.WAKE_SECRET
  if (process.argv.includes('--state')) {
    if (!config.wakeUrl || !secret) throw new Error('wakeUrl or WAKE_SECRET is not set')
    const response = await fetch(config.wakeUrl, {
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(15_000),
    })
    console.log(`${response.status} ${JSON.stringify(await response.json(), null, 2)}`)
    return
  }

  const { posts } = loadPosts(root)
  const next = nextWake(posts, loadStatuses(root), new Date(), afterRun ? RECHECK_DELAY_MS : 0)
  const at = next?.toISOString() ?? null
  console.log(`Next wake: ${at ?? 'none (nothing waiting)'}`)

  if (!config.wakeUrl || !secret) {
    console.log('Not sent: wakeUrl (tecpoyotl.config.json) or WAKE_SECRET is not set.')
    return
  }

  try {
    const response = await fetch(config.wakeUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ at }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      warn(`The clock Worker answered ${response.status}; the GitHub cron still publishes.`)
      return
    }
    console.log('Sent to the clock Worker.')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    warn(`Could not reach the clock Worker (${reason}); the GitHub cron still publishes.`)
  }
}

main().catch((error: unknown) => {
  warn(`Wake failed: ${error instanceof Error ? error.message : String(error)}`)
})
