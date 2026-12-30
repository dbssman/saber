# Worktrees — main vs groups

Saber has two active lines of work. They live in separate git worktrees so a solo/UI session and a groups session can never edit the same checkout at the same time.

| Branch | Worktree | What it is |
|---|---|---|
| `main` | `~/source/saber` (this checkout) | The playable solo app: daily mix, practice, Blitz, archive, Dive Log, challenges, stats. Static assets in `public/`, zero-dependency static server only (`src/server.js`), no groups code in the tree. |
| `groups` | `~/source/saber-groups` (outside this repo) | `main`'s solo app **plus** Groups & live sessions: `groups.js`, `/api/groups`, groups strings/styles/tests. Still on the pre-restructure root layout (`server.js` + client files at the repo root) until the layout is ported separately. This is the branch to deploy or preview for group testing. |

The groups worktree is deliberately a **sibling directory**, not `.worktrees/groups` inside the repo: on `main`, `src/server.js` serves only its `public/` folder, and a nested checkout would either be exposed as static files or have to be excluded from every deploy/static copy. Keeping it outside the tracked tree keeps main clean.

## Run / preview

**Main (solo app):**

```bash
cd ~/source/saber
npm start                       # node src/server.js → http://127.0.0.1:4173 — static app + /api/health
# or: PORT=4173 node src/server.js
npm test                        # syntax check + logic + static server tests
```

**Groups branch (groups testing):**

```bash
cd ~/source/saber-groups
PORT=4180 node server.js        # http://127.0.0.1:4180 — static app + /api/groups (old root layout)
npm test                        # logic + full Groups API integration tests
```

Use a different port from main when both are running (for example main on `4173`, groups on `4180`, or another port behind the Tailscale proxy). Share links use the origin you opened the app on, so create/join rooms from the URL your testers will use. The URL helper `?group=CODE` joins a room; `?lang=en|es`, `?date=YYYY-MM-DD`, `?reset=1` work on both branches.

## Rules of the road

- **Do not put the groups worktree inside `~/source/saber`.** `git worktree add ~/source/saber-groups groups` is the supported location.
- **Shared solo changes** (copy in `public/i18n.js` / `public/questions.js`, play rendering in `public/app.js`, design tokens in `public/styles.css`, docs in `docs/`) should be made on `main` first and then ported to `groups` (cherry-pick the shared commit, or apply the same edit in `~/source/saber-groups`) so both branches keep the same copy and behaviour.
- **Groups-only changes** (`groups.js`, `/api/groups` routes in `src/server.js`, groups tests) stay on `groups`; they never go to `main`.
- **Layout migration:** `main` now uses `src/`, `public/`, `content/`, `scripts/` and `docs/`. The `groups` worktree still has the old root-level layout; porting it (paths, static root, tests) is a separate follow-up. Do not move files in `~/source/saber-groups` from a `main` session.
- Do **not** merge `main`'s “strip groups from main” commit into `groups` — it deletes the groups files on purpose. Port individual shared commits instead.
- After changing either branch, run `npm test` in that worktree. For rendering changes, also check the live app at mobile size (see the rendering notes in the README / commit messages).

## Recreating the worktree on a fresh clone

```bash
git branch groups origin/groups       # if it is not local yet
git worktree add ~/source/saber-groups groups
```

`git worktree list` shows both checkouts.
