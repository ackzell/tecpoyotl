# The UI

A Nuxt single-page app (`app/`) with a few server routes (`server/`), deployed
by Nitro as its own Cloudflare Worker, `tecpoyotl-ui`, next to the clock
(`worker/`). Live at <https://tecpoyotl-ui.mytypeofradio.workers.dev>. Pages
are placeholders for now.

| Route          | What it's for                                |
| -------------- | -------------------------------------------- |
| `/login`       | GitHub login                                 |
| `/`            | Calendar                                     |
| `/posts/new`   | Composer                                     |
| `/posts/<id>`  | One post                                     |
| `/status`      | Publish status and the clock                 |
| `/auth/github` | Server route: starts the login, and callback |

Anyone with write access to the repo can log in (`canPush` in
`server/utils/github.ts`). It's checked at login; a session lasts 7 days. The
route middleware only moves visitors to `/login`: every server route that
returns or changes data must call `requireUserSession`.

## Run it locally

1. You need write access to the repo; ask for an invite.
2. Copy `.env.example` to `.env` if you don't have one, and fill in
   `NUXT_OAUTH_GITHUB_CLIENT_ID` and `NUXT_OAUTH_GITHUB_CLIENT_SECRET`. Ask
   the app's owner (`ackzell`) for them, through a password manager or
   similar. Set `NUXT_APP_SECRET` to your own value, the output of
   `openssl rand -base64 32`; it never leaves your machine.
3. `pnpm dev`, then log in at <http://localhost:3000>. The port matters: the
   GitHub App only accepts that address.

Without the three values the login page loads, but logging in fails. An empty
`NUXT_APP_SECRET=` line fails with "`appSecret` is not set".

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
2. **Install it** on `ackzell`, only the `tecpoyotl` repository. (No repo
   choice means the Contents permission is missing.)
3. **Generate a client secret** in the app's settings, **Credentials** >
   **Client secrets**.
4. **Deploy** (above), then set the Worker's secrets. The first two prompt
   for the value:

   ```sh
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_ID -c .output/server/wrangler.json
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_SECRET -c .output/server/wrangler.json
   openssl rand -hex 32 | pnpm exec wrangler secret put NUXT_APP_SECRET -c .output/server/wrangler.json
   ```

   To replace one later, run its line again (after a `pnpm build`, which
   creates that config file). A new `NUXT_APP_SECRET` logs everyone out.
