# tecpoyotl

> **[tek-poh-YOH-tl](https://nahuatl.wired-humanities.org/content/tecpoyotl)** in Nahuatl means "town crier, one who makes public announcements".

Social post scheduler for my personal accounts. Posts are markdown files in
this repo; a GitHub Actions workflow publishes them when they're due, started
on time by a small Cloudflare Worker ([`worker/`](worker/README.md)), with a
cron as backup.

This is a standalone copy of
[`mytypeofradio/tecpoyotl-mtr`](https://github.com/mytypeofradio/tecpoyotl-mtr),
the podcast's scheduler, made on Dec 21, 2026. The two repos aren't linked: to
bring over a code fix, cherry-pick it (see "Taking changes from the podcast's
copy" below). The docs still describe the podcast's setup in places; the code
is the same.

| Channel                        | Runs on                  |
| ------------------------------ | ------------------------ |
| Bluesky                        | Direct API (free)        |
| LinkedIn (personal profile), X | Buffer's API (free plan) |

The code still supports Mastodon, Facebook Page, Threads and Instagram; they're
just not configured here.

**Status:** steps 1–3 of [`docs/plan.md`](docs/plan.md) are built: all
seven channels publish text, images and video from `posts/`. The web UI
(step 4) has started: login and a first version of the status page ([`docs/ui.md`](docs/ui.md)).

**New here?** Start with [`docs/onboarding.md`](docs/onboarding.md): what to
read, in which order, and how to try things safely.

| Doc                                        | For                                                           |
| ------------------------------------------ | ------------------------------------------------------------- |
| This README                                | Scheduling posts and running the project                      |
| [`docs/onboarding.md`](docs/onboarding.md) | Joining the project: reading order, first steps, the rules    |
| [`AGENTS.md`](AGENTS.md)                   | Code layout, commands, conventions (for people and AI agents) |
| [`docs/ui.md`](docs/ui.md)                 | The web UI: routes, login, running it, deploying it           |
| [`worker/README.md`](worker/README.md)     | The clock Worker: how it works, setup, deploying it           |
| [`docs/plan.md`](docs/plan.md)             | Why it's built this way, what's done, what's next             |

## Scheduling a post

Add `posts/<id>.md` (on github.com or locally). The filename without `.md` is
the post's ID; use letters, digits, `.`, `_` and `-`, e.g.
`2026-12-12-ep42.md`.

```md
---
publishAt: 2026-12-12T09:00:00-06:00
channels: [bluesky, mastodon, facebook, threads]
link: https://example-podcast.fm/42
media:
  - src: media/2026-12-12-ep42/guest.jpg
    alt: Our guest laughing at the mic
text:
  bluesky: Shorter version for Bluesky's 300 characters
---

New episode! We talk about ...
```

| Field            | Required | Meaning                                                                             |
| ---------------- | -------- | ----------------------------------------------------------------------------------- |
| `publishAt`      | no       | ISO time **with a UTC offset**. Without it the post is a draft and never publishes. |
| `channels`       | yes      | Where to post                                                                       |
| `link`           | no       | A preview card where the channel supports one, otherwise added to the text          |
| `media`          | no       | Images or one video: `src`, `alt` (required), `type` (optional). See below.         |
| `text.<channel>` | no       | Replaces the body for one channel                                                   |
| `draft`          | no       | `true` keeps the post from publishing even with a `publishAt`                       |

The body is published exactly as written. Put images in `media/<post id>/` and
leave them there until the post has gone out everywhere: the platforms fetch
them from `raw.githubusercontent.com`. Keep them under 4 MB, JPEG or PNG
(Facebook and Threads fetch them as they are; Bluesky and Mastodon images are
shrunk automatically). Instagram needs an image or a video and leaves the link
out (captions don't make links clickable).

**Video** stays out of Git: give an https URL (the podcast host's, or any
public file), and the platforms fetch it from there. A post with a video
holds only that video. `.mp4`, `.mov`, `.m4v` and `.webm` URLs count as video;
for a URL without one of these extensions, add `type: video`. Use mp4 (H.264,
AAC): Bluesky takes nothing else. Keep it short and small: Threads allows 5
minutes, Mastodon (mastodon.online) 99 MB, Instagram (a Reel) 300 MB. All
limits are in `shared/channels.ts`. Leave the file at its URL until the post
is out everywhere.

```yaml
media:
  - src: https://cdn.example-podcast.fm/clips/42.mp4
    alt: Our guest explaining the rules of the game
```

The **Validate** workflow checks every post on push, so a mistake (missing
offset, text too long for a channel, missing alt text, a missing image) shows
up as a red check with the file and the reason. Run `pnpm validate` locally
for the same check.

| To...                               | Do this                                             |
| ----------------------------------- | --------------------------------------------------- |
| Reschedule or edit a scheduled post | Edit the file before it publishes                   |
| Unschedule                          | Set `draft: true` or remove `publishAt`             |
| Delete a scheduled post             | Delete the file                                     |
| Retry a failed or stuck channel     | Delete that channel's entry from `status/<id>.json` |

## What the bot does

The **Publish** workflow is started by the clock Worker when a post is due
(see [`worker/README.md`](worker/README.md)). Its 5-minute cron is the
backup; GitHub runs it rarely, sometimes hours late. For each due post it claims the channels (writes `publishing`
to `status/<id>.json`, commits, pushes), publishes, then commits the results:
`success` with the post's URL, or `failed` with the error. A video the
platform is still processing after about a minute is left as `processing`
(with the platform's ID); the next runs check on it and publish it once it's
ready, or fail it after an hour. A failed channel is
retried on the next runs, up to 3 attempts. A channel left in `publishing` (a
run that died mid-way) is never retried automatically, so nothing posts
twice; the run summary lists it so you can check the platform and retry by
hand.

The run summary of each workflow run (Actions tab) shows what went out. A
failed publish turns the run red, so GitHub emails you. To see what would go
out without posting, run the workflow by hand with **Dry run** checked.

## Setup

1. Push the repo to a **public** GitHub repo (media URLs and free Actions
   minutes depend on it).
2. Add the GitHub Secrets (Settings → Secrets and variables → Actions):
   `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `MASTODON_TOKEN`,
   `FACEBOOK_PAGE_TOKEN`, `THREADS_TOKEN`, `BUFFER_API_KEY`. See
   `.env.example` for where each comes from.
3. Non-secret IDs go in `tecpoyotl.config.json`: the branch, the Mastodon
   instance URL, the Facebook Page ID, the Threads user ID and token expiry
   date, the Buffer channel IDs for LinkedIn, X and Instagram, and the clock
   Worker's `wakeUrl`. It's public: never put a token in it.
4. Set up the clock Worker on Cloudflare and add the `WAKE_SECRET` secret:
   see [`worker/README.md`](worker/README.md).
5. Set up the web UI (a GitHub App and a second Worker): see
   [`docs/ui.md`](docs/ui.md).

**Renewing the Threads token:** it lasts 60 days and renews with one API
call (see "Secrets and config" in `docs/plan.md`). After renewing it,
update the `THREADS_TOKEN` secret and set `threads.tokenExpires` in
`tecpoyotl.config.json`. Validate (which also runs daily) warns 7 days before
that date and fails once it has passed.

GitHub turns off scheduled workflows after 60 days without commits; if that
happens, re-enable **Publish** in the Actions tab.

## Development

```bash
pnpm install
pnpm check            # format, lint, type check
pnpm test             # unit tests (never call real APIs)
pnpm validate         # check posts, status files and config
pnpm publisher:dry    # what is due right now; calls no API, writes nothing
pnpm dev              # the web UI at http://localhost:3000 (login setup: docs/ui.md)
```

Needs Node and [pnpm](https://pnpm.io/installation). Node is pinned in
`.node-version` (Vite+, fnm or mise pick it up; CI reads it too) and pnpm in
`package.json`. `pnpm publisher:dry` needs no credentials. `pnpm publisher`
is the real run (it posts publicly, commits and pushes): only CI runs it.
For local runs against real accounts, copy `.env.example` to `.env` and fill
it in.
Credentials are never committed: the repo is public. See
[`AGENTS.md`](AGENTS.md) for the code layout.

### Deploying

| Part                        | Goes live                     |
| --------------------------- | ----------------------------- |
| Posts, publisher, workflows | On push to `main`             |
| Web UI (`tecpoyotl-ui`)     | By hand: `pnpm ui:deploy`     |
| Clock (`tecpoyotl`)         | By hand: `pnpm worker:deploy` |

Both Workers run on the podcast's Cloudflare account, so deploying needs
access to it and `pnpm exec wrangler login` once. Wrangler comes with
`pnpm install`. Deploys send your local files, so deploy from an up-to-date
`main`.

## Taking changes from the podcast's copy

Bring over code commits one at a time, never the podcast's posts or status:

```sh
git remote add mtr https://github.com/mytypeofradio/tecpoyotl-mtr.git  # once
git fetch mtr
git log --oneline mtr/main -- publisher shared app server worker  # code commits
git cherry-pick <commit>
```

The lines that differ between the copies: `GITHUB_REPO` (`server/utils/github.ts`,
`worker/wrangler.jsonc`), the Worker names and `account_id` (`worker/wrangler.jsonc`,
`nuxt.config.ts`), and `tecpoyotl.config.json`.
