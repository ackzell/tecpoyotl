# The UI

A Nuxt single-page app (`app/`) with a few server routes (`server/`), deployed
by Nitro as its own Cloudflare Worker, `tecpoyotl-ui`, next to the clock
(`worker/`). Live at <https://tecpoyotl-ui.mytypeofradio.workers.dev>. The
status page has a first version; the calendar, composer and post pages are placeholders.

| Route          | What it's for                                |
| -------------- | -------------------------------------------- |
| `/login`       | GitHub login                                 |
| `/`            | Calendar                                     |
| `/posts/new`   | Composer                                     |
| `/posts/<id>`  | One post                                     |
| `/status`      | Publish status and the clock                 |
| `/auth/github` | Server route: starts the login, and callback |
| `/api/repo`    | Server route: post and status files, as text |
| `/api/clock`   | Server route: the clock Worker's state       |

Anyone with write access to the repo can log in (`canPush` in
`server/utils/github.ts`). It's checked at login; a session lasts 7 days. The
route middleware only moves visitors to `/login`: every server route that
returns or changes data must call `requireUserSession`.

Server routes read the repo as the logged-in user, with their GitHub token
(`requireGitHubToken`). It's sealed in the session cookie, never reaches the
page's code, and is refreshed when its 8 hours run out. The page parses the
files itself with `shared/` (`buildStatusView`), because the Worker's free
plan allows 10 ms of CPU per request.

## Run it locally

1. You need write access to the repo; ask for an invite.
2. Copy `.env.example` to `.env` if you don't have one, and fill in
   `NUXT_OAUTH_GITHUB_CLIENT_ID` and `NUXT_OAUTH_GITHUB_CLIENT_SECRET`. Ask
   the app's owner (`ackzell`) for them, through a password manager or
   similar. Set `NUXT_APP_SECRET` to your own value, the output of
   `openssl rand -base64 32` (at least 32 characters); it never leaves your
   machine. `WAKE_SECRET` is only needed to see the clock on the status page.
3. `pnpm dev`, then log in at <http://localhost:3000>. The port matters: the
   GitHub App only accepts that address.

Without the client ID and secret the login page loads, but logging in fails.
An empty `NUXT_APP_SECRET=` line also breaks it ("`appSecret` is not set"): set
a value or delete the line.

## Deploy

Deploys are by hand; pushing to `main` doesn't deploy the UI.

1. Once: get access to the podcast's Cloudflare account, run
   `pnpm exec wrangler login` and check it with `pnpm exec wrangler whoami`.
   The account is pinned in `nuxt.config.ts`.
2. From an up-to-date `main`: `pnpm ui:deploy`. It builds, then uploads.
   Secrets already in Cloudflare stay as they are.

The Worker's settings (name, account) are under `nitro` in `nuxt.config.ts`.
The build writes them to `.output/server/wrangler.json`, so don't edit that
file.

## First-time setup

Done on Dec 6, 2026. Only needed again to rebuild it from scratch.

1. **Register the GitHub App** at <https://github.com/settings/apps/new>:
   - Homepage URL: the live address above
   - Redirect URIs: `http://localhost:3000/auth/github` and
     `https://tecpoyotl-ui.mytypeofradio.workers.dev/auth/github`
   - Wildcard matching, authorization during installation and device flow:
     off. Expiring user tokens: on
   - Webhook: not active
   - Repository permissions: **Contents: Read and write**, nothing else
     (Metadata: Read-only comes with it)
   - Where can it be installed: **Any account**. A private app may only let
     its owner log in. Outsiders can authorize it, but `canPush` rejects them.
2. **Install it** on the `mytypeofradio` org, only the `tecpoyotl-mtr` repository. (No repo
   choice means the Contents permission is missing.)
3. **Generate a client secret** in the app's settings, **Credentials** >
   **Client secrets**.
4. **Deploy** (above), then set the Worker's secrets. All but the last
   prompt for the value; `NUXT_WAKE_SECRET` is the clock's `WAKE_SECRET`:

   ```sh
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_ID -c .output/server/wrangler.json
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_SECRET -c .output/server/wrangler.json
   pnpm exec wrangler secret put NUXT_WAKE_SECRET -c .output/server/wrangler.json
   openssl rand -hex 32 | pnpm exec wrangler secret put NUXT_APP_SECRET -c .output/server/wrangler.json
   ```

   To replace one later, run its line again (after a `pnpm build`, which
   creates that config file). A new `NUXT_APP_SECRET` logs everyone out.
