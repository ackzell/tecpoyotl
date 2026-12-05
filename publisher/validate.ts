/**
 * `pnpm validate`: checks posts, status files, config and the Threads token
 * expiry without calling any API. Runs in validate.yml on push, on pull
 * requests and daily. Exits 1 on any error; warnings only print.
 */
import { appendFileSync } from 'node:fs'

import { checkRepo, formatAnnotations, formatCheckSummary } from './check-repo'

const problems = checkRepo(process.cwd(), new Date())
const inActions = process.env.GITHUB_ACTIONS === 'true'

if (inActions) for (const line of formatAnnotations(problems)) console.log(line)
const summary = formatCheckSummary(problems)
console.log(summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)

process.exit(problems.some((p) => p.level === 'error') ? 1 : 0)
