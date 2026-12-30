# Saber — production readiness plan

Status: delivered 2026-12-30 · Orchestrator: OpenCode (main) + one subagent per feature PR · Final report: [REPORT.md](REPORT.md).

Saber already ships a playable solo PoC (daily mix, practice, Blitz, archive,
Dive Log, Mix Lab, challenges, stats) in EN/ES, zero runtime dependencies.
The `groups` branch lives in its own worktree and adds live group rooms on top.
This plan turns the PoC into a production-ready product while keeping both
lines working.

## Working agreement

- One feature per branch + PR against `main`; Conventional Commits; atomic commits.
- Each feature is implemented by a dedicated subagent in its own git worktree;
  the orchestrator reviews, runs `npm test`, and merges the PR.
- Every change ships with tests (`tests/*.test.js`), docs where relevant, and
  keeps the zero-dependency runtime (Node 18+ built-ins only).
- Shared (non-groups) changes are ported back to the `groups` worktree before
  reporting done; the `groups` test suite must stay green.
- No secrets in the repo. Deploy/Supabase credentials live in local env files
  (`~/.config/saber/`) and Railway/host environment variables.

## Workstreams

| # | Workstream | Branch / PR | Outcome | Status |
|---|---|---|---|---|
| 0 | Structured project layout | `chore/structured-layout` (#1) | `public/`, `src/`, `content/`, `scripts/`, `docs/`, config, CI | merged |
| 1 | Question generation pipeline | `feat/question-pipeline` (#4) + content PRs #5–#8 | source bank in `content/`, validator, draft generator, rework/resize tooling, compiler to `public/questions.js`, 90-prompt EN/ES bank, pipeline docs | merged |
| 2 | Answer input improvements | `feat/answer-units` (#10) | unit selector for convertible estimates, unit conversion, robust numeric parsing (EN/ES groups, suffixes, fractions, scientific), tests | merged |
| 3 | SEO | `feat/seo` (#3) | meta/OG/Twitter/canonical/hreflang, JSON-LD, sitemap, robots, share image, runtime SITE_URL support, tests | merged |
| 4 | PWA | `feat/pwa` (#9) | manifest, full icon set, installable app, service worker app-shell + offline fallback, update flow, tests | merged |
| 5 | Supabase project | `feat/supabase-auth` (#11) | schema migrations + RLS for profiles/suggestions, provisioning script, server config endpoint, docs; project creation blocked by free-plan quota | code merged · blocked (quota) |
| 6 | Google login (Supabase Auth) | `feat/supabase-auth` (#11) | PKCE OAuth flow with Google via Supabase Auth, session persistence, account UI, graceful unconfigured mode, mock-tested | code merged · live blocked (project + Google creds) |
| 7 | Production hardening + Railway deploy | `feat/production` (#12) | security headers/CSP, compression, graceful shutdown, Dockerfile/railway.json, docs, Railway project + domain + env vars, live verification | merged · live at https://web-production-66af03c7.up.railway.app |
| 8 | Groups branch sync | `groups` (`d0b6a2c`) | port shared commits/layout to `groups`, keep `/api/groups` + tests green | done (branch synced, tests green) |
| 9 | Brand identity + icon set (queued) | `feat/branding` (#14) | VectorCraft logo mark (native master + SVG export), full favicon set (ICO/SVG/16/32/48 + apple-touch-icon), PWA icons (192/512/1024 + maskable 192/512), head/manifest/SW/OG wiring, build script + tests | merged · live |

## Goal 1 — question generation pipeline

Most important product risk is content depth and trust. Pipeline design:

1. **Source of truth** in `content/bank/` as JSON (`mc.json`, `magnitude.json`,
   `rarity.json`) with metadata per item (`id`, `kind`, `category`, `status`,
   `source`, `difficulty`, bilingual text/options/answers). No more editing the
   generated runtime file.
2. **Compile step** (`npm run questions:build`) emits `public/questions.js`
   (`window.SABER_DATA` + CommonJS export, same shape the app expects) and
   `public/questions.json` for tests/tools. CI fails if generated output drifts.
3. **Validation** (`npm run questions:validate` + `tests/questions.test.js`):
   schema, bilingual completeness, unique ids and normalised answers, correct
   option bounds, tier bounds, source URL for published items, category and
   answer-index balance reports, duplicate/near-duplicate detection.
4. **Generation** (`npm run questions:generate`): deterministic, zero-dependency
   draft generator. Reads curated fact seeds (`content/seeds/*.json`, bilingual,
   sourced), expands each seed into a draft multiple-choice or estimate item
   (distractor selection, option shuffle with seeded RNG, unit/metadata
   inference) and writes to `content/drafts/`. Drafts never ship until a human
   reviews them, fills translations/aliases and promotes them into
   `content/bank/` as `status: published`. Documents the review + fact-check
   checklist.
5. **Rework / resize** (`npm run questions:rework`): audits and reshapes the
   existing bank against targets (counts per kind, category spread, correct
   answer index balance, option-count/length limits, retired items). Supports
   `--check` (CI-friendly report, non-zero on policy breach) and `--apply`
   (deterministic rewrite of source JSON + rebuild + rework log entry).
6. **Expansion** *(done: 90 published — 50 trivia · 24 estimates · 16 name-one)*: grow from 33 to 90 bilingual prompts with sources, keeping
   all existing ids stable so archive/challenge links keep working.

Success checks: `npm run questions:validate`, `npm run questions:rework --check`,
`npm test` all green; runtime app plays the rebuilt bank; docs describe the
full draft → review → publish loop.

## Goal 2 — answer input improvements

- Map estimate questions to a dimension (`length`, `mass`, `volume`, `area`,
  `time`, `speed`, `energy`, `data`, …) where the unit is convertible.
- Give each convertible question `allowedUnits` (metric + common imperial
  where reasonable). Default remains the question's canonical unit.
- `logic.js`: `parseNumber(raw, lang)` handles EN/ES decimal/thousands
  separators, spaces/NBSP, scientific notation, suffixes (`k`, `M`, `B`, `bn`,
  `mil`, `millón(es)`, `billón(es)` with ES/EN-aware scale), simple fractions
  and `1 1/2`; rejects garbage, negatives and zero for estimates.
  `convertToBase(value, fromUnit, item)` + `resolveMagnitudeGuess(raw, unit,
  item, lang)`; `magPoints` remains backwards-compatible.
- UI: unit select beside the estimate input, live "= X base" hint, validation
  messages, stored answer keeps entered value + unit + canonical value; feedback
  and Dive Log show values correctly. Accessible labels, touch-friendly, EN/ES.
- Tests cover conversions, ambiguous formats, suffixes, invalid inputs, UI
  helpers, and regression of existing scoring.

## Goal 3 — SEO

- `public/index.html`: title/description, canonical, `hreflang` en/es/x-default,
  Open Graph + Twitter cards, theme color, apple touch icon, JSON-LD
  (`WebApplication` + `FAQPage`/`HowTo` or `Quiz`-appropriate graph), language
  attribute handling.
- `public/og-image.png` (1200×630) generated by a repeatable script, plus
  generated sitemap with `hreflang` alternates, `robots.txt`, `site.webmanifest`
  link (PWA PR).
- `src/server.js`: `/robots.txt` and `/sitemap.xml` reflect `SITE_URL`
  (runtime), correct content types; `?lang=es` page metadata via server-side
  meta injection is optional; static files remain usable on any static host.
- `docs/SEO.md` with verification steps (rich results, social previews).

## Goal 4 — PWA

- `public/manifest.webmanifest` (name, short_name, icons 192/512 + maskable,
  start_url, display standalone, theme/background colors, lang/dir, shortcuts).
- Icon set generated from one source (`scripts/build-icons.js`): favicon SVG/ICO,
  PNG 192/512/1024, maskable, apple-touch-icon 180.
- `public/sw.js`: versioned app-shell precache, stale-while-revalidate/cache-first
  for static assets, network-first for `/api/*` with offline JSON fallback,
  navigation fallback to cached `index.html`, old cache cleanup, `skipWaiting`
  controlled by UI update prompt.
- `public/pwa.js`: registration, install prompt (`beforeinstallprompt`), iOS
  install hint, update available toast/button, offline indicator; wired in app
  header/footer without disturbing solo flow.
- Cache headers for sw/manifest and PWA tests (manifest fields, sw assets exist,
  registration script included, offline fallback present).

## Goal 5 — Supabase project

- Status: Supabase CLI is installed and authenticated; Management API access
  works; **project creation is currently blocked by Supabase's free-plan limit**
  (the account already owns 2 active free projects: `app` and `production` in
  other organizations). No existing project is reused.
- Delivered without the project: SQL migrations (`supabase/migrations/*.sql`)
  for `profiles` (linked to `auth.users`), `question_suggestions`, `feedback`/
  `runs` optional, RLS policies, trigger for new-user profile, indexes;
  `supabase/config.toml`; provisioning script (`scripts/supabase/provision.sh`)
  that creates the project + applies migrations via the CLI/Management API when
  a slot is available; `.env.example`; `docs/SUPABASE.md` with exact steps.
- Server exposes `/api/config` with public Supabase URL/anon key only when
  configured (never service-role keys); suggestion API proxies to Supabase REST
  when configured and falls back to local-only behaviour otherwise.

## Goal 6 — Google login with Supabase Auth

- Client auth module (zero-dep): PKCE OAuth flow against Supabase Auth
  `/auth/v1/authorize?provider=google`, code exchange at `/auth/v1/token`,
  session storage/refresh, sign-out, account chip in topbar, link/unlink local
  progress explanation (local state stays functional without login).
- Server: `/api/auth/config` (or `/api/config`) returns `{enabled, url, anonKey}`
  only when env is set; authenticated endpoints (e.g. suggestions submission)
  verify Supabase JWT via `GET /auth/v1/user`; unconfigured mode cleanly hides
  or disables login and keeps tests green.
- Blocked on credentials for live testing: needs a Supabase project (Goal 5)
  and Google Cloud OAuth 2.0 Client ID/secret configured in Supabase Auth
  providers (redirect URL `https://<ref>.supabase.co/auth/v1/callback`), plus
  production redirect URLs. Documented exactly in `docs/SUPABASE.md`.

## Goal 7 — production hardening + Railway

- Server: `HOST=0.0.0.0` by default in production, graceful shutdown, structured
  request logs, optional gzip, security headers (CSP compatible with PWA/SW and
  Supabase origin, X-Content-Type-Options, Referrer-Policy, Permissions-Policy,
  frame-ancestors none, HSTS behind HTTPS), cache policy for hashed/static
  assets, request size limits, input validation, rate limiting for public write
  APIs, `/api/health` readiness details.
- Deploy: `railway.json`/`Dockerfile` (or Nixpacks), healthcheck `/api/health`,
  restart policy, env vars (SITE_URL, SUPABASE_URL/ANON_KEY when available),
  custom `*.up.railway.app` domain, live smoke tests of `/`, `/api/health`,
  `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`, `/sw.js`, headers.
- Docs: `docs/DEPLOYMENT.md`, `docs/OPERATIONS.md` (rollback, env matrix).

## Verification matrix

- `npm test` (syntax + logic/content + server + questions + auth + PWA/SEO tests).
- `npm run questions:validate` and `npm run questions:rework -- --check`.
- Live checks after deploy: HTTP 200 + headers + content assertions for all key
  routes; Playwright mobile (390×844) smoke: home, play a daily mix through
  estimate with unit switch, result, reload offline with SW cache; zero console
  errors; Lighthouse-style checks via script if available.
- Groups worktree: `npm test` green after porting shared changes.

## Credential / external blockers

1. **Supabase project**: free-plan active-project limit reached (2/2) for user
   `dbssman`. Need to pause/delete one of the two active free projects
   (`app` in `horsite`, `production` in `gatelit`) or upgrade the org; then run
   `npm run supabase:provision` (see `docs/SUPABASE.md`) or create `saber`
   manually in an org and run `supabase db push`.
2. **Google login live**: after the project exists, add Google OAuth client
   (Google Cloud Console) and set `client_id` + `client_secret` on the Supabase
   project's Auth provider, with redirect URLs for the Railway domain. App code
   and mock/local tests ship before this.
3. **Railway**: account is authenticated via MCP; deployment requires the
   project repo to be connectable or CLI upload access (verified in the deploy
   PR).
