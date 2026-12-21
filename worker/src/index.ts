/**
 * The clock Worker: wakes `publish.yml` when a post is due, so posts don't
 * wait for GitHub's cron. One Durable Object (`Clock`, a single instance)
 * holds the alarm. See worker/README.md for setup.
 */
import { DurableObject } from 'cloudflare:workers'

import { dispatchWorkflow, fire, wake, type ClockState, type ClockStore } from './clock'
import { handle, type ClockApi } from './handler'

export interface Env {
  CLOCK: DurableObjectNamespace<Clock>
  /** Shared with GitHub Secrets; authorizes `/api/wake`. */
  WAKE_SECRET?: string
  /** Fine-grained PAT, this repo only, Actions: Read and write. */
  DISPATCH_TOKEN?: string
  GITHUB_REPO: string
  WORKFLOW: string
  REF: string
}

const STATE_KEY = 'state'

export class Clock extends DurableObject<Env> implements ClockApi {
  private get store(): ClockStore {
    const storage = this.ctx.storage
    return {
      load: () => storage.get<ClockState>(STATE_KEY),
      save: (state) => storage.put(STATE_KEY, state),
      setAlarm: (time) => storage.setAlarm(time),
      deleteAlarm: () => storage.deleteAlarm(),
    }
  }

  wake(at: number | null): Promise<ClockState> {
    return wake(this.store, at, Date.now())
  }

  state(): Promise<ClockState | undefined> {
    return this.store.load()
  }

  override async alarm(): Promise<void> {
    const { DISPATCH_TOKEN, GITHUB_REPO, WORKFLOW, REF } = this.env
    await fire(
      this.store,
      async () => {
        if (!DISPATCH_TOKEN) throw new Error('DISPATCH_TOKEN is not set')
        await dispatchWorkflow(fetch, {
          repo: GITHUB_REPO,
          workflow: WORKFLOW,
          ref: REF,
          token: DISPATCH_TOKEN,
        })
      },
      Date.now(),
    )
  }
}

export default {
  fetch(request, env) {
    return handle(request, env.WAKE_SECRET, () => env.CLOCK.get(env.CLOCK.idFromName('clock')))
  },
} satisfies ExportedHandler<Env>
