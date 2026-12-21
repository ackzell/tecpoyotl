import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const PUSH_ATTEMPTS = 3

async function git(root: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd: root })
  return stdout.trim()
}

/**
 * Commit only `paths`, then push, rebasing onto the remote first and retrying
 * up to 3 times (people may push post edits meanwhile; the bot only writes
 * `status/`, so rebases don't conflict). Without a remote it only commits.
 */
export async function commitAndPush(root: string, paths: string[], message: string): Promise<void> {
  await git(root, 'add', '--', ...paths)
  const staged = await git(root, 'diff', '--cached', '--name-only', '--', ...paths)
  if (!staged) return
  await git(root, 'commit', '--quiet', '-m', message, '--', ...paths)

  if (!(await git(root, 'remote'))) {
    console.warn('No git remote: committed without pushing')
    return
  }

  let lastError: unknown
  for (let attempt = 1; attempt <= PUSH_ATTEMPTS; attempt++) {
    try {
      await git(root, 'pull', '--rebase', '--autostash', '--quiet')
      await git(root, 'push', '--quiet')
      return
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`git push failed after ${PUSH_ATTEMPTS} attempts: ${String(lastError)}`)
}
