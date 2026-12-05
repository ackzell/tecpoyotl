# tecpoyotl

Social post scheduler for a podcast. Posts are markdown files in this repo; a
GitHub Actions cron publishes them when they're due.

| Channel                                   | Runs on                  |
| ----------------------------------------- | ------------------------ |
| Bluesky, Mastodon, Facebook Page, Threads | Direct APIs (free)       |
| LinkedIn page, X, Instagram               | Buffer's API (free plan) |

**Status:** being rebuilt. The first version (a Postgres-backed API server)
has been removed; the publisher is in progress. See
[`docs/plan.md`](docs/plan.md) for the design and build order.

## Development

```bash
pnpm install
pnpm typecheck
```

Credentials are never committed. In CI they come from GitHub Secrets; for local
runs copy `.env.example` to `.env` and fill it in.
