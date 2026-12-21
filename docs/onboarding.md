# Onboarding

Welcome. This page gets you from zero to useful: what tecpoyotl is, what to
read, the few rules that matter, and how to try things without posting by
accident.

## What this is, in one paragraph

tecpoyotl schedules social posts for our podcast. A post is a markdown file
in `posts/`. A GitHub Actions workflow (**Publish**), started on time by a
small Cloudflare Worker (the clock, in `worker/`), finds posts that are due and publishes them to up to seven channels: Bluesky,
Mastodon, Facebook Page and Threads directly, and LinkedIn page, X and
Instagram through Buffer. It records the result per channel in `status/`.
There's no database and no server of our own: the repo is the app, and the
clock only holds an alarm. A web UI (step 4) has started; it's a second,
separate Worker.

## Read this first (about 30 minutes)

1. [`README.md`](../README.md): the post format and what the bot does. If you
   only read one thing, read this.
2. [`docs/plan.md`](plan.md): only **Decisions**, **Architecture**, **Build
   order** and **Progress** for now. Look up the other sections when you
   need them, and skip **History**.
3. [`AGENTS.md`](../AGENTS.md): code layout, commands and conventions. Read
   it before you change code. (It's written for AI coding agents too, so if
   you use one it already follows these rules.)

## The rules that matter

- **Everything posts for real.** The channels are the podcast's real
  accounts. A post pushed to `main` with a `publishAt` in the past (or one
  that comes due) and without `draft: true` goes out within
  a minute or two. To try things, use `draft: true`, leave out `publishAt`, or
  run **Publish** by hand with **Dry run** checked.
- **The repo is public.** Scheduled posts and images are visible as soon as
  they're pushed. Never commit a token, password or `.env`.
- **`status/` belongs to the bot.** Don't edit it, except to delete one
  channel's entry so that channel is retried (see the README).
- **Don't run `pnpm publisher` locally.** It's the real run: it posts and
  pushes. Use `pnpm publisher:dry`.
- **You don't need any credentials to start.** Validation, tests and dry runs
  all work without them. Only two things need some: logging in to the UI
  locally, and deploying (both below). Where each secret lives is in the
  plan's [Secrets and config](plan.md#secrets-and-config).
- **Pushing doesn't deploy the Workers.** The UI and the clock go live only
  when someone runs their deploy command.

## Try it without code

1. Look at the files in `posts/` and their matching `status/*.json`. They're
   real posts that went out while we tested each step.
2. In the **Actions** tab, open a **Publish** run and read its summary. That's
   what the bot reports after every run.
3. On github.com, create `posts/<today>-hello.md` with `draft: true`, a
   `publishAt` and a few channels (copy the README example). Commit it, then
   watch the **Validate** check. Break something on purpose, like taking the
   offset off `publishAt` or making the text too long for Bluesky, and see
   the error it reports. Delete the file when you're done.
4. Run **Publish** by hand with **Dry run** checked to see what would go out.

## Set up locally

You need Git, Node and [pnpm](https://pnpm.io/installation). Node's
version is pinned in `.node-version`: [Vite+](https://viteplus.dev), fnm or
mise switch to it automatically, and CI reads the same file. pnpm's
version is pinned in `package.json`.

```bash
git clone https://github.com/mytypeofradio/tecpoyotl-mtr.git
cd tecpoyotl-mtr
pnpm install
pnpm check            # format, lint, type check: the gate for every change
pnpm test             # unit tests; they never call real APIs
pnpm validate         # checks posts/, status/ and the config
pnpm publisher:dry    # what is due right now; no API calls, writes nothing
```

All of these should pass on a fresh clone. If one doesn't, tell us: that's
a bug in the repo or in these docs. Everything else, Wrangler included, comes
with `pnpm install`; there's nothing to install globally.

**The UI:** `pnpm dev` starts it at <http://localhost:3000>. The login page
works right away. To get past it you need write access to the repo and the
GitHub App's client ID and secret in `.env`, plus a `NUXT_APP_SECRET` you
generate yourself: see
[Run it locally](ui.md#run-it-locally).

**Deploying** needs access to the podcast's Cloudflare account. Ask for an
invite if you need it, then see [Deploying](../README.md#deploying). You
don't need it to work on the code.

## Finding your way around the code

| Want to understand...         | Start at                                          |
| ----------------------------- | ------------------------------------------------- |
| The post format and its rules | `shared/post.ts`, `shared/validate.ts`            |
| Per-channel limits            | `shared/channels.ts`                              |
| One publisher run             | `publisher/index.ts`, then `publisher/publish.ts` |
| Which posts are due, retries  | `shared/due.ts`                                   |
| How a platform is called      | `publisher/adapters/<channel>.ts` and its test    |
| The workflows                 | `.github/workflows/` (publish, validate, wake)    |
| The UI and its login          | `docs/ui.md`, then `app/pages/`, `server/`        |
| The clock (when runs start)   | `worker/README.md`, then `worker/src/clock.ts`    |

The adapter tests (`*.test.ts` next to each adapter) are a quick way to see
what each platform's API calls look like, without touching a real account.

## What's next

**Step 4, the Nuxt UI**, is the open work. The login is done and the
status page is started; still to come are the rest of it, a calendar and a
composer with live character and image counts (from
`shared/`). It reads and writes the same files through the GitHub
API. See step 4 under **Build order** in the plan. The GitHub
login and the first version of the status page are live; the other pages are empty ([`ui.md`](ui.md)).

Smaller open items are under **Progress** and **Risks and open questions**
in the plan.
