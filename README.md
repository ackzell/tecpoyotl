# tecpoyotl

Personal, single-user social post scheduler. Text-plus-link posts scheduled
across Bluesky, LinkedIn, Facebook, Threads, and X. Backend only — Nuxt 4 /
Nitro server routes, Drizzle ORM + PostgreSQL, Zod validation.

## Tech stack

- **Nuxt 4** with Nitro server routes (`server/api/**`) — no separate backend.
- **Drizzle ORM** + **PostgreSQL** (via `postgres` driver), migrations with
  `drizzle-kit`.
- **Zod** for request/response validation.
- Platform credentials encrypted at rest (AES-256-GCM, key derived from
  `ENCRYPTION_KEY`).

## Prerequisites

- Node 20+ (Node 24 used here) and pnpm.
- Docker (for the local Postgres container). Postgres is not installed on the
  host OS; it runs in a container. In production, point `DATABASE_URL` at a
  hosted instance (Neon/Supabase) instead.

## Setup

```bash
pnpm install
cp .env.example .env       # then fill in the values below
pnpm db:up                 # start the Postgres container (docker compose up -d)
pnpm db:migrate            # apply migrations
pnpm dev                   # http://localhost:3000
```

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. Local: `postgres://scheduler:<password>@localhost:5432/tecpoyotldb`. Production: your Neon/Supabase URL. |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | local dev | Injected into the docker compose container. The user/password embedded in `DATABASE_URL` must match these. Never commit the real password — only `.env.example` is tracked. |
| `ENCRYPTION_KEY` | yes | Any string; AES-256-GCM key is derived from it. Used to encrypt `platform_connections.credentials` at rest. Never change it once credentials are stored. |
| `CRON_SECRET` | yes | Guards `POST /api/cron/publish`. Send it as the `x-cron-secret` header. |
| `LINKEDIN_CLIENT_ID` | for LinkedIn | LinkedIn OAuth app client id. |
| `LINKEDIN_CLIENT_SECRET` | for LinkedIn | LinkedIn OAuth app client secret. |
| `LINKEDIN_REDIRECT_URI` | for LinkedIn | Must match a redirect URL registered in the LinkedIn developer app, e.g. `http://localhost:3000/api/auth/linkedin/callback`. |
| `LINKEDIN_API_VERSION` | no | `LinkedIn-Version` header (YYYYMM). Defaults to `202607`. |
| `BLUESKY_PDS` | no | Bluesky PDS base URL. Defaults to `https://bsky.social`. |

### Running migrations

```bash
pnpm db:generate   # diff schema -> new migration file (server/db/migrations)
pnpm db:migrate    # apply pending migrations to DATABASE_URL
```

The initial migration is already committed under `server/db/migrations/`.

## API

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/connections` | Register a Bluesky connection (`{ platform: "bluesky", handle, appPassword, displayName? }`). Credentials are validated against Bluesky and stored encrypted. |
| GET | `/api/connections` | List connections. Credentials are never returned. |
| DELETE | `/api/connections/:id` | Delete a connection (its targets cascade). |
| GET | `/api/auth/linkedin/start` | Redirect to LinkedIn OAuth consent screen. |
| GET | `/api/auth/linkedin/callback` | OAuth callback; creates the LinkedIn connection (access + refresh tokens stored encrypted). |
| POST | `/api/posts` | Create a post: `{ body, linkUrl?, scheduledAt?, connectionIds[] }`. `scheduledAt` set -> status `scheduled`, else `draft`. Creates `post_targets` rows. |
| GET | `/api/posts` | List posts with per-target statuses and connection info. |
| PATCH | `/api/posts/:id` | Edit `body` / `linkUrl` / `scheduledAt` while the post is a `draft`. |
| POST | `/api/posts/:id/publish-now` | Publish immediately to all pending targets (bypasses scheduling). |
| POST | `/api/cron/publish` | Scheduler entrypoint. Protected by the `x-cron-secret` header. Publishes all `scheduled` posts whose time has come. Meant to be hit every few minutes by an external cron (Vercel Cron / GitHub Actions); it is idempotent. |

### Adapters

`server/utils/platforms/` implements the `PlatformAdapter` interface.

- **bluesky** — implemented (AT Protocol: `createSession` + `createRecord`,
  link posted as a richtext facet).
- **linkedin** — implemented (personal profile `w_member_social`; OAuth 2.0
  code exchange, access-token refresh, `POST /rest/posts`).
- **facebook / threads / x** — stubbed; `publish()` throws
  `Not implemented`.

Adding a new platform is a matter of writing one adapter file and registering
it in `server/utils/platforms/registry.ts`.

## Quick sanity check (Bluesky)

```bash
# 1. Register a Bluesky connection (handle + app password)
curl -X POST http://localhost:3000/api/connections \
  -H 'Content-Type: application/json' \
  -d '{"platform":"bluesky","handle":"you.bsky.social","appPassword":"xxxx-xxxx-xxxx-xxxx"}'

# 2. Create a post targeting it (returns the post id)
curl -X POST http://localhost:3000/api/posts \
  -H 'Content-Type: application/json' \
  -d '{"body":"Hello from tecpoyotl!","linkUrl":"https://example.com","connectionIds":["<connection id from step 1>"]}'

# 3. Publish immediately
curl -X POST http://localhost:3000/api/posts/<post id>/publish-now

# 4. Check the target result
curl http://localhost:3000/api/posts
```

## Production / deployment

- Run `pnpm build` and deploy `.output/` (any Node server).
- Point `DATABASE_URL` at the hosted Postgres, run `pnpm db:migrate`.
- Schedule `POST /api/cron/publish` every few minutes with the
  `x-cron-secret` header.
