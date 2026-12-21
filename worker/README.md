# Clock Worker

GitHub's cron fires rarely (see Risks #3 in [`docs/plan.md`](../docs/plan.md)),
so this Cloudflare Worker starts `publish.yml` when a post is due. The cron
stays as the backup.

```mermaid
flowchart LR
    Push["push to posts/ or status/<br/>(wake.yml)"] -- next due moment --> Wake
    Run["end of each publish run<br/>(publish.yml)"] -- next due moment --> Wake
    Wake["POST /api/wake"] --> Clock["Clock (Durable Object)<br/>one alarm"]
    Clock -- "alarm fires: workflow_dispatch" --> Publish["publish.yml"]
```

- `pnpm publisher:wake` works out the next moment from `posts/` and `status/`
  (`nextWake` in `shared/due.ts`): the earliest future `publishAt`, or soon
  for posts already due, retries and videos still processing. It POSTs
  `{ "at": "<ISO time>" | null }` to `wakeUrl` (in `tecpoyotl.config.json`)
  with `Authorization: Bearer <WAKE_SECRET>`. It never fails a job.
- The `Clock` Durable Object (one instance) sets its alarm to that moment,
  or clears it for `null`. When the alarm fires it dispatches `publish.yml`.
  After a dispatch it sets a check 30 minutes later, in case the run never
  reports back. A failed dispatch is tried again every 5 minutes.
- `GET /api/wake` (same auth; `pnpm publisher:wake --state` calls it)
  shows the clock's state: the next alarm, why it's set, the last report
  and the last dispatch (with GitHub's error if it failed).

Code: `src/clock.ts` (alarm logic and dispatch), `src/handler.ts` (routes),
`src/index.ts` (the Durable Object and Worker entry). Tests run with
`pnpm test` against fakes; `pnpm worker:dev` runs it locally.

## Setup

Everything runs on the podcast's Cloudflare account (not a personal one), on
the free plan.

1. **Log in to the right account.** `pnpm exec wrangler login`, in a browser
   signed in to the podcast's Cloudflare account, then
   `pnpm exec wrangler whoami` to confirm. `account_id` in `wrangler.jsonc`
   pins the podcast's account (`(( MtR ))`), so a login that also sees a
   personal account still deploys to the right one.
2. **Deploy.** `pnpm worker:deploy`. The first time, Cloudflare asks for a
   `workers.dev` subdomain. Note the URL it prints
   (`https://tecpoyotl.<subdomain>.workers.dev`).
3. **The shared secret.** Generate it and send it to the Worker, GitHub
   and your local `.env` (for `--state` below) without printing it:

   ```sh
   s=$(openssl rand -hex 32)
   printf %s "$s" | pnpm exec wrangler secret put WAKE_SECRET -c worker/wrangler.jsonc
   printf %s "$s" | gh secret set WAKE_SECRET
   printf 'WAKE_SECRET=%s\n' "$s" >> .env
   unset s
   ```

4. **The dispatch token.** On GitHub, create a fine-grained personal access
   token: resource owner `mytypeofradio`, only the `tecpoyotl-mtr` repository,
   repository permission **Actions: Read and write**, nothing else. Then
   `pnpm exec wrangler secret put DISPATCH_TOKEN -c worker/wrangler.jsonc`
   and paste it. Note when it expires: when it does, dispatches fail (see
   `lastDispatch`) and posts wait for the GitHub cron again. Put the
   date in `dispatchTokenExpires` in `tecpoyotl.config.json`: Validate warns
   7 days before it and fails once it has passed.
5. **Point the publisher at it.** Add
   `"wakeUrl": "https://tecpoyotl.<subdomain>.workers.dev/api/wake"` to
   `tecpoyotl.config.json`, then commit and push.
6. **Check it.** `gh workflow run wake.yml`, then
   `pnpm publisher:wake --state` to see the clock's state. With no post
   queued, `next` is `null`. Schedule a test post a few minutes ahead and
   watch a `workflow_dispatch` run start at its time.
