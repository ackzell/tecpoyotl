# AGENTS.md

Guidance for AI coding agents working in this repo. Read this before making changes.

## Project

`tecpoyotl` (`ackzell/tecpoyotl`) — a social post scheduler for one person's own accounts
(Bluesky direct; personal LinkedIn and X through Buffer). A standalone copy
of `mytypeofradio/tecpoyotl-mtr`, the podcast's scheduler; the repos aren't
linked (README: "Taking changes from the podcast's copy").
Posts are markdown files in this (public) repo; a GitHub Actions workflow
publishes them, started on time by a Cloudflare Worker (`worker/`, the
clock) with a cron as backup. Direct adapters cover Bluesky, Mastodon,
Facebook Page and Threads; Buffer's API covers the LinkedIn page, X and
Instagram.

**The design and build order live in [`docs/plan.md`](docs/plan.md).** Read it
first; its **Progress** section says what's done. Step 1 (repo format,
publisher, the four direct adapters, both workflows), step 2 (the Buffer
adapter), step 3 (video from https URLs) and the clock Worker (Risks #3)
are built; step 4, the UI, has its login and a first version of the status page (`docs/ui.md`).
New people start at [`docs/onboarding.md`](docs/onboarding.md); keep it in
step with the README and the plan when either changes.

## Stack

- Publisher: TypeScript under `publisher/`, run with Node (`tsx`) in GitHub Actions
- UI: Nuxt 4 SPA (`ssr: false`), Nuxt UI (Tailwind CSS v4; icons from
  `@iconify-json/lucide`, channel logos from `@iconify-json/simple-icons`; write
  icon names in full so the build bundles them), `nuxt-auth-utils`; its own Cloudflare Worker
- Zod for validation (`shared/`, shared by publisher and UI)
- TypeScript strict; pnpm package manager (version in `packageManager`)
- Node pinned in `.node-version` (Vite+ uses it locally; both workflows read it)

## Commands

Tooling is [Vite+](https://viteplus.dev) (`vp`): Vitest, Oxlint and Oxfmt, all
configured in `vite.config.ts`. Nuxt runs on the Vite+ core through the `vite`
override in `pnpm-workspace.yaml` and keeps its own CLI (`nuxt dev`/`build`).

| Command                   | Purpose                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm install`            | Install deps (needs `allowBuilds` for `esbuild` and `sharp` in `pnpm-workspace.yaml`)                        |
| `pnpm check`              | **The verification gate.** `vp check` (format, lint, type check) then `vue-tsc -b --noEmit` (Vue/Nuxt types) |
| `pnpm test`               | `vp test` — Vitest, runs once. Tests are `*.test.ts` next to the code.                                       |
| `pnpm fmt`                | `vp fmt` — format everything (no semicolons, single quotes)                                                  |
| `pnpm lint`               | `vp lint` — Oxlint only                                                                                      |
| `pnpm typecheck`          | `vue-tsc -b --noEmit` only                                                                                   |
| `pnpm dev` / `pnpm build` | Nuxt dev server / production build                                                                           |
| `pnpm validate`           | Checks posts, status files, config and the Threads token expiry. Exits 1 on errors. Run by `validate.yml`    |
| `pnpm publisher:dry`      | Publisher dry run: prints what is due, calls no API, writes nothing. Reads `.env` if present                 |
| `pnpm publisher`          | Real publisher run: publishes due posts and commits + pushes `status/`. Normally only CI runs this           |
| `pnpm publisher:wake`     | Sends the next due moment to the clock Worker (`--state` shows its state). Run by both workflows             |
| `pnpm worker:deploy`      | Deploys the clock Worker (`worker/`) with Wrangler. `pnpm worker:dev` runs it locally                        |
| `pnpm ui:deploy`          | Builds the UI and deploys it as the `tecpoyotl-ui` Worker                                                    |

Always run `pnpm check` and `pnpm test` after making changes (`pnpm build` too
if Nuxt code changed). Run `pnpm fmt` before committing.

- Import test APIs from `vite-plus/test`, never from `vitest`.
- `vue-tsc` must keep `-b`: the root `tsconfig.json` only lists project
  references, so without `-b` it checks nothing.
- `vp dev` / `vp build` start plain Vite and do NOT run Nuxt; use `pnpm dev` /
  `pnpm build` (or `vp run dev`).
- After changing overrides in `pnpm-workspace.yaml`, run
  `pnpm install --config.optimistic-repeat-install=false`; a plain install
  reports "Already up to date" and skips them.

## Layout

- `publisher/index.ts` — CLI entry. `publish.ts` — the run: claim (write
  `publishing`, commit, push), call adapters, commit results; I/O is injected
  so it's tested with fake adapters. `config.ts`
  (`tecpoyotl.config.json`, strict: non-secret IDs only), `repo.ts` (file I/O),
  `git.ts` (commit, `pull --rebase`, push with retries),
  `summary.ts` (run summary markdown). `validate.ts` — the `pnpm validate`
  CLI; its checks and output (annotations, summary) are in `check-repo.ts`.
- `publisher/adapters/` — one adapter per channel implementing
  `PlatformAdapter` (`types.ts`), registered in `registry.ts`. Adapters get
  the final text, an optional card link and media URLs; they read credentials
  from env (`requireEnv`) and throw on failure. A video (`media[0].type ===
  'video'`, always the only item) that the platform is still processing comes
  back as `{ processing: { ...platform IDs } }`; the run stores it and calls the
  adapter's `resume` on later runs (`PROCESSING_TIMEOUT_MS` in `publish.ts`). Bluesky (`@atproto/api`), Mastodon
  (plain `fetch`), Facebook and Threads (both through `meta.ts`, a small Graph
  API client) are done. `buffer.ts` covers LinkedIn, X and Instagram through
  Buffer's GraphQL API. An adapter throws `FinalError` when retrying could
  post twice or can't help; the run then records no further attempts. `media.ts` downloads images and fits them under a
  byte limit with `sharp`; `opengraph.ts` reads a page's preview for link
  cards. Adapters use `context.fetch` so tests can pass `fakeFetch`
  (`fake-fetch.ts`) and never reach a real API.
- `shared/rollup.ts` — computes a post's overall state from its per-channel
  states.
- `publisher/tsconfig.json` — Node-only TS project, referenced from the root.
- `shared/` — used by the publisher and the UI. `post.ts`: post file parsing
  (YAML 1.2, so `publishAt` stays a string) and the Zod schema. `channels.ts`:
  the channel list and per-channel limits. `due.ts`: due-post selection,
  retries (`MAX_ATTEMPTS`), stuck `publishing` entries, `nextWake`.
  `status.ts`: the status file schema. `status-view.ts`: what the UI's status
  page shows, built from the files `/api/repo` returns. `media-url.ts`: public
  URLs for repo media. `validate.ts`: each channel's
  final text (link handling), length counting and the checks beyond the schema.
- `posts/` (people write; every `*.md` there is parsed as a post, so no
  README in it), `status/` (only the bot writes), `media/` (images, one folder
  per post). Each holds a `.gitkeep`.
- `worker/` — the clock: a Cloudflare Worker (own entry, not Nuxt) with one
  Durable Object whose alarm dispatches `publish.yml` when a post is due.
  `src/clock.ts` (alarm logic, dispatch; storage and fetch injected so it's
  tested in Node), `src/handler.ts` (`/api/wake`, bearer `WAKE_SECRET`),
  `src/index.ts` (Durable Object, entry). `publisher/wake.ts` sends it
  `nextWake` (`due.ts`). Setup and secrets: `worker/README.md`. Its own
  `tsconfig.json` (workers types), referenced from the root.
- `app/` — UI pages, built from Nuxt UI components (`U*`, wrapped in `<UApp>`
  in `app.vue`); `assets/css/main.css` imports Tailwind and Nuxt UI.
  `server/` — its server routes: `routes/auth/github.get.ts` (login),
  `utils/github.ts` (`canPush`, who may log in). Route middleware only
  redirects; every server route with data must call `requireUserSession`.
  Import h3-style helpers from `nuxt/server`. Setup: `docs/ui.md`.
- `.github/workflows/publish.yml` — dispatched by the clock, cron every 5
  minutes as backup, plus a manual run with a `dry_run` input; `contents:
  write`, one run at a time. Its last step runs `publisher:wake --after-run`.
  `wake.yml` — `publisher:wake` on pushes to `posts/` or `status/` on main.
  `validate.yml` — `pnpm validate` on push, pull requests and daily. Secrets
  reach the publisher as env vars; add any new one to `publish.yml` too.

To add a channel adapter: implement `PlatformAdapter` in a new file under
`publisher/adapters/` and add it to `registry.ts`. The channel itself must
already be in `CHANNELS` (`shared/channels.ts`). If it reads a new secret,
add the env var name to `SECRET_ENV_NAMES` in `publish.ts` (scrubbed from
stored errors), to `.env.example` and to the `env` of `publish.yml`.

### Status model

- Channel (in `status/<post>.json`): `pending` (no entry) | `publishing` | `processing` (video; keeps the platform's IDs) | `success` | `failed`
- Post (computed, never stored): `scheduled | publishing | done | failed`

## Data & secrets

- **The repo is public.** Never commit tokens, passwords or `.env`. Credentials
  come from environment variables: GitHub Secrets in CI, `.env` locally
  (gitignored; see `.env.example`). Non-secret IDs go in a committed config file.
- Never log credentials or include them in status files, errors or commits.
- `*.bru` files (Bruno API collections) are gitignored because they can hold
  credentials.
- **Never read or print values from `.env`.** Check variables by name and
  length only, e.g.
  `awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/ { n=$1; sub(/^[^=]*=/, ""); print n ": " length($0) }' .env`
- One-off scripts that use credentials go outside the repo (a scratch dir),
  run with `pnpm exec tsx --env-file=.env <script>.mts`, print whitelisted
  fields only and mask every env value in their output.
- `.env` holds only the vars in `.env.example` (the publisher's and the UI's
  `NUXT_*`; the deployed UI has its own copies in Cloudflare). The clock
  Worker's secrets (`WAKE_SECRET`, `DISPATCH_TOKEN`) live in Cloudflare
  (`wrangler secret put`); `WAKE_SECRET` also in GitHub Secrets and `.env`,
  and on the UI Worker as `NUXT_WAKE_SECRET`.
  Renewing the Threads token needs only the current token (see "Secrets and config" in
  `docs/plan.md`).

## Testing

`pnpm test` (Vitest via Vite+) covers logic that doesn't call APIs: schema,
due-post selection, roll-up, repo checks, and adapters against `fakeFetch`.
Never call real platform APIs from tests. For manual checks against real
accounts use `pnpm publisher:dry`; anything that posts publicly needs the
user's go-ahead first.

## Gotchas

- `typescript` is pinned to `^5.9.3` — v7 breaks `vue-tsc`; do not upgrade.
- Timestamps in post files must include a UTC offset.
