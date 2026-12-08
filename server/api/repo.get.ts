import { createError, defineEventHandler } from 'nuxt/server'

import config from '../../tecpoyotl.config.json'

/** Post and status files as text. The page parses them: the Worker has 10 ms of CPU. */
export default defineEventHandler(async (event) => {
  try {
    const token = await requireGitHubToken(event)
    return await readRepoFiles(token, config.branch)
  } catch (error) {
    if (error instanceof GitHubAuthError) return endSession(event)
    if (error instanceof Error && 'status' in error) throw error
    const message = error instanceof Error ? error.message : 'GitHub read failed'
    console.error(message)
    throw createError({ status: 502, message })
  }
})
