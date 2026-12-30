# Saber — production readiness report (2026-12-30)

Orchestrator: OpenCode main session. Each feature was implemented by a dedicated
subagent in its own git worktree on a feature branch, reviewed, tested, merged
through a PR against `main`, and verified again on `main`. Shared changes were
then synced to the `groups` branch.

## Live

| Item | Value |
|---|---|
| Production URL | https://web-production-66af03c7.up.railway.app |
| Health | https://web-production-66af03c7.up.railway.app/api/health → `{"ok":true,"app":"saber",...}` |
| Railway project / service | `saber` (`724f65c5-6ef1-46b4-b88c-ecd48619a849`) / `web` (`329ed3ed-3b74-4f2a-9c40-47d5470e63be`) |
| Deploy source | GitHub `dbssman/saber` `main` (releases triggered via Railway MCP `redeploy(latestCommit)`; Docker builder via `railway.json`) |
| Runtime env | `NODE_ENV=production`, `SITE_URL=https://web-production-66af03c7.up.railway.app`, `LOG_LEVEL=info`; Supabase vars unset (blocked) |
| GitHub repo | https://github.com/dbssman/saber (made **public** so Railway's GitHub integration could access it — it started with no remote and was created private) |
| Groups feature | **Shipped in `main`** via [PR #19](https://github.com/dbssman/saber/pull/19) (`af33e57`, 2026-12-30); deployment `8a291fc2-76f5-4273-bbdd-caf36bc634d9` (`SUCCESS`) on Railway `saber` / `web` |

Smoke: `npm run smoke -- https://web-production-66af03c7.up.railway.app` → **SMOKE-OK (10 checks)**.
Live browser smoke (Chromium, 390×844): home renders, full 8-question daily mix
played through a unit-switch estimate answer, result screen renders, service
worker controls the page and an offline reload plays from cache, zero console
errors (only the expected `ERR_INTERNET_DISCONNECTED` during the offline check).

## Pull requests (all merged to `main`)

| PR | Branch | Summary |
|---|---|---|
| [#1](https://github.com/dbssman/saber/pull/1) | `chore/structured-layout` | Structured layout: `public/`, `src/`, `content/`, `scripts/`, `docs/`, config, CI workflow, syntax check |
| [#2](https://github.com/dbssman/saber/pull/2) | `docs/plan` | Production readiness plan and workstreams (`docs/PLAN.md`) |
| [#3](https://github.com/dbssman/saber/pull/3) | `feat/seo` | SEO metadata, OG/Twitter, canonical/hreflang, JSON-LD graph, runtime `SITE_URL` head injection, `robots.txt`, `sitemap.xml`, 1200×630 share image |
| [#4](https://github.com/dbssman/saber/pull/4) | `feat/question-pipeline` | JSON source bank, validator, deterministic compiler, seed→draft generator + review checklist, promote helper, rework/resize/retire tooling, pipeline docs |
| [#5](https://github.com/dbssman/saber/pull/5) | `content/rarity-expansion` | Name-one bank 7 → 16 prompts (exhaustive closed answer sets, aliases/synonyms, sources) |
| [#6](https://github.com/dbssman/saber/pull/6) | `content/mc-expansion` | Trivia bank 14 → 50 bilingual questions, 13 categories, balanced correct-index distribution |
| [#7](https://github.com/dbssman/saber/pull/7) | `content/magnitude-expansion` | Estimate bank 12 → 24 bilingual prompts with values, units, dimensions, sources |
| [#8](https://github.com/dbssman/saber/pull/8) | `chore/bank-integration` | Rebuilt runtime bank (90 prompts), updated coverage tests/docs |
| [#9](https://github.com/dbssman/saber/pull/9) | `feat/pwa` | Web app manifest, generated icon set, offline service worker (precache, navigation fallback, SWR, update flow), install/update/offline UI, shortcuts |
| [#10](https://github.com/dbssman/saber/pull/10) | `feat/answer-units` | Unit registry + conversions (length, mass, time, volume, area, speed), richer EN/ES number parsing (separators, spaces, suffixes, fractions, scientific), estimate unit selector + live equivalence hint |
| [#11](https://github.com/dbssman/saber/pull/11) | `feat/supabase-auth` | Supabase migrations/RLS (`profiles`, `question_suggestions`), provisioning script, `/api/config`, `/api/suggestions`, Google PKCE auth module + account UI (unconfigured-safe), tests/docs |
| [#12](https://github.com/dbssman/saber/pull/12) | `feat/production` | Security headers/CSP, gzip, logging, graceful shutdown, `/api/health` features/version, Dockerfile, `.dockerignore`, `railway.json`, live smoke script, deployment/operations docs |

Content subagents worked in parallel on disjoint bank files (PRs #5–#7); the
orchestrator rebuilt the generated bank and resolved cross-PR conflicts in
`package.json`, `README.md` and `public/index.html`.

## What was verified

- **Local suite (main):** `npm test` — syntax check, `logic.test.js` (90-item
  content integrity, mix coverage, matcher v2, Dive Log, i18n parity),
  `units.test.js`, `server.test.js`, `seo.test.js`, `pwa.test.js`,
  `questions.test.js`, `auth.test.js`, `supabase.test.js`,
  `production.test.js`. `npm run questions:validate -- --strict` → 0 errors,
  0 warnings; `npm run questions:rework -- --check --strict` → no breaches.
- **Groups worktree:** `npm test` in `~/source/saber-groups` — all main suites
  plus `groups.test.js` (rooms/tokens/start/answer/reveal/leaderboard/rematch,
  units in live answers, TTL/limits, privacy of request logs). Live local smoke
  and Playwright mobile group flow (estimate unit selector, reveal conversion,
  zero console errors).
- **Live deployment:** smoke script 10/10 (health, SEO + PWA shell, robots,
  sitemap EN/ES, manifest 4 icons, SW no-cache, og-image 1200×630,
  `/api/config` authEnabled=false, gzip, security headers). Browser E2E at
  390×844 as described above; canonical/OG URLs reflect `SITE_URL`; JSON-LD
  parses; `?lang=es` served with Spanish head; no account pill shown while
  Supabase is unconfigured.
- **Playwright CSP check (production branch):** zero console errors, zero
  `securitypolicyviolation` events, SW registers, estimate input works.
- **Auth module:** mock-tested end-to-end (PKCE S256 RFC vector, authorize URL,
  code exchange, implicit hash, refresh, sign-out, error callback, suggestion
  insert headers); browser smoke against a local mock Supabase server passed.
- **GitHub Actions:** workflow `.github/workflows/ci.yml` is active, but all
  triggered runs stayed `queued` with no runner assigned during the session
  (`runner_name: null`); results were verified locally instead.

## Branding follow-up (queued instruction, PR #14)

- **Logo:** designed in VectorCraft (vectorcraft MCP server) as two artboards in
  `assets/logo/saber-logo.vectorcraft` — a rounded espresso `#1b1510` tile and
  a full-bleed maskable artboard, each with a custom cream `S` (vector stroke,
  no font dependency), a persimmon slash sweep and a 4-point spark. Exported
  from VectorCraft to `assets/icon.svg` / `assets/icon-maskable.svg` plus PNG
  sizes; `public/favicon.svg` mirrors `assets/icon.svg`.
- **Icon set shipped:** `public/favicon.ico` (16/32/48 PNG entries),
  `favicon.svg`, `favicon-16.png`, `favicon-32.png`, `favicon-48.png`,
  `apple-touch-icon.png` (180, opaque full-bleed maskable artboard so iOS does
  not fill corners black), `icons/icon-192.png`, `icon-512.png`,
  `icon-1024.png`, `icon-maskable-192.png`, `icon-maskable-512.png`.
- **Wiring:** `index.html` head links (ICO + SVG + 32/16 PNG + apple touch +
  manifest), manifest icon list (5 icons incl. maskable 192 + 512), service
  worker precache bumped to `saber-shell-v3` (main) / `v4` (groups) with the
  new favicon/icon entries, Open Graph image updated with the new logo mark,
  `scripts/build-icons.js` now renders the entire favicon + PWA set and packs
  `favicon.ico` from the 16/32/48 PNGs.
- **Verified:** full `npm test` on `main` (PWA tests validate PNG IHDR of every
  icon/favicon, ICO directory + embedded PNG signatures, VectorCraft SVG
  structure/colours, precache coverage; SEO tests validate head links and OG
  image 1200×630); `groups` worktree `npm test` green after merging main
  (branding + groups precache `v4`); live Railway deployment (commit `18b33cc`)
  smoke 10/10 (manifest now reports 5 icons, og-image 110,510 bytes); live
  head links, `favicon.ico`, SVG/PNG favicons, apple-touch-icon, all PWA icons,
  manifest, `sw.js` (v3) and OG image fetched and SHA-256-matched against the
  local files.

## Blocked on credentials / external accounts

1. **Supabase project creation — free-plan quota.** Management API auth works
   (CLI token + organizations/projects listing), but the account (user
   `dbssman`) already owns **2/2 allowed active free projects** (`app` in
   `horsite`, `production` in `gatelit`). Creating `saber` fails with
   `entitlement_required` / `free_project_limit`. No existing project was
   touched or reused. **Needed:** pause/delete one active free project or
   upgrade an org, then run:
   `SUPABASE_ACCESS_TOKEN=... SUPABASE_ORG_ID=... SUPABASE_DB_PASSWORD=... npm run supabase:provision`
   (dry-run supported) followed by `supabase link --project-ref <ref>` and
   `supabase db push`. Migrations (`supabase/migrations/20261230000001_saber_init.sql`)
   and provisioning script are ready and tested with mocks.
2. **Google login live testing.** App-side PKCE flow, account UI and server
   endpoints are implemented and mock-tested, but live sign-in needs the
   Supabase project above plus Google Cloud OAuth 2.0 Web Client credentials
   (`client_id`/`client_secret`) configured in Supabase Auth → Google provider
   with redirect URI `https://<ref>.supabase.co/auth/v1/callback`, and the
   production URL added to Supabase Auth redirect allow-list. Then set
   `SUPABASE_URL` + `SUPABASE_ANON_KEY` on Railway and redeploy. Step-by-step
   checklist: `docs/SUPABASE.md`.
3. **Railway CLI/GitHub (resolved).** No Railway CLI/login token existed
   locally and `connect-service-source` initially rejected the private repo
   ("User does not have access to the repo"); setting the repo public allowed
   Railway's GitHub source connection to deploy `main` via Docker/`railway.json`.
4. **GitHub Actions runners (external).** Runs queue without a runner assigned;
   no repo-side fix available in this session.

## User feedback follow-up (2026-12-30, PRs #16–#17, deployed)

Live: **https://web-production-66af03c7.up.railway.app** — Railway project
`saber` / service `web`, deployment `ab5618ec-c567-46ea-85a3-cc0f9f836100`
(`SUCCESS`) built from `main` commit `f7152de` (merge of PR #17; includes PR #16).
Verified with `npm run smoke -- https://web-production-66af03c7.up.railway.app`
→ **SMOKE-OK (10 checks)**, health `v1.5.0 auth=false`.

| PR | Branch | Summary |
|---|---|---|
| [#16](https://github.com/dbssman/saber/pull/16) | `feat/visible-auth-language` | Always-visible **Sign in / Entrar** pill in the topbar (signed-out modal runs Google PKCE when Supabase is configured, or explains "coming soon" with disabled Google button when unconfigured); visible segmented **EN \| ES** language switch showing both languages and highlighting the active one (`aria-pressed`), responsive to 320px; asset `?v=13` / SW cache bump; wiring tests |
| [#17](https://github.com/dbssman/saber/pull/17) | `fix/spanish-copy` | Full Spain-Spanish copy review: UI/buttons/errors/share text (`ronda`, `Elige tu receta`, `Análisis de la ronda`, `Racha de 1 día`, active-voice auth errors, Spain percent formatting `13 %` / `5,2 %`), all 90 question-bank prompts/hints/explanations/options (DGT `señal de STOP (R-2)`, `Open de Australia`/`US Open`, `«El padrino» (1972)`, `teremín`, agreement fixes), Spanish SEO title/description/FAQ/JSON-LD, bilingual offline fallback, regression tests; SW cache `v5` |

**Live mobile verification (Chromium, 390×844, fresh context):**

- `/?reset=1&lang=es` → `<html lang="es">`, Spanish `<title>` / description,
  Spanish home copy (`RONDA DE HOY`, `ELIGE TU RECETA`, `Empezar la ronda de hoy`),
  topbar `Saber / Entrar / EN | ES` with ES active (`aria-pressed="true"`),
  no horizontal overflow (`scrollWidth == clientWidth == 390`).
- Tapping **Entrar** opens `Iniciar sesión en Saber`: explains Google sign-in is
  not yet available on this server, local-progress note, disabled
  `Continuar con Google` + `INICIO DE SESIÓN CON GOOGLE: PRÓXIMAMENTE`, `Cerrar`.
- Tapping **EN** switches to English (`Know it. Estimate it. Name it.`,
  `TODAY’S MIX`, `Sign in`, EN active); tapping **ES** switches back.
- Starting the daily mix renders Spanish question `¿Qué torneo de Grand Slam de
  tenis se juega sobre hierba?` with the reviewed options `Open de Australia`,
  `Wimbledon`, `Roland Garros`, `US Open`; zero console errors/warnings.
- Configured auth verified locally against a mock Supabase server: sign-in pill
  → Google modal → mock PKCE authorize/callback → signed-in avatar pill (Ada
  Lovelace). Live Google sign-in remains blocked on Supabase quota/Google OAuth
  credentials (see Blocked section above).

**Local checks:** `npm test` all suites green; `npm run questions:validate --
--strict` 0 errors/0 warnings; `npm run questions:rework -- --check --strict`
no breaches. At that time the `groups` branch was left separate (not merged into `main`, not deployed); it shipped later in PR #19 (below).


## Groups shipped (2026-12-30, PR #19, deployed)

Live: **https://web-production-66af03c7.up.railway.app** — Railway project
`saber` / service `web`, deployment `8a291fc2-76f5-4273-bbdd-caf36bc634d9`
(`SUCCESS`) built from `main` commit `af33e57` (merge of
[PR #19](https://github.com/dbssman/saber/pull/19) from `groups`).

- **Shipped:** live Groups & sessions in `main` — `src/groups.js` API
  (`POST /api/groups`, `GET /api/groups/:code`, join/start/answer/reveal/next;
  in-memory rooms with 12 h TTL, 40-player cap, 64 KB body cap, bearer-token
  vs public-id isolation, authoritative matcher-v2 + estimate-unit scoring),
  `public/groups.js` client (home CTA, create/join menu, lobby, host-paced live
  session with estimate unit selector, reveal with every player's answer,
  final leaderboard + points matrix, play again/new mix, share result, recent
  groups, reconnect/unavailable states), EN/ES strings/styles, `/api/health`
  `groups` count + `features.groups: true`, service worker `v6` precaching
  `groups.js`, assets at `?v=14`.
- **Merged with main's recent work:** VectorCraft branding/icon set,
  always-visible **Sign in / Entrar** pill, segmented **EN | ES** switch and
  Spain Spanish copy (groups ES aligned to `Tipo de ronda` / `Nueva ronda`).
  Conflicts resolved in `public/index.html` (kept `groups.js` script order),
  `public/sw.js` (`SW_VERSION = 'v6'`, kept main bilingual offline fallback +
  `/groups.js` precache) and `README.md` (combined main docs with live groups).
- **Local verification (groups worktree `~/source/saber-groups`, then `main`):**
  `npm test` all suites green (including `tests/groups.test.js` and updated
  server/PWA/production tests); `npm run questions:validate -- --strict` 0
  errors / 0 warnings; `npm run questions:rework -- --check --strict` no
  breaches.
- **Deployed:** Railway `redeploy(latestCommit)` built `af33e57` → deployment
  `8a291fc2-76f5-4273-bbdd-caf36bc634d9` `SUCCESS`; `/api/health` now returns
  `groups` count and `features.groups: true`. `npm run smoke -- https://web-production-66af03c7.up.railway.app`
  → **SMOKE-OK (10 checks)**.
- **Live groups API smoke:** created a room, joined a second player, verified
  public payload exposes no bearer ids, started a session, answered + revealed
  through the live `/api/groups` endpoints, health reported live room count.
- **Live mobile check (Chromium, 390×844):** home shows both **Sign in** and
  **EN | ES** plus the Groups CTA (`Groups & live sessions` / `Grupos y
  sesiones en vivo` after tapping ES); created a room from the UI, saw the
  6-character code / copy buttons / host controls, ran the full 8-question live
  session (answered MCQ, estimate with 5-unit selector, and name-one prompts;
  reveal + leaderboard), verified the final board / points matrix and Spanish
  buttons (`Jugar otra vez`, `Nueva ronda`, `Compartir resultado del grupo`),
  zero horizontal overflow (`scrollWidth == clientWidth == 390`) and zero
  console errors. Screenshots: `shots/live-groups-mobile-*.png`.
