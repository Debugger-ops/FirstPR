# FirstPR

Find open-source issues you can actually fix. FirstPR pulls live `good first issue` listings from GitHub, ranks them by how open they are to a newcomer, and lets you track each one from "saved" to "merged".

No backend and no runtime dependencies. Plain HTML and CSS, with the app written in TypeScript (compiled to `dist/app.js`, which is committed so GitHub Pages works without a build).

## Features

| Area | What it does |
|---|---|
| Discover | Live search against the GitHub Search API; always open, unassigned issues in non-archived repos |
| Filters | Language (17), label, free-text keyword, difficulty, sort order. Last-used filters are remembered |
| FirstPR score | 0-100 "how open is this to a newcomer" rating on every card, with warning flags (busy thread, stale, thin description) |
| Difficulty | Easy / Medium / Hard heuristic, filterable |
| Tracker | Kanban board: Saved → Working on it → PR opened → Merged, with per-issue notes |
| Tracker stats | Tracked, in progress, PRs opened, merged, merge rate, average days from save to merge |
| Share a search | **Copy link** puts your filters in the URL (`?lang=Python&label=help+wanted&keyword=cli`); opening it restores them |
| Backup | Export / import the tracker as JSON (`firstpr-tracker.json`) |
| Token | Optional GitHub token to raise the rate limit |
| Accessibility | Skip link, ARIA tabs, labelled controls, native `<dialog>`, `prefers-reduced-motion` respected |
| Theme | Follows your OS light/dark setting; the **Theme** button overrides it and remembers the choice |
| Rate-limit display | Shows remaining API calls after each search |

## Build

```bash
npm install
npm run build      # src/app.ts -> dist/app.js
npm run watch      # rebuild on change
npm run typecheck  # type errors only
```

## Run locally

```bash
cd firstpr
python3 -m http.server 8000
# open http://localhost:8000
```

Any static server works (`npx serve`, `php -S localhost:8000`, VS Code Live Server). 

## Deploy (GitHub Pages)

1. Push this folder to a GitHub repo.
2. Settings → Pages → Deploy from branch → `main` / root.

## Using it

1. **Discover:** pick a language, label and optional keyword (e.g. `react`, `cli`, `docs`), then hit **Find issues**.
2. **Read the card:** score, difficulty, comment count, last update, labels, flags. Open the issue on GitHub before committing to it.
3. **Save** anything promising; it lands in the **Saved** column of **My tracker**.
4. **Move it along** with the status dropdown as you work. Use the notes box for your plan, PR link and maintainer replies.
5. **Back up** with Export JSON; restore on another browser or machine with Import JSON.

## Search options

| Control | Values |
|---|---|
| Language | Any, JavaScript, TypeScript, Python, Java, Go, Rust, C++, C#, C, PHP, Ruby, Kotlin, Swift, Dart, Shell, HTML, CSS |
| Label | `good first issue`, `help wanted`, `beginner friendly`, `first-timers-only`, `documentation` |
| Difficulty | Any, Easy, Medium, Hard (client-side filter on the heuristic below) |
| Sort | Best match (FirstPR score), Newest, Recently active, Fewest comments |
| Page size | 30 results per request; **Load more** fetches the next page |

The GitHub query is built as: `is:issue is:open no:assignee archived:false label:"<label>" [language:"<lang>"] [keyword]`.

## How the score works (0-100)

| Signal | Points (of 80 raw) | Why |
|---|---|---|
| 0 comments / 1-2 / 3-5 / 6+ | 30 / 20 / 8 / 0 | Quiet thread = less likely already claimed |
| Updated ≤7d / ≤30d / ≤90d / older | 25 / 18 / 8 / 0 | Maintainers are active |
| Description 200-3000 chars | 15 | Enough context to start |
| `help wanted` label | 10 | Maintainer wants outside help |

Pull requests are filtered out of results. Raw points are scaled: `score = round(raw / 80 × 100)`.

Search always filters to open, unassigned issues in non-archived repos.

### Warning flags

| Flag | Trigger |
|---|---|
| Busy thread: check nobody is already on it | 4+ comments |
| Possibly stale: no activity for N months | No update in 180+ days |
| Very short description | Body under 80 chars |

### Difficulty heuristic

Evaluated in order, first match wins:

| Order | Rule | Result |
|---|---|---|
| 1 | Label matches `hard`, `complex`, `advanced`, `difficult` | Hard |
| 2 | Label matches `easy`, `beginner`, `starter`, `trivial`, `docs`, `documentation`, `typo`, `first-timers`, **or** body < 700 chars with ≤ 2 comments | Easy |
| 3 | Body > 2000 chars or > 5 comments | Hard |
| 4 | Otherwise | Medium |

It is a rough guide, not a promise. Read the issue.

## Rate limits

Unauthenticated: about 10 searches/min. Add a fine-grained, read-only, public-repo token via "GitHub token" to raise it. The token lives only in your browser's localStorage.

| Mode | Search API limit |
|---|---|
| No token | ~10 requests/min |
| With token | ~30 requests/min |

The remaining quota (`API calls left: N/limit`) is shown next to the status line after each search.

## Privacy and data

| Data | Where it lives | Leaves your browser? |
|---|---|---|
| Tracker (saved issues, status, notes) | `localStorage` key `firstpr.tracker` | No |
| Last-used filters | `localStorage` key `firstpr.filters` | No |
| Theme override | `localStorage` key `firstpr.theme` | No |
| GitHub token | `localStorage` key `firstpr.token` | Only as an `Authorization` header to `api.github.com` |

- There is no backend, analytics or tracking.
- Clearing site data wipes the tracker. Export JSON first.
- Issue links are only rendered if they start with `https://github.com/`, and external links use `rel="noopener noreferrer"`.
- Use a token with **no scopes** (public data only). Never paste a classic token with write access.

## Project structure

| File | Role |
|---|---|
| `index.html` | Markup: header tabs, filter form, results list, tracker board, token dialog |
| `styles.css` | All styling, responsive layout |
| `src/app.ts` | Search, scoring, rendering, tracker, import/export, settings (single IIFE, no globals) |

Key functions in `src/app.ts`:

| Function | Purpose |
|---|---|
| `buildQuery` / `runSearch` | Build the GitHub query and fetch a page of results |
| `analyse` | Score, difficulty and flags for one issue |
| `normalize` | Map the API payload to the shape the UI uses |
| `render` / `card` | Results list |
| `renderTracker` / `renderStats` / `trackerCard` | Kanban board and stats row |
| `syncUrl` / `applyUrlFilters` / `copyLink` | Shareable search URLs |
| `applyTheme` / `toggleTheme` | Light/dark override |
| `exportTracker` / `importTracker` | JSON backup and restore (import validates every entry) |

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "GitHub rate limit reached" | The message includes the reset time; wait, or add a GitHub token |
| "GitHub rejected your token" | Token is invalid or expired; remove it or paste a new one |
| "GitHub could not understand that search" | Simplify the keyword (no unusual operators) |
| No results | Loosen the keyword, switch label, or choose "Any language" |
| Tracker is empty on another device | It is per-browser; use Export / Import |
| Import says "not a valid FirstPR export" | File must be the JSON array produced by Export JSON |

## Contributing

1. Fork and clone the repo.
2. Run it locally (see above). There is no build, so edit and refresh.
3. Keep it free of runtime dependencies. Edit `src/app.ts`, run `npm run build`, and commit the updated `dist/`.
4. Before opening a PR: test keyboard navigation, try with and without a token, and confirm export → import round-trips.
5. Open a PR describing what changed and why.

Good first contributions: a new label option, more languages in `LANGS`, scoring tweaks (with a short rationale in the PR), accessibility fixes.

## Ideas to extend

- [ ] Repo health signals (stars, last release, merged-PR turnaround) via `/repos/{owner}/{repo}`
- [ ] "Skill match": rank by your saved languages and topics
- [ ] GitHub OAuth device flow + sync tracker across devices
- [x] Shareable filter URLs, manual theme toggle, tracker stats
- [ ] Email/Discord digest of new matching issues (GitHub Actions cron)
- [ ] Check for `CONTRIBUTING.md` and flag repos with contributor guides
- [ ] Detect "I'll take this" claim comments and downrank claimed issues
# FirstPR
# FirstPR
