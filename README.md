# tecpoyotl

Social post scheduler for a podcast. Posts are markdown files in this repo; a
GitHub Actions cron publishes them when they're due.

| Channel                                   | Runs on                          |
| ----------------------------------------- | -------------------------------- |
| Bluesky, Mastodon, Facebook Page, Threads | Direct APIs (free)               |
| LinkedIn page, X, Instagram               | Buffer's API (free plan; step 2) |

**Status:** step 1 of [`docs/plan.md`](docs/plan.md) is built: the four direct
channels publish text and images from `posts/`. Buffer (LinkedIn page, X,
Instagram), video and a web UI come next. The plan has the full design.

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
| `media`          | no       | Images: `src` (a file under `media/`, or an https URL) and `alt` (required)         |
| `text.<channel>` | no       | Replaces the body for one channel                                                   |
| `draft`          | no       | `true` keeps the post from publishing even with a `publishAt`                       |

The body is published exactly as written. Put images in `media/<post id>/` and
leave them there until the post has gone out everywhere: the platforms fetch
them from `raw.githubusercontent.com`. Keep them under 4 MB, JPEG or PNG
(Facebook and Threads fetch them as they are; Bluesky and Mastodon images are
shrunk automatically). Until step 2, `linkedin`, `x` and `instagram` have no
adapter: a post that lists them fails on those channels.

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

The **Publish** workflow runs every 5 minutes (GitHub often runs it 10–30
minutes late). For each due post it claims the channels (writes `publishing`
to `status/<id>.json`, commits, pushes), publishes, then commits the results:
`success` with the post's URL, or `failed` with the error. A failed channel is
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
   `FACEBOOK_PAGE_TOKEN`, `THREADS_TOKEN`. See `.env.example` for where each
   comes from.
3. Non-secret IDs go in `tecpoyotl.config.json` (Mastodon instance, Facebook
   Page ID, Threads user ID). It's public: never put a token in it.

**Renewing the Threads token:** it lasts about 60 days. After renewing it,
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
```

`pnpm publisher` is the real run (it publishes, commits and pushes); normally
only CI runs it. For local runs copy `.env.example` to `.env` and fill it in.
Credentials are never committed: the repo is public. See
[`AGENTS.md`](AGENTS.md) for the code layout.
