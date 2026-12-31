# Worktrees — main and the merged groups feature

Saber previously kept two active lines of work in separate git worktrees so solo/UI work and groups work could not collide. On 2026-12-30 the `groups` branch was merged into `main` (PR from `groups` → `main`) and deployed; **`main` is now the single deployable branch with both the solo app and live Groups & sessions**.

| Branch | Worktree | What it is |
|---|---|---|
| `main` | `~/source/saber` (this checkout) | The complete app: daily mix, practice, Blitz, archive, Dive Log, challenges, stats, 122-prompt bank, units, SEO, PWA, optional Google auth + sync on the custom PostgreSQL backend, **plus** persistent Groups & live sessions (`public/groups.js`, `src/groups.js`, groups i18n/styles/tests). Deployed to Railway. |
| `groups` | `~/source/saber-groups` (outside this repo, historical) | The former feature branch/worktree where Groups was developed and kept in sync with `main`; merged into `main` and safe to remove. Do not deploy it separately. |

The groups worktree is a **sibling directory** (`~/source/saber-groups`), not `.worktrees/groups` inside the repo: `src/server.js` serves its `public/` folder, so a nested checkout would be exposed as static files or would have to be excluded from every deploy/static copy. That isolation was useful while the feature was in development; after the merge it is a normal historical worktree.

## Run / preview

```bash
cd ~/source/saber
npm start                       # node src/server.js → http://127.0.0.1:4173 — static app + /api/health + /api/groups
# or: PORT=4180 node src/server.js
npm test                        # syntax check + logic, units, server, groups, features, SEO, PWA, questions, auth, backend, production
npm run test:groups             # live groups API suite only (tests/groups.test.js)
npm run smoke -- <baseUrl>      # live deployment smoke checks
```

Share links use the origin you opened the app on, so create/join rooms from the URL your testers will use. The URL helper `?group=CODE` joins a room; `?lang=en|es`, `?date=YYYY-MM-DD`, `?reset=1` work too. For local testing alongside another local server, use a different port (for example `PORT=4180`).

## Layout on `main`

- Shared static app: `public/index.html`, `public/app.js`, `public/auth.js`, `public/i18n.js`, `public/logic.js`, `public/questions.js`, `public/pwa.js`, `public/sw.js`, `public/styles.css`, fonts/icons/manifest/SEO assets.
- Groups client: `public/groups.js` (loaded after `app.js`, before `pwa.js`; talks to `app.js` via `window.SaberUI`, including `morph`/`paintApp`).
- Server: `src/server.js`, `src/config.js`, `src/seo.js`, `src/db.js` + `src/migrations/001_init.sql`, `src/auth.js`, `src/sync.js` (static app + SEO head injection, `/robots.txt`, `/sitemap.xml`, `/api/config`, `/api/auth/*`, `/api/sync`, `/api/suggestions`, `/api/health`, security headers/CSP, gzip, structured request logs, graceful shutdown, PWA headers, hidden-file/traversal protection). See [BACKEND.md](BACKEND.md).
- Groups API: `src/groups.js` (`POST /api/groups`, `GET /api/groups/:code`, join/start/answer/reveal/next; persistent PostgreSQL rooms with 12 h TTL and 40-player cap; public-id vs bearer-token isolation; authoritative scoring with matcher v2 + estimate answer units; completed match scores in `group_matches`). Mounted from `src/server.js`; `/api/health` reports `groups` count and `features.groups`.
- PWA: `public/sw.js` precaches the app shell including `groups.js`; `/api/groups` stays network-only in the service worker.
- Tests: all suites in `tests/` (`logic`, `units`, `server`, `groups`, `features`, `seo`, `pwa`, `questions`, `auth`, `backend`, `production`).

## Working rules

- Make changes on a feature branch or worktree and merge through a PR to `main`; after changing code, run `npm test` plus `npm run questions:validate -- --strict` and `npm run questions:rework -- --check --strict`.
- For rendering changes, check the app at mobile size (390×844), including the groups flow and estimate input/unit selector.
- After a `main` merge, Railway redeploys; verify with `npm run smoke -- https://web-production-66af03c7.up.railway.app` and a mobile groups smoke.
- To remove the historical merged worktree: `git worktree remove ~/source/saber-groups` (`git branch -d groups` if the local branch is no longer needed). Recreating: `git branch groups origin/groups && git worktree add ~/source/saber-groups groups`.
