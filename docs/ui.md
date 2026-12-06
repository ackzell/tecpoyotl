# The UI

A Nuxt single-page app (`app/`) with a few server routes (`server/`), deployed
by Nitro as its own Cloudflare Worker, `tecpoyotl-ui`, next to the clock
(`worker/`). Pages are placeholders for now.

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

## Setup

1. **Register the GitHub App** at <https://github.com/settings/apps/new>:
   - Callback URLs: `http://localhost:3000/auth/github` and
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
3. **Local:** generate a client secret (app settings, **Credentials** >
   **Client secrets**) and put it and the client ID in `.env`
   (names in `.env.example`). `pnpm dev`, then log in at
   <http://localhost:3000>.
4. **Deploy:** `pnpm ui:deploy`, then set the secrets (the first two prompt
   for the value):

   ```sh
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_ID -c .output/server/wrangler.json
   pnpm exec wrangler secret put NUXT_OAUTH_GITHUB_CLIENT_SECRET -c .output/server/wrangler.json
   openssl rand -hex 32 | pnpm exec wrangler secret put NUXT_APP_SECRET -c .output/server/wrangler.json
   ```

5. **Second person:** invite them to the repo with write access.
