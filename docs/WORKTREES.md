# Worktrees — main vs groups

Saber has two active lines of work. They live in separate git worktrees so a solo/UI session and a groups session can never edit the same checkout at the same time.

| Branch | Worktree | What it is |
|---|---|---|
| `main` | `~/source/saber` (this checkout) | The playable solo app: daily mix, practice, Blitz, archive, Dive Log, challenges, stats, 90-prompt bank, units, SEO, PWA, optional Supabase auth and production hardening. Static assets in `public/`, zero-dependency server in `src/server.js`; no groups code in the tree. |
| `groups` | `~/source/saber-groups` (outside this repo) | `main`'s solo app **plus** Groups & live sessions, on the same `public/` + `src/` layout: client `public/groups.js`, API module `src/groups.js` mounted from `src/server.js`, groups i18n/styles/app hooks and `tests/groups.test.js`. This is the branch to deploy or preview for group testing. |


The groups worktree is deliberately a **sibling directory**, not `.worktrees/groups` inside the repo: `src/server.js` serves only its `public/` folder, and a nested checkout would either be exposed as static files or have to be excluded from every deploy/static copy. Keeping it outside the tracked tree keeps main clean.

> **Main doc note:** the `docs/WORKTREES.md` copy on `main` still says the groups worktree uses the old root-level layout (`server.js` + root client files). The groups worktree has been synced to the new `public/` + `src/` layout and its copy of this file is authoritative for that branch; update `main`'s copy when this sync is merged/shared.

## Run / preview

**Main (solo app):**

```bash
cd ~/source/saber
npm start                       # node src/server.js → http://127.0.0.1:4173 — static app + /api/health
# or: PORT=4173 node src/server.js
npm test                        # syntax check + all main suites

```

**Groups branch (groups testing):**

```bash
cd ~/source/saber-groups
PORT=4180 node src/server.js    # http://127.0.0.1:4180 — static app + /api/health + /api/groups
# or: PORT=4180 npm start
npm test                        # syntax check + logic, units, server, groups, SEO, PWA, questions, auth, supabase, production
npm run test:groups             # live groups API suite only (tests/groups.test.js)

```

Use a different port from main when both are running (for example main on `4173`, groups on `4180`, or another port behind the Tailscale proxy). Share links use the origin you opened the app on, so create/join rooms from the URL your testers will use. The URL helper `?group=CODE` joins a room; `?lang=en|es`, `?date=YYYY-MM-DD`, `?reset=1` work on both branches.

## Layout on the groups branch

- Shared static app: `public/index.html`, `public/app.js`, `public/auth.js`, `public/i18n.js`, `public/logic.js`, `public/questions.js`, `public/pwa.js`, `public/sw.js`, `public/styles.css`, fonts/icons/manifest/SEO assets.
- Groups-only client: `public/groups.js` (loaded after `app.js`, before `pwa.js`; talks to `app.js` via `window.SaberUI`, including `morph`/`paintApp`).
- Shared server: `src/server.js`, `src/config.js`, `src/seo.js` (all main features: SEO head injection, `/robots.txt`, `/sitemap.xml`, `/api/config`, `/api/suggestions`, `/api/health`, security headers/CSP, gzip, structured request logs, graceful shutdown, PWA headers, hidden-file/traversal protection).
- Groups-only server: `src/groups.js` (`POST /api/groups`, `GET /api/groups/:code`, join/start/answer/reveal/next; in-memory rooms with 12 h TTL and 40-player cap; public-id vs bearer-token isolation; authoritative scoring with matcher v2 + estimate answer units). Mounted from `src/server.js`; `/api/health` reports `groups` count and `features.groups`.
- Shared PWA: `public/sw.js` (`SW_VERSION` bumped to `v4`) precaches `groups.js`; `/api/groups` stays network-only in the service worker.
- Tests: all main suites (`logic`, `units`, `server`, `seo`, `pwa`, `questions`, `auth`, `supabase`, `production`) plus `tests/groups.test.js`.

## Rules of the road

- **Do not put the groups worktree inside `~/source/saber`.** `git worktree add ~/source/saber-groups groups` is the supported location.
- **Shared solo changes** (copy in `public/i18n.js` / `public/questions.js`, play rendering in `public/app.js`, design tokens in `public/styles.css`, docs in `docs/`) should be made on `main` first and then ported to `groups` (cherry-pick the shared commit, merge `main` into `groups` and resolve conflicts, or apply the same edit in `~/source/saber-groups`) so both branches keep the same copy and behaviour.
- **Groups-only changes** (`public/groups.js`, `src/groups.js`, `/api/groups` mounts in `src/server.js`, groups strings/styles/tests) stay on `groups`; they never go to `main`.
- `main` deliberately has no groups code. When merging `main` into `groups`, keep the groups files/hooks/strings/styles/tests and re-check the shared suite after resolving conflicts; when merging `groups` into `main` (only when the feature is ready to ship), port the groups specifics instead of blind-merging.
- After changing either branch, run `npm test` in that worktree. For rendering changes, also check the live app at mobile size, including the groups estimate input/unit selector at 390 px (see the rendering notes in the README / commit messages).


## Recreating the worktree on a fresh clone

```bash
git branch groups origin/groups       # if it is not local yet
git worktree add ~/source/saber-groups groups
```

`git worktree list` shows both checkouts.
