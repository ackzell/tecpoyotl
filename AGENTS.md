# AGENTS.md

Guidance for AI coding agents working in this repo. Read this before making changes.

## Project

`tecpoyotl` — a social post scheduler for a podcast, used by two people.
Posts are markdown files in this (public) repo; a GitHub Actions cron
publishes them. Direct adapters cover Bluesky, Mastodon, Facebook Page and
Threads; Buffer's API covers the LinkedIn page, X and Instagram.

**The design and build order live in [`docs/plan.md`](docs/plan.md).** Read it
first. The project is mid-migration (step 1 of the plan): the old Postgres
backend has been removed, and the publisher is being built.

## Stack

- Publisher: TypeScript under `publisher/`, run with Node (`tsx`) in GitHub Actions
- Nuxt 4 scaffold kept for the UI (step 4 of the plan); UnoCSS for styling then
- Zod for validation (`shared/`, shared by publisher and UI)
- TypeScript strict; pnpm package manager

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
| `pnpm publisher:dry`      | Publisher dry run: prints what is due, calls no API, writes nothing. Reads `.env` if present                 |
| `pnpm publisher`          | Real publisher run: publishes due posts and commits + pushes `status/`. Normally only CI runs this           |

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
  so it's tested with fake adapters. `due.ts` — due-post selection, retries
  (`MAX_ATTEMPTS`), stuck `publishing` entries. `status.ts`, `config.ts`
  (`tecpoyotl.config.json`, strict: non-secret IDs only), `repo.ts` (file I/O,
  media URLs), `git.ts` (commit, `pull --rebase`, push with retries),
  `summary.ts` (run summary markdown).
- `publisher/adapters/` — one adapter per channel implementing
  `PlatformAdapter` (`types.ts`), registered in `registry.ts`. Adapters get
  the final text, an optional card link and media URLs; they read credentials
  from env (`requireEnv`) and throw on failure. Bluesky (`@atproto/api`), Mastodon
  (plain `fetch`), Facebook and Threads (both through `meta.ts`, a small Graph
  API client) are done. `media.ts` downloads images and fits them under a
  byte limit with `sharp`; `opengraph.ts` reads a page's preview for link
  cards. Adapters use `context.fetch` so tests can pass `fakeFetch`
  (`fake-fetch.ts`) and never reach a real API.
- `publisher/rollup.ts` — computes a post's overall state from its per-channel
  states.
- `publisher/tsconfig.json` — Node-only TS project, referenced from the root.
- `shared/` — used by the publisher and the UI. `post.ts`: post file parsing
  (YAML 1.2, so `publishAt` stays a string) and the Zod schema. `channels.ts`:
  the channel list and per-channel limits. `validate.ts`: each channel's
  final text (link handling), length counting and the checks beyond the schema.
- Coming in step 1 (see the plan): `posts/`, `status/`, `media/`,
  `.github/workflows/`.

To add a channel adapter: implement `PlatformAdapter` in a new file under
`publisher/adapters/` and add it to `registry.ts`. The channel itself must
already be in `CHANNELS` (`shared/channels.ts`). If it reads a new secret,
add the env var name to `SECRET_ENV_NAMES` in `publish.ts` (scrubbed from
stored errors) and to `.env.example`.

### Status model

- Channel (in `status/<post>.json`): `pending` (no entry) | `publishing` | `success` | `failed`
- Post (computed, never stored): `scheduled | publishing | done | failed`

## Data & secrets

- **The repo is public.** Never commit tokens, passwords or `.env`. Credentials
  come from environment variables: GitHub Secrets in CI, `.env` locally
  (gitignored; see `.env.example`). Non-secret IDs go in a committed config file.
- Never log credentials or include them in status files, errors or commits.
- `*.bru` files (Bruno API collections) are gitignored because they can hold
  credentials.

## Testing

`pnpm test` (Vitest via Vite+) covers logic that doesn't call APIs: schema,
due-post selection, roll-up. Never call real platform APIs from tests. The
publisher will get a `--dry-run` mode for manual checks against real accounts.

## Gotchas

- `typescript` is pinned to `^5.9.3` — v7 breaks `vue-tsc`; do not upgrade.
- Timestamps in post files must include a UTC offset.
