# AGENTS.md

Guidance for AI coding agents working in this repo. Read this before making changes.

## Project

`tecpoyotl` — a personal, single-user social post scheduler (backend only).
Text-plus-link posts scheduled across Bluesky, LinkedIn, Facebook, Threads, and X.
There is no frontend beyond the Nuxt scaffold; all logic lives in Nitro server routes.

> **Direction change (Dec 2026):** the project is moving to markdown posts in
> Git, published by a GitHub Actions cron, with Buffer covering the LinkedIn
> page, X and Instagram. See [`docs/plan.md`](docs/plan.md). The Postgres
> backend described below is being removed: do not extend it. Port the adapter
> layer as the plan describes.

## Stack

- Nuxt 4 + Nitro — `server/api/**` are the HTTP routes, `server/utils/**` hold shared logic
- Drizzle ORM + PostgreSQL (via the `postgres` driver); `drizzle-kit` for migrations
- Zod for request validation
- TypeScript strict; pnpm package manager

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install deps (needs `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml`) |
| `pnpm dev` | Start dev server on http://localhost:3000 |
| `pnpm build` | Production build |
| `pnpm typecheck` | `vue-tsc --noEmit` — the verification gate. There is NO lint script. |
| `pnpm db:up` / `pnpm db:down` | Start/stop the local Postgres container |
| `pnpm db:generate` | Diff schema -> new migration under `server/db/migrations` |
| `pnpm db:migrate` | Apply pending migrations to `DATABASE_URL` |

Always run `pnpm typecheck` (and `pnpm build` if server code changed) after making changes.

## Architecture

- `server/db/schema.ts` — all tables + pgEnum types: `platform_connections`, `posts`, `post_targets`. To change the schema, edit this file, run `pnpm db:generate`, and commit the generated migration.
- `server/db/client.ts` — Drizzle singleton; throws if `DATABASE_URL` is missing.
- `server/db/migrations/` — committed migrations; apply with `pnpm db:migrate`.
- `server/utils/crypto.ts` — `encrypt(json)` / `decrypt<T>(string)`, AES-256-GCM keyed from `ENCRYPTION_KEY`. Credentials are ALWAYS stored encrypted and NEVER returned by any API route.
- `server/utils/platforms/` — one adapter per platform implementing `PlatformAdapter` (`types.ts`), registered in `registry.ts`. A `PublishResult` may carry `updatedCredentials` (e.g. LinkedIn refresh token); the orchestrator re-encrypts and persists them.
- `server/utils/publish.ts` — `publishPost(postId)` + `publishDuePosts()` orchestration; idempotent; rolls post status up (draft -> publishing -> done/failed).
- `server/api/**` — Nitro route handlers; filename suffixes encode the method (`index.post.ts`, `[id].delete.ts`).

### Status model

- Post: `draft | scheduled | publishing | done | failed`
- Target: `pending | publishing | success | failed`

## Platform adapters

- `bluesky` and `linkedin` are implemented (AT Protocol; LinkedIn `w_member_social` OAuth + `POST /rest/posts`).
- `facebook`, `threads`, `x` are stubs — `publish()` throws `Not implemented`.

To add a platform: implement `PlatformAdapter` in a new file under `server/utils/platforms/`, register it in `registry.ts`, and add a validation branch in the connections create route.

## Data & secrets

- Local Postgres runs in Docker via `compose.yaml`; credentials come from `.env` (`POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`) and compose fails if they are missing. The user/password embedded in `DATABASE_URL` must match them.
- `.env` is gitignored. Copy `.env.example` -> `.env` and fill in real values. NEVER commit `.env`, never log credentials, never return decrypted credentials from routes.
- `ENCRYPTION_KEY` must never change once credentials are stored (they become undecryptable).
- The docker Postgres container only honors `POSTGRES_*` on first init; applying new credentials requires `docker compose down -v`.

## Testing

No test framework is configured. Verification is manual: `pnpm dev` plus the curl flows in the README "Quick sanity check". The publish path is best verified with a real Bluesky connection.

## Gotchas

- `typescript` is pinned to `^5.9.3` — v7 breaks `vue-tsc`; do not upgrade.
- Import paths inside `server/api/**` are relative to the route file and need the right `../` depth (e.g. `../../../utils/...` from `server/api/posts/[id]/x.ts`).
- Timestamps use `withTimezone: true`.
