# FirstPR

Find open-source issues you can actually fix. FirstPR pulls live `good first issue` listings from GitHub, ranks them by how open they are to a newcomer, and lets you track each one from "saved" to "merged".

No build step, no backend, no dependencies. Plain HTML, CSS and JS.

## Run locally

```bash
cd firstpr
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy (GitHub Pages)

1. Push this folder to a GitHub repo.
2. Settings → Pages → Deploy from branch → `main` / root.

## How the score works (0-100)

| Signal | Points (of 80 raw) | Why |
|---|---|---|
| 0 comments / 1-2 / 3-5 / 6+ | 30 / 20 / 8 / 0 | Quiet thread = less likely already claimed |
| Updated ≤7d / ≤30d / ≤90d / older | 25 / 18 / 8 / 0 | Maintainers are active |
| Description 200-3000 chars | 15 | Enough context to start |
| `help wanted` label | 10 | Maintainer wants outside help |

Search always filters to open, unassigned issues in non-archived repos.

Difficulty is a heuristic: label keywords (`easy`, `docs`, `hard`…), then description length and comment count.

## Rate limits

Unauthenticated: about 10 searches/min. Add a fine-grained, read-only, public-repo token via "GitHub token" to raise it. The token lives only in your browser's localStorage.

## Ideas to extend

- Repo health signals (stars, last release, merged-PR turnaround) via `/repos/{owner}/{repo}`
- "Skill match": rank by your saved languages and topics
- GitHub OAuth device flow + sync tracker across devices
- Email/Discord digest of new matching issues (GitHub Actions cron)
# FirstPR
