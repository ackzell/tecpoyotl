# Tecpoyotl: plan

Started Dec 5, 2026. Steps 1–3 are built, and so is the clock Worker that
starts publish runs on time (Risks #3; live since Dec 6). Step 4
(the UI) has started: login and a first version of the status page.

Posts live as markdown files in Git and a GitHub Actions workflow publishes
them, started by the clock Worker with a cron as backup. There is no database
and no server of our own.

**Reading guide.** For the big picture read [Decisions](#decisions),
[Architecture](#architecture), [Build order](#build-order) and
[Progress](#progress). The sections in between ([Post format](#post-format),
[Buffer findings](#buffer-findings-dec-5), [Video](#video-step-3),
[Status files](#status-files-and-publishing)) are reference: look things up
there when you work on that part. [History](#history-the-old-backend) at the
end records how this repo moved off an older Postgres backend; none of that
code exists any more.

## Decisions

| Topic                         | Decision                                                                                     | Why                                                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Where posts live              | One markdown file per post, in this repo                                                     | A few posts a week needs no database. Usable from github.com with no UI. Nothing to host or secure. Edit history for free.        |
| Where status lives            | Separate JSON files under `status/`, written only by the bot                                 | Bot commits never touch files people edit, so pushes don't conflict                                                               |
| What runs the publisher       | A TypeScript script on GitHub Actions, started by the clock Worker; cron as backup           | No server to host. Keys live in GitHub Secrets.                                                                                   |
| Personal LinkedIn profile     | Dropped                                                                                      | The LinkedIn page goes through Buffer. Renewing LinkedIn OAuth tokens is awkward without a server.                                |
| Postgres, Drizzle, API routes | Removed                                                                                      | Replaced by files in Git                                                                                                          |
| UI                            | Nuxt SPA on its own Cloudflare Worker, built last (step 4). Login through a GitHub App       | It edits the same files through the GitHub API                                                                                    |
| Repo visibility               | Public                                                                                       | Actions minutes are free, so the cron can run every 5 minutes. Scheduled posts are visible before they go out; we accept that.    |
| Links                         | A preview card where the platform supports attaching one; otherwise the URL goes in the text | Cards look better than a bare URL                                                                                                 |
| Media                         | Images in steps 1–2; video is its own step (3), before the UI                                | Instagram needs images from the start. Video matters, but every platform handles it differently and it needs storage outside Git. |
| Threads token                 | Renew it by hand for now; revisit later                                                      | Renewing it automatically needs a PAT that can write secrets                                                                      |

## Channels

| Channel       | Runs on                           | Code                                        |
| ------------- | --------------------------------- | ------------------------------------------- |
| Bluesky       | Own adapter (`@atproto/api`)      | `publisher/adapters/bluesky.ts`             |
| Mastodon      | Own adapter (REST)                | `publisher/adapters/mastodon.ts`            |
| Facebook Page | Own adapter (Graph API)           | `publisher/adapters/facebook.ts`, `meta.ts` |
| Threads       | Own adapter (Threads API)         | `publisher/adapters/threads.ts`, `meta.ts`  |
| LinkedIn page | Buffer                            | `publisher/adapters/buffer.ts`              |
| X             | Buffer                            | `publisher/adapters/buffer.ts`              |
| Instagram     | Buffer; needs an image or a video | `publisher/adapters/buffer.ts`              |

## Architecture

```mermaid
flowchart TD
    UI["Nuxt dashboard (step 4)<br/>calendar, composer, status"] -- commits via GitHub API --> Posts
    GH["Edit on github.com<br/>(steps 1–3)"] --> Posts
    Clock["Clock Worker<br/>(cron as backup)"] -- starts when a post is due --> Cron
    Posts["posts/*.md<br/>written by people"] -- read --> Cron["GitHub Actions<br/>publisher script"]
    Cron -- commits --> Status["status/*.json<br/>written by the bot"]
    Status -- read --> Cron
    Status -- read --> UI
    Cron --> Direct["Direct adapters<br/>Bluesky, Mastodon,<br/>Facebook Page, Threads"]
    Cron --> Buffer["Buffer adapter<br/>LinkedIn page, X, Instagram"]
```

### Repo layout

```
posts/                     one markdown file per post (people write)
status/                    one JSON file per post (the bot writes)
media/                     images, one folder per post (video lives outside Git)
shared/                    post schema (Zod) + per-channel limits; used by publisher and UI
publisher/
  index.ts                 entry point: find due posts, publish, write status
  publish.ts               orchestration, ported from server/utils/publish.ts
  adapters/                one file per adapter + registry.ts + types.ts
.github/workflows/
  publish.yml              runs the publisher (started by the clock; cron as backup)
  wake.yml                 on push: tells the clock when the next post is due
  validate.yml             on push: validates every post file
app/, server/              Nuxt UI (step 4) and its server routes; see ui.md
worker/                    the clock Worker; see worker/README.md
```

The UI imports the same `shared/` code as the publisher (`#shared/...`), so
the composer uses the same schema and character limits. The publisher runs
with `tsx`.

## Post format

`posts/2026-12-12-ep42.md`. The filename without `.md` is the post's ID.

```md
---
publishAt: 2026-12-12T09:00:00-06:00
channels: [bluesky, mastodon, facebook, threads, linkedin, x, instagram]
link: https://example-podcast.fm/42
media:
  - src: media/2026-12-12-ep42/guest.jpg
    alt: Our guest laughing at the mic
  - src: https://cdn.example-podcast.fm/covers/42.jpg
    alt: Episode 42 cover art
text:
  x: Shorter version for X's 280 characters
---

New episode! We talk about ...
```

| Field            | Required      | Meaning                                                                                                                                                                      |
| ---------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publishAt`      | no            | ISO time **with offset**. If it's missing, or `draft: true` is set, the post is a draft and never publishes.                                                                 |
| `channels`       | yes           | Which channels to post to                                                                                                                                                    |
| `link`           | no            | Shown as a preview card or added to the text, depending on the channel (see [Links](#links))                                                                                 |
| `media`          | for Instagram | Images, or one video. Each item has `src` (a file under `media/`, or an https URL), `alt` (required) and an optional `type`. See [Media](#media) and [Video](#video-step-3). |
| `text.<channel>` | no            | Replaces the body for one channel, e.g. when the body is too long for X                                                                                                      |
| `draft`          | no            | `true` keeps the post from publishing even if it has a `publishAt`                                                                                                           |

The body is published exactly as written.

### Links

| Channel           | How `link` is used                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bluesky           | External embed card. The adapter fetches the page's Open Graph title, description and image, then uploads the image as a blob. The URL is not added to the text. |
| Facebook Page     | Sent as the post's `link` field; Facebook builds the card. The URL is not added to the text.                                                                     |
| Mastodon, Threads | Added to the text on its own line. These platforms build their own preview from the first URL in the text.                                                       |
| LinkedIn page     | Sent as Buffer's `linkAttachment`; Buffer builds the card. The URL is not added to the text.                                                                     |
| X                 | Added to the text. Buffer has no link card for X; X builds its own from the URL.                                                                                 |
| Instagram         | Left out. Instagram captions don't make links clickable.                                                                                                         |

The character count includes the link only on channels that add it to the
text. If the card fetch fails on Bluesky, the adapter adds the URL to the text
instead, so the post still goes out.

**If a post has media, there's no card:** the link goes into the text on every
channel except Instagram. A Bluesky post holds either images or a link card,
not both, and Facebook and Mastodon behave the same way in practice.

### Media

Images, or one video (step 3; see [Video](#video-step-3)).

**Every media item ends up as a public URL.** Files committed under `media/`
already have one at `raw.githubusercontent.com/<owner>/<repo>/main/<path>`,
because the repo is public. The publisher turns repo paths into these URLs.

| Channel                                                      | How the image gets there                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Threads, Facebook Page, Buffer (LinkedIn page, X, Instagram) | The platform fetches it from the public URL                                                         |
| Bluesky, Mastodon                                            | The publisher downloads it and uploads it (Bluesky blob, Mastodon media endpoint) with its alt text |

Notes:

- A file must stay at its URL until the post has gone out on every channel.
  Delete or move images only after that.
- Images are public as soon as they're pushed, before the post goes out. This
  is the same tradeoff as scheduled posts being visible.
- Bluesky caps an image at about 1 MB. The publisher shrinks larger images with
  `sharp` before uploading instead of failing the post.
- Meta (Facebook, Threads) accepts `raw.githubusercontent.com` URLs
  (checked Dec 5).
- Meta fetches images itself, so they can't be shrunk on the way: keep them
  under 4 MB for Facebook, and use JPEG or PNG under 8 MB for Threads.

What people do by editing files (this closes gaps in the current API):

| To...                               | Do this                                                 |
| ----------------------------------- | ------------------------------------------------------- |
| Reschedule or edit a scheduled post | Edit the file before it publishes                       |
| Unschedule                          | Set `draft: true` or remove `publishAt`                 |
| Delete                              | Delete the file                                         |
| Retry a failed channel              | Delete that channel's entry from the post's status file |

### Validation

`validate.yml` runs on every push and fails if a post file is broken, so you
see mistakes when you save, not at publish time. The publisher runs the same
checks and skips invalid posts, recording the reason. It checks:

- The frontmatter matches the schema in `shared/`, and `publishAt` has an offset.
- Each channel's final text (override or body, plus the link where it's added
  to the text) fits that channel's
  limit: Bluesky 300 graphemes, X 280 (each link counts as 23), Mastodon 500
  (instance default), Threads 500, Instagram 2,200, LinkedIn 3,000, Facebook
  effectively unlimited.
- Instagram posts have at least one media item.
- Every media item has `alt` text, and repo paths point to files that exist.
- The number of images fits each channel: 4 on Bluesky, Mastodon and X.
  Instagram, Threads and Facebook allow more; confirm their limits when
  building. Limits live in `shared/`.

## Buffer findings (Dec 5)

From Buffer's docs, schema introspection and calls with our API key.
Drafts (`saveToDraft: true`, deleted right after) tested the input shapes
without posting.

| Question                  | Answer                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API                       | GraphQL at `https://api.buffer.com`, `Authorization: Bearer <key>`. Free plan: 1 key. Our org has three channels: Instagram (business), LinkedIn (page) and X; their IDs are in `tecpoyotl.config.json`.                                                                                                                                                                                                                         |
| Publish immediately?      | Yes: `createPost` with `mode: shareNow` (`ShareMode` is `addToQueue`, `customScheduled`, `shareNext`, `shareNow`). There is also `publishPostNow(id)` for an existing post. A real post (Dec 5) went out at once on all three channels.                                                                                                                                                                                          |
| Queue limits              | No weekly limit on our channels (`weeklyPostingLimit` is null). `dailyPostingLimits`: 50 a day on Instagram and LinkedIn, 100 on X. The "10 scheduled posts" figure isn't in the docs.                                                                                                                                                                                                                                           |
| What `createPost` returns | A union: `PostActionSuccess { post }`, or an error type with `message` (`InvalidInputError`, `LimitReachedError`, `NotFoundError`, `UnauthorizedError`, `UnexpectedError`). Read the post back with `post(input: { id })`: `status` is `draft`, `needs_approval`, `scheduled`, `sending`, `sent` or `error`; `error { message }` says why; `externalLink` is the post's URL on the network (filled on our past Instagram posts). |
| Link cards                | LinkedIn: `metadata.linkedin.linkAttachment { url }`. Buffer fills in the title, description and thumbnail itself. Not allowed together with images. X has no link attachment field, so the URL stays in the text (X builds its own card from it).                                                                                                                                                                               |
| Images                    | `assets: [{ image: { url, metadata: { altText } } }]`. A plain URL works: Buffer fetched our `raw.githubusercontent.com` image (it read its size) and keeps our URL as the source, so the file must stay until the post is sent. Formats: jpg, png, webp, heic, avif up to 10 MB; gif up to 15 MB. Several images on Instagram make a carousel (`type: post`; there is no `carousel` type).                                      |
| Image counts per post     | Not documented. Drafts skip validation, so they can't tell. Our caps stay at X 4, LinkedIn 9, Instagram 10.                                                                                                                                                                                                                                                                                                                      |
| Text limits               | Buffer checks them on create. Instagram is 2,196 with each line break counted as 2; X 280; LinkedIn 3,000. `shared/` now counts Instagram that way.                                                                                                                                                                                                                                                                              |
| Video (for step 3)        | Yes: `assets: [{ video: { url } }]` or an uploaded asset ID; uploads go to `https://uploads.buffer.com` (tus, or from a URL, up to 1 GB). Instagram takes `type: reel`. Our past Instagram posts through Buffer were Reels.                                                                                                                                                                                                      |
| Errors and rate limits    | Typed errors come back as HTTP 200 inside `data`. Others come as a top-level `errors` array with `extensions.code` (`UNAUTHORIZED`, `RATE_LIMIT_EXCEEDED`, ...), sometimes with HTTP 401 or 429 and `Retry-After`. Limits per account: 150 requests per 15 minutes, 600 a day, 1,000 per channel per 30 days (3,000 for our three). A 429 doesn't count. Schema introspection didn't count in our tests.                         |
| Dec 5 analysis            | Right: one key on the free plan, 3,000 requests a month. One post costs 1 `createPost` plus a few status reads per channel (every 5 s until `sent`), so a few posts a week is far under the quota.                                                                                                                                                                                                                               |

## Video (step 3)

**Storage: any https URL** (decided Dec 5). A media item with a video URL works
like an image item; the platforms fetch it, or the publisher downloads and
uploads it (Bluesky, Mastodon). A video on someone's laptop has to be uploaded
somewhere public first: neither GitHub's runners nor the platforms can reach
`localhost`. An R2 upload script (or the UI's upload in step 4) can come later
without changing the format.

Rules:

- A media item is a video if its URL ends in `.mp4`, `.mov`, `.m4v` or `.webm`,
  or if it sets `type: video`.
- Videos must be https URLs, never files under `media/`.
- A post with a video holds only that video. This is the one case every
  channel handles the same way (Mastodon and Bluesky take one video and nothing
  else; Threads could mix it into a carousel, but we don't).
- Alt text is still required. Bluesky, Mastodon and Threads take it; Facebook
  and Buffer have no field for it.
- Like images, a video post never gets a link card.

| Channel  | How                                                                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bluesky  | Download (300 MB max, mp4 only), service token from our PDS (`aud: did:web:<pds host>`, `lxm: com.atproto.repo.uploadBlob`), upload to `video.bsky.app`, poll the job, post an `app.bsky.embed.video` |
| Mastodon | Download (99 MB on mastodon.online), upload to `/api/v2/media` (202), poll `/api/v1/media/:id` until 200, post                                                                                        |
| Facebook | `POST /{page}/videos` with `file_url` and `description`; poll `GET /{video}?fields=status,permalink_url` until `video_status: ready` and the publishing phase is complete                             |
| Threads  | `VIDEO` container with `video_url` and `alt_text`; poll its status until `FINISHED`, then `threads_publish`. `PUBLISHED` on resume fails without retry                                                |
| Buffer   | `assets: [{ video: { url } }]`; Instagram gets `type: reel`. The post is read until `sent` as before                                                                                                  |

Each adapter waits about a minute. A video still processing then becomes
`processing` with the platform's ID (Bluesky job, Mastodon media, Facebook
video, Threads container, Buffer post), and each later run checks it once.
Past an hour (`PROCESSING_TIMEOUT_MS`) the channel fails without retries. A
failure while processing is retried from scratch (nothing was posted), except
on Buffer, where the post already exists: there a status that can't be read
stays `processing` and an `error` is final.

Limits per channel are in `shared/channels.ts` with their sources. Only the
publisher checks size, and only where it downloads (Bluesky, Mastodon).
Duration isn't checked (that needs the file); the platform rejects what's
too long.

## Status files and publishing

`status/2026-12-12-ep42.json`:

```json
{
  "bluesky": { "state": "success", "url": "https://bsky.app/...", "at": "2026-12-12T15:01:12Z" },
  "x": { "state": "failed", "error": "Buffer 429 ...", "attempts": 2, "at": "..." },
  "threads": { "state": "publishing", "at": "..." }
}
```

If a channel has no entry, it's pending. `processing` (step 3) means the
platform is still processing a video; the entry stores the platform's IDs
(`processing`) and when it started (`since`), so a later run can finish the
post. The post's overall state (scheduled /
publishing / done / failed) is computed from these entries using the roll-up
logic in the current `publish.ts`. It is not stored.

Each run of the publisher:

1. Reads `posts/` and `status/` and finds posts that are due: not a draft,
   `publishAt <= now`, and at least one channel still pending, or failed with
   fewer than 3 attempts.
2. **Claims** the post: writes `publishing` for its channels, then commits and
   pushes. If the run crashes after this, the channel stays `publishing`
   instead of posting twice on the next run. The run summary lists any stuck
   `publishing` entries so you can retry them by hand.
3. Calls each adapter, then commits each post's results.

Safeguards:

- **Runs never overlap.** `concurrency: { group: publish, cancel-in-progress: false }`.
- **Pushes don't fail on conflicts.** The bot only writes `status/`. Before
  each push it runs `git pull --rebase` and retries up to 3 times.
- **No workflow loops.** Commits made with `GITHUB_TOKEN` don't trigger other
  workflows. The workflow needs `permissions: contents: write`.
- **Dry runs.** `--dry-run` prints what would be published and calls no API.
  Tests can't call real APIs, so this is the main way to check the publisher
  against real accounts.

## Secrets and config

| Where                      | Secrets                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Secrets             | `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`, `MASTODON_TOKEN`, `FACEBOOK_PAGE_TOKEN`, `THREADS_TOKEN`, `BUFFER_API_KEY`, `WAKE_SECRET` |
| Worker `tecpoyotl` (clock) | `WAKE_SECRET` (same value as in GitHub), `DISPATCH_TOKEN`                                                                           |
| Worker `tecpoyotl-ui`      | `NUXT_OAUTH_GITHUB_CLIENT_ID`, `NUXT_OAUTH_GITHUB_CLIENT_SECRET`, `NUXT_APP_SECRET`, `NUXT_WAKE_SECRET` (the clock's `WAKE_SECRET`) |
| Local `.env` (optional)    | Only what you need, from `.env.example`                                                                                             |

Non-secret values go in a committed config file: Mastodon instance URL,
Facebook page ID, Threads user ID, and Buffer channel IDs for LinkedIn, X and
Instagram. The repo is public, so this file must never hold a token.

**Renewing the Threads token by hand:** long-lived Threads tokens last 60
days. Renewing needs no Meta dashboard and no app secret, only the current
token, which must be at least 24 hours old and not yet expired:
`GET https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=<current token>`
returns a new token good for another 60 days (the response holds the token,
so run it in your own terminal). Put it in the `THREADS_TOKEN` secret and
`.env`, and set `threads.tokenExpires` in `tecpoyotl.config.json`. The
publisher warns in the run summary when expiry is 7 days away or less, and
the validate workflow fails once the date has passed. That way an expired
token shows up as a red check, not as silently missed posts.

**The Facebook Page token** doesn't expire, but it stops working if the
account's password changes, the Meta app is removed or its permissions are
revoked. Nothing warns ahead of time; Facebook posts fail and show as
`failed` in `status/`. A new one comes from a fresh user token (Graph API
Explorer), exchanged for a Page token.

## Build order

1. **Clean up, then build the repo format and the publisher (no UI).**
   - Remove the Postgres stack and the LinkedIn code.
   - Add `shared/`, `publisher/`, both workflows, and the Bluesky, Mastodon,
     Facebook and Threads adapters, with image support.
   - Test the logic that doesn't call APIs (the schema, finding due posts,
     the roll-up) with Vitest, already set up through Vite+.
   - Schedule posts by editing markdown on github.com.
2. **Buffer analysis, then the Buffer adapter.**
   - First, analyse Buffer's API against its documentation and with a real
     API key, and write the findings into this plan. The questions to answer:
     - Can a post be published immediately, or only scheduled with `dueAt`?
       Does a post with a due time still use one of the 10 queue slots?
     - What does `createPost` return? How do we find out whether the post
       actually went out, and get its URL?
     - Can Buffer attach a link card for LinkedIn and X, or only a URL in the
       text?
     - How do image posts work: formats, size limits, how many images per
       post on each channel, alt text, and how long Buffer needs the image URL
       to stay reachable?
     - Does the API support video (Instagram Reels, X and LinkedIn video), and
       how? The answer feeds step 3.
     - Which errors and rate limits can come back, and what counts toward the
       3,000 requests a month? The publisher must call Buffer only when a post
       is due, never on every run.
     - Are the details in the Dec 5 analysis right: one API key on the free
       plan, and the request quota?
   - Then build the adapter for the LinkedIn page, X and Instagram, with
     images, so all seven channels work.
3. **Video.**
   - **Storage:** video stays out of Git. GitHub blocks files over 100 MB, and
     every version stays in the repo's history forever. Decided: any https
     URL (the podcast host's, or any public file). A `media` item with a
     video URL works like an image item. An R2 upload script is optional; the
     UI can upload in step 4.
   - **Processing takes time.** Mastodon, Threads and Facebook process video
     after upload, and Bluesky takes video through a separate upload service.
     Instead of waiting inside one run, the adapter starts the upload, records
     a `processing` status with the platform's media or container ID, and a
     later run checks it and publishes once it's ready. Runs stay short, and
     a slow upload doesn't block other posts.
   - **Validation:** each channel's format, length and size limits for video
     go in `shared/`. Collect them when building this step, not from memory.
   - Video through Buffer depends on what step 2's analysis finds.
4. **Nuxt UI.**
   - GitHub login limited to people with write access to the repo.
   - A calendar, a composer that shows each channel's character count and
     image count (using `shared/` limits), and a status view.
   - Reads and writes files through the GitHub API. Image uploads are commits
     to `media/`; video uploads go to the step 3 storage.
   - Styled with Nuxt UI (`@nuxt/ui`, on Tailwind CSS v4). It replaced
     UnoCSS on Dec 8.
   - Hosted free. Leaning towards Cloudflare, where the clock Worker already
     runs (see [Risks #3](#risks-and-open-questions)), with R2 for video
     uploads. Decided (Dec 6): Nuxt deploys as its own Worker through Nitro,
     as a SPA with server routes; the clock stays separate. Login is a GitHub
     App limited to this repo, through `nuxt-auth-utils`. Setup in
     [`ui.md`](ui.md).
   - Shows the clock's status (asked for Dec 6): when the next run is set
     for, when the publisher last reported, and whether the last dispatch
     worked, with GitHub's error if not. `GET /api/wake` already returns all
     of it, but needs `WAKE_SECRET`, which must never reach the browser: the
     server side reads it for logged-in users.

### Optional: authoring help in the editor

**Not decided** (Dec 5). It could come before step 4, since it helps whoever
writes posts in an editor today. If we do it, these are the pieces, and each
one stands on its own:

1. **A JSON Schema generated from the Zod schema.** `z.toJSONSchema()` (Zod 4)
   on `postFrontmatterSchema`, committed as `shared/post.schema.json`, with a
   test that fails when it's out of date. Zod stays the only source; the UI
   can reuse the file. Field descriptions become hover docs in the editor.
2. **Live frontmatter checks in VS Code.** Red Hat's YAML extension
   (`redhat.vscode-yaml`) only validates YAML files, not frontmatter in
   `.md`. [remark-lint-frontmatter-schema](https://github.com/JulianCataldo/remark-lint-frontmatter-schema)
   with the `unifiedjs.vscode-remark` extension does: it checks frontmatter
   against a JSON Schema and reads the same `yaml.schemas` settings. It catches
   unknown keys, unknown channels, missing `alt` and a `publishAt` without an
   offset as you type. Cost: a few dev dependencies (`remark-cli`,
   `remark-frontmatter`, the plugin), a `.remarkrc` and a third-party package.
3. **A VS Code task for the full check.** `pnpm validate` already prints
   GitHub annotations (`::error file=...::message`); a problem matcher turns
   them into entries in the Problems panel. This covers what JSON Schema can't
   express: per-channel text length (graphemes, links counted as 23 on X),
   image counts, missing files and the video rules. Run on demand, no new
   dependencies.
4. **A snippet and recommended extensions.** A `post` snippet with a
   frontmatter skeleton (a `publishAt` with an offset), and
   `.vscode/extensions.json` so the editor offers the extensions.

1, 3 and 4 need no new dependencies; 2 adds the live underlines. None of it
helps on github.com, where the Validate check stays the safety net.

## Progress

Repo: `mytypeofradio/tecpoyotl-mtr` (public; moved from `ackzell/tecpoyotl` on Dec 21); `main` is the default branch.

Step 1:

- [x] Plan committed
- [x] Clean-up: Postgres stack, API routes, crypto, LinkedIn and X stub
      removed; adapters moved to `publisher/adapters/`; roll-up ported to
      `shared/rollup.ts`
- [x] Typecheck fixed (it checked nothing before; now `vue-tsc -b`)
- [x] Vite+ set up: `pnpm check`, `pnpm test`, `pnpm fmt`; Nuxt runs on the
      Vite+ core
- [x] `shared/` post schema (Zod) and per-channel limits, with tests.
      Image limits for Instagram, Threads, Facebook and LinkedIn are
      placeholders (10, 10, 10, 9) until confirmed when building adapters.
- [x] Publisher: read `posts/` and `status/`, find due posts, claim, publish,
      write status, `--dry-run` (`pnpm publisher`, `pnpm publisher:dry`).
      Channels without an adapter fail without retries. Config lives in
      `tecpoyotl.config.json`.
- [x] Bluesky adapter on `@atproto/api`: facets, link card from Open Graph
      (URL in the text if the page can't be read), images shrunk under 1 MB
      with `sharp`, alt text and aspect ratio
- [x] Mastodon adapter: image upload with alt text (waits while processing),
      `Idempotency-Key` from the post ID so a retry doesn't post twice
- [x] Facebook Page adapter (Graph API v27.0): feed post with `link` card,
      one photo with caption, or several unpublished photos attached to one
      feed post; alt text via `alt_text_custom`
- [x] Threads adapter: TEXT, IMAGE or CAROUSEL container, waits until
      `FINISHED`, publishes, reads the permalink; alt text via `alt_text`.
      Limits from Meta's docs: carousel up to 20, at most 5 links, emoji
      count as UTF-8 bytes toward 500 (all checked in `shared/`)
- [x] Text post checked against the real accounts on Bluesky, Mastodon,
      Facebook and Threads (Dec 5, through the adapters directly)
- [x] Image post checked end to end through GitHub Actions on all four
      channels (Dec 5): Meta accepts `raw.githubusercontent.com` image URLs.
      Meta fetches images itself, so they must already fit its limits
      (Facebook 4 MB; Threads 8 MB, JPEG or PNG only); the publisher can't
      shrink them as it does for Bluesky
- [x] Workflows: `publish.yml` (cron every 5 minutes, manual dry run) and
      `validate.yml` (push, pull requests, daily); `pnpm validate` checks
      posts, status files, config and the Threads token expiry
- [x] Docs: README and `AGENTS.md` rewritten for the finished step 1
- [x] Repo pushed (public, `ackzell/tecpoyotl`), GitHub Secrets added,
      dry run and real run from the Actions tab

Step 2:

- [x] Buffer analysis (see [Buffer findings](#buffer-findings-dec-5))
- [x] Buffer adapter (`publisher/adapters/buffer.ts`) for LinkedIn page, X
      and Instagram: `createPost` with `shareNow`, images by URL with alt
      text, LinkedIn link card, then reads the post until `sent` (stores
      `externalLink`) or `error`. Once the post is created, a failure is
      final (no retry), since a retry could post twice: the adapter throws
      `FinalError` and the run records 3 attempts
- [x] Channel IDs in `tecpoyotl.config.json`; `BUFFER_API_KEY` in
      `publish.yml`
- [x] `BUFFER_API_KEY` added as a GitHub Secret
- [x] Image post checked end to end through GitHub Actions on LinkedIn, X
      and Instagram (Dec 5): `shareNow` sends at once with no queue slot
      needed (LinkedIn and X within 2 s, Instagram about 15 s), and
      `externalLink` comes back on all three

Step 3:

- [x] Storage decided: any https URL (no R2 for now)
- [x] Video limits collected from the docs into `shared/channels.ts`
      (Bluesky lexicon and Aug 2026 announcement, mastodon.online's
      `/api/v2/instance`, Threads API docs, X API docs, Meta IG reference,
      Buffer docs). Facebook and LinkedIn publish no figures we could find
- [x] Schema: `media[].type`, video detection by extension; validation: https
      only, one video and nothing else
- [x] `processing` state, `resume` on adapters, one-hour timeout
- [x] Video in all five adapters, with tests against `fakeFetch`
- [x] Video post checked end to end through GitHub Actions on all seven
      channels (Dec 5): a 42 s, 720×720 H.264/AAC mp4 from a Google Drive
      direct-download URL (`type: video`, since the URL has no extension).
      All seven finished within the first run (about 2.5 minutes), none
      needed `processing`. This confirmed what the docs left open: Facebook's
      `status` and `permalink_url` on a video (it becomes a Reel), `alt_text`
      on a Threads video container, Buffer taking `video: { url }` directly,
      and the Bluesky upload through `video.bsky.app`
- [ ] Optional: R2 upload script for local video files

Clock Worker (Risks #3):

- [x] `nextWake` in `shared/due.ts` and `pnpm publisher:wake` (sends the
      next moment to `wakeUrl` with `WAKE_SECRET`; `--state` reads the
      clock), with tests
- [x] `worker/`: one Durable Object alarm that dispatches `publish.yml`;
      `/api/wake` with a bearer secret; tested in Node against fakes, and
      locally under `wrangler dev` (Dec 6: wake, alarm, failed dispatch
      retried, clear)
- [x] Workflows: wake step at the end of `publish.yml`, `wake.yml` on pushes
      to `posts/` and `status/`
- [x] Deployed (Dec 6) to the podcast's Cloudflare account `(( MtR ))`
      (pinned by `account_id`) at `tecpoyotl.mytypeofradio.workers.dev`;
      `WAKE_SECRET` in the Worker, GitHub Secrets and `.env`;
      `DISPATCH_TOKEN` (fine-grained, Actions: Read and write) expires
      2027-12-06 (replaced Dec 21 by an org-owned token, expires 2027-12-22); `wakeUrl` in the config
- [x] Checked with a real scheduled post (Dec 6): due 15:34:00 UTC,
      dispatched at 15:34:00.04, run created at 15:34:01, first channel out
      at 15:34:32 and all seven by 15:35:36
- [ ] Once it's reliable, run the backup cron less often

UI (step 4):

- [x] UnoCSS, placeholder pages and the GitHub login (tested against a fake
      GitHub)
- [x] GitHub App registered, UI deployed to
      `tecpoyotl-ui.mytypeofradio.workers.dev`, login checked there (Dec 6)
- [x] Nuxt UI in place of UnoCSS: header, login card, placeholder pages, and
      the status page moved over (Dec 8)
- [ ] Status page. Started: a first, read-only version shows each post's
      text, media and channels, problems and the clock's state (deployed Dec 7;
      text and media added Dec 18). The design
      comes later. Still to do:
  - [ ] A retry button for failed or stuck channels
  - [ ] Updates by itself while something is publishing
  - [ ] Warnings before the Threads token and the clock's GitHub token expire
- [ ] Calendar and composer
- [ ] Image uploads to `media/`; video uploads to R2

Waiting on the user:

- [x] Push the repo to a public GitHub repo
- [x] Credentials: Mastodon token, Meta app with Facebook Page and Threads
      tokens (in local `.env`; the Facebook Page token never expires; the
      Threads token expires 2027-02-03). Still to add as GitHub Secrets once
      the repo is pushed
- [ ] Delete the local `docs/tecpoyotl-collection/` (Bruno; holds a password
      field)
- [ ] Rotate or revoke the old `.env` secrets (LinkedIn app secret, Postgres
      password, `ENCRYPTION_KEY`)
- [ ] Move the repo to `mytypeofradio/tecpoyotl-mtr` (Dec 21), so a second
      copy can schedule personal posts. Code and docs already point there.
      In order:
  - [x] Transfer the repo and rename it to `tecpoyotl-mtr`; `git remote
        set-url origin https://github.com/mytypeofradio/tecpoyotl-mtr.git`
  - [ ] Check that the GitHub Secrets came along and that the org's
        Actions settings allow workflows and let `GITHUB_TOKEN` write
  - [ ] Add the co-host to the repo with write access
  - [x] New `DISPATCH_TOKEN` (resource owner `mytypeofradio`, expires
        2027-12-22), into the clock with `wrangler secret put`
  - [x] `pnpm worker:deploy` (new `GITHUB_REPO`); still to check a real
        dispatch on the next due post
  - [ ] Install the GitHub App on the org (only `tecpoyotl-mtr`), then
        `pnpm ui:deploy` and log in
  - [ ] Only after all of the above: create the personal copy

## Risks and open questions

1. **Buffer.** Checked Dec 5 with a real post on all three channels (see
   [Buffer findings](#buffer-findings-dec-5)). If a post ever stays
   `sending` for over 2 minutes, the adapter gives up without retrying and
   the run says to check Buffer.
2. **Scheduled workflows can switch off.** GitHub disables scheduled workflows
   in public repos after 60 days with no activity. Our own commits count as
   activity, so this only matters if we stop posting for two months. If it
   happens, re-enable the workflow in the Actions tab.
3. **The cron fires rarely.** It works: the Dec 6 test post went out on all
   seven channels from a `schedule` run, 30 minutes after its 09:00 time. But
   in the 11 hours after the first scheduled run, GitHub started only 2 of
   the roughly 130 runs `*/5` asks for (00:57 and 08:29 UTC). A post can go
   out hours late. Runs start whether or not posts are queued, so
   `gh run list --workflow publish.yml --event schedule` shows whether it
   has settled (recounted Dec 6, 15:00 UTC: still 2). Each option below uses
   the `publishAt` times we already know and keeps the cron as a backup.
   **Built (Dec 6): the clock part of the Cloudflare Worker option**, in
   `worker/` (see [`worker/README.md`](../worker/README.md)). Two choices
   differ from the option as first written below:
   - **A Durable Object alarm, not KV and a minute cron.** The alarm fires at
     the reported moment, so nothing polls. After a dispatch it sets a check
     30 minutes later in case the run never reports back; a failed dispatch
     is retried every 5 minutes.
   - **Its own Worker entry, not Nitro's `cloudflare_module` preset.** The
     clock doesn't need Nuxt, so it shouldn't wait for Nuxt or break with
     it, and a Durable Object class is plain Cloudflare code this way.
     The UI is a separate Worker too (step 4).

   The publisher reports with `pnpm publisher:wake` (`nextWake` in
   `shared/due.ts`), as the last step of `publish.yml` and from
   `wake.yml` on pushes to `posts/` or `status/`. The R2 parts below wait
   for the UI. The option as discussed:
   - **One Cloudflare Worker for the clock, the UI and video (leading).** A
     single Worker with static assets on the free plan. It serves the UI as
     a single-page app (`ssr: false`), runs its API routes and has a cron
     trigger, with an R2 bucket bound to it. Pages Functions have no cron
     triggers, and Cloudflare recommends Workers with static assets for new
     full-stack apps, so it's a Worker, not a Pages project. Nuxt deploys
     there with Nitro's `cloudflare_module` preset, which can also generate
     the cron trigger from Nitro scheduled tasks. Its parts:

     | Piece         | Job                                                                        |
     | ------------- | -------------------------------------------------------------------------- |
     | UI assets     | The Nuxt app, built as a single-page app                                   |
     | `/api/auth/*` | GitHub login limited to our two accounts (OAuth token exchange)            |
     | `/api/upload` | A presigned URL, so the browser uploads a video straight to R2             |
     | `/api/wake`   | The publisher POSTs the next due moment here, with a shared secret         |
     | Cron trigger  | Every minute: if that moment has passed, dispatch `publish.yml` with a PAT |
     | R2 bucket     | Video storage, public through a custom domain or the Worker                |

     GitHub stays the source of truth (posts, status, the publisher run,
     platform secrets); Cloudflare holds the UI, the clock and video files.
     If the Worker is down, the cron still publishes (late, never twice) and
     posts can still be edited on github.com. Costs: a second account, a
     fine-grained PAT (this repo, Actions: write) that expires, R2 API
     credentials for presigning, a CORS rule on the bucket, and a public
     address for the video files (see below).

     Free-plan limits, checked Dec 6 against Cloudflare's docs
     ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
     [R2 pricing](https://developers.cloudflare.com/r2/pricing/),
     [presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/),
     [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)):

     | Limit         | Free plan                                          | What it means for us                                      |
     | ------------- | -------------------------------------------------- | --------------------------------------------------------- |
     | Requests      | 100,000 a day (resets at midnight UTC)             | Even if cron runs count, a minute cron is 1,440 a day     |
     | CPU time      | 10 ms per request, and per cron run                | Fine for login, signing and the clock; no SSR             |
     | Memory        | 128 MB                                             | Fine for the Worker; one reason the publisher stays put   |
     | Subrequests   | 50 per invocation                                  | The clock makes one (the dispatch)                        |
     | Cron triggers | 5 per account; cron runs get 15 min wall time      | We need one                                               |
     | Worker size   | 64 MiB uncompressed, no compressed limit           | Not a concern                                             |
     | Static assets | 20,000 files per version, 25 MiB per file          | Not a concern for the UI                                  |
     | Request body  | 100 MB (set by the zone's plan)                    | Video can't go through the Worker; it goes straight to R2 |
     | R2 storage    | 10 GB-month (Standard class)                       | Delete videos once every channel is done                  |
     | R2 operations | 1 M Class A (writes), 10 M Class B (reads) a month | Far more than we need                                     |
     | R2 egress     | Free                                               | Platforms can fetch each video as often as they like      |

     Details that shape the build:

     - **Presigned URLs** need R2 S3 API credentials (an access key and
       secret stored in the Worker); the R2 binding can't make them. They
       support browser `PUT` (no `POST` form uploads), last from 1 second to
       7 days, work only on `<account>.r2.cloudflarestorage.com` (not on a
       custom domain), and need a CORS rule on the bucket. Sign the
       `Content-Type` and send the same one on upload.
     - **Video URLs need a custom domain, or the Worker serves them.** The
       free `r2.dev` URL "is rate-limited and should only be used for
       development purposes", so platforms shouldn't fetch from it. An R2
       custom domain must be a zone in the same Cloudflare account. We own
       `mytypeof.dev`, but its DNS is on Google's nameservers
       (`ns-cloud-e*.googledomains.com`, checked Dec 6), and the partial
       (CNAME) setup that would leave it there is Business and Enterprise
       only ([CNAME setup](https://developers.cloudflare.com/dns/zone-setups/partial-setup/)).
       So, one of:
       - **Serve video from the Worker (preferred, Dec 6)** at its
         `workers.dev` address: a `/media/*` route that streams the object
         from the R2 binding. No DNS changes. Checked Dec 6 against
         [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
         and [Use R2 from Workers](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/):
         - Response bodies have "No enforced limit", an HTTP request has no
           duration limit while the client stays connected, and waiting on
           R2 doesn't count toward the 10 ms CPU limit. Stream
           `object.body` straight into the `Response` so the 128 MB memory
           limit never matters.
         - `Range` requests: pass `request.headers` as `get()`'s `range`
           option (one byte range), answer `206` with a `Content-Range`
           built from `object.range`, and `416` when R2's error ends in
           `(10039)`. Set headers with `writeHttpMetadata`, `httpEtag` and
           `Accept-Ranges: bytes`. Cloudflare's usage page has the example.
         - Each fetch is one Worker request and one R2 read (Class B);
           nothing is cached. Negligible at our volume.
         - Cloudflare says `workers.dev` "is intended for personal or hobby
           projects that aren't business-critical" and recommends a route
           or custom domain for production. That fits us.
         - **The one open risk:** `workers.dev` always runs Browser
           Integrity Check, which "you cannot turn off", and clients it
           dislikes get error 1010 before the Worker runs. Whether the
           Meta, Buffer and Threads fetchers get through can only be
           confirmed with a real video post (needs the user's go-ahead).
           If one is blocked, move `mytypeof.dev`'s DNS to Cloudflare and
           change the URLs; the post format doesn't change.
       - **Move `mytypeof.dev`'s DNS to Cloudflare** (full setup, free):
         copy every existing record (site, email) first, then change the
         nameservers at the registrar. Video then lives at
         `media.mytypeof.dev`, with Cloudflare's cache in front. The
         fallback if Browser Integrity Check blocks a platform.

       The Worker itself can live on `workers.dev` either way.

     - **Where the Worker keeps the next due moment** isn't decided. Both
       fit the free plan (checked Dec 6): Workers KV allows 100,000 reads
       and 1,000 writes a day (one write per second to the same key) and is
       eventually consistent, which is fine at minute precision
       ([KV limits](https://developers.cloudflare.com/kv/platform/limits/)).
       SQLite-backed Durable Objects are free too (100,000 requests and
       100,000 rows written a day), and an alarm could fire at the exact
       moment instead of a minute cron
       ([DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)).
     - **Cron changes take up to 15 minutes to propagate**, and scheduled
       runs can be missed until they do. The cron page doesn't state a
       minimum interval; its examples include every minute (`* * * * *`).

     The publisher stays on Actions; moving it into Workers would mean a
     rewrite (no `sharp`, no git checkout, 128 MB memory, 50 subrequests per
     run).

   - **Waker (GitHub only).** A workflow started on push to `posts/` and
     after each publish run works out the next due moment (next `publishAt`,
     or 5 minutes if a retry, video or stuck entry is waiting). It sleeps
     until then and dispatches `publish.yml`, or sleeps 5h50m and dispatches
     itself (jobs stop at 6 h). `cancel-in-progress` means each push replaces
     the sleeper, so edits and deletes need no extra code. `GITHUB_TOKEN`
     can send `workflow_dispatch`, so no PAT is needed. Downsides: a runner
     sleeps for hours while posts are queued, and if the chain breaks, it
     stays broken until the next push or run. It solves timing only; the UI
     and video would still need a home.
   - **Our own server.** A small VM that runs `pnpm publisher` itself
     (system cron every minute, or a loop that sleeps until the next
     `publishAt`) from a clone with a deploy key, serves video over HTTPS and
     could host the UI. Posts stay files in Git; the old Postgres backend
     isn't needed (it never had a clock either: `POST /api/cron/publish`
     waited for an outside caller). Downsides: we run the machine (updates,
     TLS, disk, backups), every platform token lives on it, and if it dies
     nothing posts and nothing warns us. Free VMs are limited: Oracle's
     Always Free reclaims idle instances, and Google's e2-micro has too
     little free egress for video. Running it next to the GitHub cron
     bypasses the workflow's `concurrency` group, so the claim commit would
     be the only guard against two runners; check that before relying on
     it. Worth it only if we also want what Workers can't do: long jobs, or
     renewing tokens without a PAT that writes secrets.
   - **Ruled out:** Vercel Hobby (cron once a day), Netlify (scheduled
     functions stop at 30 s), and native scheduling on the platforms
     (Bluesky and Threads have none).

   Whichever we pick, the "next due" logic must reuse `findDue`/`findStuck`,
   e.g. as a `pnpm publisher:next-wake` command. Once the cron is only a
   backup, it can run less often.

4. **Timing is loose without the clock.** With it, posts start within seconds
   of `publishAt`. If the clock is down, they wait for GitHub's cron, which can
   be hours late (#3).
5. **Automatic Threads token renewal.** Deferred; we'll revisit it once
   renewing by hand gets annoying.
6. **Where video lives.** Decided Dec 5: any https URL. Local clips need
   somewhere public first; an R2 script can be added if the podcast host's
   URLs aren't enough. A Google Drive direct-download link worked for the
   42 s test clip, but for larger files (roughly over 100 MB) Drive serves a
   virus-scan warning page instead of the file, so it suits short clips only.
   If we go with the Cloudflare Worker from #3, R2 becomes the place for
   video and the UI uploads to it; the public video URLs then need a domain
   of ours on Cloudflare, since `r2.dev` is rate-limited and meant for
   development only.
7. **Meta and GitHub image URLs.** Verified Dec 5: Facebook and Threads
   accept them.
8. **Authoring help in the editor.** Open: whether to add it before the UI,
   and whether to take the remark dependencies for live checks or stop at the
   schema, task and snippet. See
   [Optional: authoring help in the editor](#optional-authoring-help-in-the-editor).

## Sources

- [Buffer pricing](https://buffer.com/pricing)
- [Buffer plan details, via SocialPilot](https://www.socialpilot.co/insights/buffer-pricing)
- [Buffer API documentation](https://developers.buffer.com/)
- [Buffer: creating a scheduled post](https://developers.buffer.com/examples/create-scheduled-post.html)

## History: the old backend

Before Dec 5, 2026 this repo was a Nuxt app with Postgres (Drizzle), API
routes and a personal-LinkedIn adapter (up to commit `0d37268`). This plan
replaced it with files in Git and a cron. The table records what happened to
each part; all of it is done, and none of these files exist now.

| Old file(s)                                                                   | Fate                                                                                                                                          |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/utils/platforms/types.ts`, `registry.ts`                              | Keep, moved to `publisher/adapters/`. Credentials come from env and config, not a DB row. `PostToPublish` gains `media` (URL + alt per item). |
| `server/utils/platforms/bluesky.ts`                                           | Rewrite on `@atproto/api`, which detects links and makes them clickable                                                                       |
| `server/utils/platforms/facebook.ts`, `threads.ts`                            | Implement in step 1                                                                                                                           |
| `server/utils/publish.ts`                                                     | Port the per-channel loop, error capture and roll-up to work on files                                                                         |
| `server/utils/platforms/x.ts`                                                 | Delete; X goes through Buffer                                                                                                                 |
| `server/utils/platforms/linkedin*.ts`, `bluesky-auth.ts`                      | Delete                                                                                                                                        |
| `server/api/**` (all routes)                                                  | Delete                                                                                                                                        |
| `server/db/**`, `drizzle.config.ts`, `compose.yaml`, `server/utils/crypto.ts` | Delete                                                                                                                                        |
| `drizzle-orm`, `postgres`, `drizzle-kit` dependencies                         | Remove                                                                                                                                        |
| `docs/tecpoyotl-collection/` (Bruno)                                          | Delete; it tests routes that are going away, and `Register BSKY.bru` holds a password field                                                   |
| `README.md`, `AGENTS.md`, `.env.example`                                      | Rewrite for the new design                                                                                                                    |

The old variables `ENCRYPTION_KEY`, `DATABASE_URL`, `CRON_SECRET`,
`POSTGRES_*` and `LINKEDIN_*` went away with it.
