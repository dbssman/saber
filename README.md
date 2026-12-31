# Saber — daily knowledge mix + live groups

> **Feature expansion (Dec 31, 2026):** presets, categories, six question types and opt-in game modes.
> - **Question types:** single-choice trivia (`mc`), multiple-correct (`multi`), numeric free-entry with closeness feedback (`numeric`), Fermi estimates (`magnitude`), Magnetoodle-style relative sizing slider (`sizing`) and name-one rarity (`rarity`).
> - **Presets, question types & categories** (cleanly separated): game presets are category-agnostic recipes — Classic and Full mix on the home screen, with **More presets** for Trivia only, Naming and custom presets; the six question types are shown separately; the category picker (General + 13 topics) narrows any preset independently. Legacy `geo-trivia`/`geo-classic` ids/saves migrate to Classic/Trivia only + Geography.
> - **Game modes** (opt-in, hot-seat, practice-style so streaks stay untouched): Turn-based duel (Trivial Pursuit style categories/wedges), Golden Bullet (sudden-death pot sections) and Answer grid (claim tiles from prompts with many valid answers; valid keeps the turn, a miss passes it).
> - **Custom presets & tournaments:** create 8-prompt recipes (categories + type counts) and single quick-run or multi-day tournaments; persisted locally and synced to the custom backend (`user_presets`, `tournaments` tables) when signed in.
> - **Content:** 3,024 published bilingual prompts (2,076 mc · 136 multi · 530 numeric · 101 magnitude · 66 sizing · 115 rarity) across all 13 categories, strict-validated. Sourced pipeline design, licences and batch report: [docs/QUESTION_SOURCING_PIPELINE.md](docs/QUESTION_SOURCING_PIPELINE.md). Full design/data model: [docs/FEATURE_EXPANSION.md](docs/FEATURE_EXPANSION.md). Tests: `tests/features.test.js` (`npm run test:features`).

A small, testable **web PoC** of the trivia concept — mixing three core formats in one 3-minute daily ritual, now with **live group sessions**, **optional Google accounts**, **synced progress/scores** and a **PostgreSQL-backed custom backend**:

| Format | Count/day | Reference feel | Scoring |
|---|---|---|---|
| **Trivia** (multiple choice) | 4 | Preguntados / Trivia Crack questions, without lives, duels or ad spam | +5 correct |
| **Estimate** (Fermi / magnitude) | 2 | Magnitudle-style daily estimation games | 0–5 by how close (within 1.15× = 5, 1.5× = 4, 2.5× = 3, 5× = 2, 10× = 1) |
| **Name one** (rarity) | 2 | Krillion / Pointless-style open prompts | 2–5 pts by answer rarity tier (common → deep cut) |

Max 40 points per day. Bilingual **EN / ES**, mobile-first, self-contained (self-hosted fonts, dependency-free frontend), **installable PWA** with offline play. Backend runs on Node 22 + PostgreSQL (`pg` is the only runtime dependency).

**Live:** https://web-production-66af03c7.up.railway.app · **Status report:** [docs/REPORT.md](docs/REPORT.md) · **Backend:** [docs/BACKEND.md](docs/BACKEND.md) · **Plan:** [docs/PLAN.md](docs/PLAN.md)
**Product docs:** [Architecture](docs/ARCHITECTURE.md) · [Decision record](docs/DECISIONS.md) · [Player complaints review & action plan](docs/PLAYER_COMPLAINTS_ACTION_PLAN.md) · [Research briefs](docs/research/README.md)

## Run it

```bash
cd ~/source/saber
npm install               # installs pg (+ pg-mem devDependency for local/tests)
npm start                 # node src/server.js → http://localhost:4173 — static app + custom backend APIs (in-process pg-mem)
# or with real PostgreSQL:
DATABASE_URL=postgresql://localhost:5432/saber PORT=4180 node src/server.js
```

- `src/server.js` is the Node (22+) static + API server serving `public/` only and mounting the custom backend:
  - `src/db.js` + `src/migrations/001_init.sql` — PostgreSQL schema/migrations via `pg` (users, sessions, OAuth transactions, daily results, runs, settings, suggestions, presets, tournaments, groups, group matches). `DATABASE_URL` points at Railway Postgres in production; without it, local dev/tests use the in-process PostgreSQL-compatible engine `pg-mem`.
  - `src/auth.js` — Google OAuth 2.0/OIDC (PKCE + state + nonce, server-side code exchange, RS256 JWKS verification) with opaque **HttpOnly cookie sessions** (tokens stored hashed; no tokens in JS/localStorage).
  - `src/sync.js` — transactional progress/scores/settings/presets/tournaments sync with deterministic merge rules.
  - `src/groups.js` — live group rooms with PostgreSQL-persisted room state and finished match score history.
  - `src/config.js` — runtime settings (`NODE_ENV`, `HOST`, `PORT`, `SITE_URL`, `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `COOKIE_SECURE`, `LOG_LEVEL`; see `.env.example`).
- **Auth/login:** the top bar always shows a labelled **Sign in / Entrar** entry point (or the signed-in initial avatar). With `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` configured it runs same-origin Google OAuth via the custom backend (`GET /api/auth/google/start` → callback → HttpOnly session cookie); without credentials the modal explains Google sign-in is not set up while local play continues. Account modal supports sign-out and account deletion. `GET /api/config` returns only `{ ok, authEnabled, provider: "google" }`; `GET /api/auth/me`, `POST /api/auth/logout`, `DELETE /api/auth/account`, `GET /api/auth/export`.
- **Progress/scores sync:** signed-in players merge local progress with the backend on boot/sign-in and after runs/settings/fun/repair/preset/tournament changes (`GET/POST /api/sync`, 64 KB cap); local `localStorage` remains the offline source of truth and a pre-merge backup is kept in `saber.v1.premerge`. Guest play stays local-only.
- **Suggestions:** `POST /api/suggestions` validates/rate-limits (30/10 min per IP, 8 KB body cap) and stores suggestions in PostgreSQL; signed-in sessions attach the user id server-side, guests store `NULL`. Local copy is kept in `localStorage`.
- **Live groups:** `POST /api/groups` + `GET /api/groups/:code` + join/start/answer/reveal/next in `src/groups.js`; `public/groups.js` is loaded after `app.js` and served from `public/`. Rooms persist to PostgreSQL (12 h inactivity TTL, max 40 players/room, 64 KB body cap) and completed session scores are snapshotted to `group_matches`. Create/join a room by 6-character code or `?group=CODE` link, play a host-paced synchronized 8-prompt session (Classic 4·2·2 or Naming 2·2·4), answer with estimate units, reveal and finish on the leaderboard with the points matrix.
- **Security/deploy:** strict self-only CSP (no third-party connect origins), security headers, gzip, no-store APIs, pathname-only structured JSON logs (never query strings/tokens/bodies), request timeouts, graceful shutdown. `Dockerfile` (`node:22-alpine`, `npm ci --omit=dev`, non-root, `EXPOSE 8080`, healthcheck), `railway.json` (Dockerfile builder, `/api/health` healthcheck, `ON_FAILURE` restart policy), `scripts/smoke.js` (`npm run smoke -- <baseUrl>`). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [docs/OPERATIONS.md](docs/OPERATIONS.md).
- **SEO:** `GET /`, `/index.html`, `/robots.txt` and `/sitemap.xml` are generated at runtime from `SITE_URL` (`src/seo.js`), including `?lang=es` Spanish metadata and JSON-LD for crawlers. Share image `public/og-image.png` is built from `assets/og-image.svg` (`npm run og:build`); static crawler fallbacks regenerate with `npm run seo:build`. See [docs/SEO.md](docs/SEO.md).
- **Brand & PWA:** the Saber logo mark is designed in VectorCraft (`assets/logo/saber-logo.vectorcraft`) and exported as SVG + full favicon/PWA icon set (`favicon.ico` 16/32/48, `favicon.svg`, 16/32 PNG, `apple-touch-icon.png` 180, `icons/icon-192/512/1024`, maskable 192/512). Installable (manifest, shortcuts `?start=daily|practice`), offline app shell (`public/sw.js`, network-first navigation with cached fallback, stale-while-revalidate static assets, `/api/health` offline JSON), install/update/offline UI (`public/pwa.js`). `npm run icons:build` regenerates the icon set. See [docs/PWA.md](docs/PWA.md).
- **Language switch:** top bar always shows segmented **EN | ES** with both codes and active language (`aria-pressed`), persists in `localStorage` and updates `<html lang>`.

Dev helpers: `?date=2026-12-31`, `?lang=es|en`, `?reset=1`, `?group=CODE`, `?ads=1|banner|native` (layout-only ad mock; default app is ad-free).

### Tests

```bash
npm install                   # installs pg + pg-mem
node scripts/check-syntax.js  # node --check over src/, public/, scripts/, tests/
node tests/logic.test.js      # pure logic + content integrity + presets + matcher v2 + i18n parity
node tests/features.test.js   # categories/presets, new scoring, game-mode engines, custom presets/tournaments, UI copy + schema
node tests/units.test.js      # number formats, unit conversions, estimate answer validation
node tests/server.test.js     # static server + config + /api/health + groups route wiring
node tests/groups.test.js     # live groups API: rooms/tokens, session flow, units, TTL/limits, logging
node tests/seo.test.js        # SEO meta/JSON-LD, SITE_URL injection, robots/sitemap, og-image
node tests/pwa.test.js        # manifest/icons, SW precache + offline strategies, PWA headers/UI wiring
node tests/questions.test.js  # question bank validator/compiler/generator/rework tests
node tests/auth.test.js       # client auth module: same-origin config/me/callback/logout, no token storage
node tests/backend.test.js    # PostgreSQL schema, ID-token verification, OAuth/session flow, sync merge rules, suggestions, group persistence
node tests/production.test.js # security headers/CSP, gzip/HEAD, caching, logs, shutdown, deploy config + smoke script
npm test                      # all suites above (node >= 22.13)
```

Scripts: `npm run check`, `test:logic`, `test:features`, `test:units`, `test:server`, `test:groups`, `test:seo`, `test:pwa`, `test:questions`, `test:auth`, `test:backend`, `test:production`, `smoke -- <baseUrl>`, `seo:build`, `og:build`, `icons:build`, `dev`. CI runs `npm ci` + `npm test` plus `npm run questions:validate -- --strict` and `npm run questions:rework -- --check --strict` on Node 22 (`.github/workflows/ci.yml`).

### Question pipeline

The runtime bank `public/questions.js` (plus `public/questions.json`) is compiled from the JSON source bank in `content/bank/`. Curated seeds generate reviewable drafts in `content/drafts/` that only ship after human review and promotion. The scalable sourced pipeline (`scripts/questions/pipeline/`) ingests registered primary/structured sources with licence checks, automated cross-checking, EN/ES parity and a human review queue for uncertain facts — see [docs/QUESTION_SOURCING_PIPELINE.md](docs/QUESTION_SOURCING_PIPELINE.md).

```bash
npm run questions:pipeline      # sourced sources → verified facts → balanced questions + review queue
npm run questions:pipeline:check# dry-run strict validation against committed snapshots
npm run questions:review-queue -- --list
npm run questions:validate      # schema, bilingual content, ids, balance + reports
npm run questions:build         # compile content/bank → public/questions.{js,json}
npm run questions:generate      # deterministic seed → draft generator + REVIEW.md
npm run questions:promote -- --id <draft-id> --reviewer "Name"
npm run questions:rework -- --check          # audit counts, spread, option balance, long items
npm run questions:rework -- --apply          # balance mc option positions / retire items + log
```

See [docs/QUESTIONS_PIPELINE.md](docs/QUESTIONS_PIPELINE.md).

### Estimate units & number formats

Convertible estimate questions (length, mass, time, volume, area, speed) show a unit selector beside the answer input, default to the canonical unit, and display a live `= …` conversion hint. Input accepts EN/ES separators and space grouping, suffixes (`1.5k`, `2,5 M`, `3 millones`, `2 billones`, `1,5 mil millones`), fractions/mixed numbers (`1 1/2`, `1½`) and scientific notation (`1.5 × 10^6`); answers store entered value + unit + canonical value. See [docs/ANSWER_UNITS.md](docs/ANSWER_UNITS.md).

The same units work in **live groups**: group estimate input has the unit selector + equivalent hint, `POST /api/groups/:code/answer` accepts optional `unitId`, server converts with `L.resolveMagnitudeGuess`, and reveal shows entered value + unit plus canonical equivalent.

### Live groups

Create a named room, share the **6-character code** or invite link (`?group=CODE`), and play a host-paced live session where everyone answers the same 8 prompts. Players authenticate with a secret bearer `playerId`; public room payloads only expose separate random `pubId`s and hide unrevealed answers/points.

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/groups` `{name, hostName, preset?}` | anyone | create room → `{code, playerId, group}` |
| `POST /api/groups/:code/join` `{name, playerId?}` | anyone | join or reconnect → `{code, playerId, group}` |
| `GET /api/groups/:code?pid=` | anyone | poll public state |
| `POST /api/groups/:code/start` `{playerId, preset?, rematch?}` | host | new session (fresh mix or same mix rematch) |
| `POST /api/groups/:code/answer` `{playerId, sessionId, qIndex, raw, unitId?}` | player | submit answer (server scores it) |
| `POST /api/groups/:code/reveal` `{playerId}` | host | reveal current question |
| `POST /api/groups/:code/next` `{playerId}` | host | next question or finish → leaderboard + score snapshot |
| `GET /api/health` | anyone | `{ok, app, version, uptime, groups, features:{auth,suggestions,groups,sync}, now}` |

`public/groups.js` polls every 1.5 s, morphs state in place via `window.SaberUI.morph`, delegates `data-g` events and talks to `app.js` through `window.SaberUI`. Rooms are persisted in PostgreSQL (`groups`) with a 12 h inactivity TTL refreshed by polling, max 40 players/room, 64 KB JSON body cap; completed sessions are recorded once in `group_matches`. Scoring is authoritative on the server with `public/logic.js` + `public/questions.js` (matcher v2 + estimate unit conversion).

## Existing features (kept working)

- **Daily mix** — 8 deterministic prompts from the local date; same for everyone; **Practice** random mix; **Blitz** 25 s/prompt timed practice; **Archive** replays the last 7 classic dailies without touching streak.
- **Dive Log** — deterministic launch simulation (~1,000 virtual players/day) weighted by curated difficulty and rarity tiers: percentile, score histogram, per-prompt stats and name-one answer frequencies; labelled simulated, with a threshold seam for live aggregates later.
- **Mix Lab** — Classic 4·2·2 vs Naming 2·2·4; streak counts once per day either way; stats per mix.
- **Challenge a friend** — `?ch=28&chdate=…&chmix=…&chitems=…&chn=…` links; same exact mix for daily, archive, practice and Blitz; win/lose/tie banner.
- **Streaks / repair / stats** — streak, best, days; streak repair via simulated rewarded ad; fun votes; local experiment stats + JSON export; simulated fair-monetisation shop and rewarded-ad hint flow.
- **Accounts & sync (optional)** — custom backend Google login + HttpOnly cookie sessions (`public/auth.js`, dependency-free; active when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are configured), account modal EN/ES (avatar, sign-out, delete account), `GET/POST /api/sync` progress/scores/settings/presets/tournaments merge, `GET /api/auth/export`, `POST /api/suggestions` stored in PostgreSQL. Without Google credentials auth stays disabled and the app is local-only with zero console errors.
- **PWA** — installable web app: `manifest.webmanifest`, VectorCraft logo + generated favicon/icon set, offline service worker (`public/sw.js` precaches app shell incl. `groups.js`, network-first navigation with cached `index.html` fallback, SWR static assets, `/api/health` offline JSON, network-only other APIs), unobtrusive light high-contrast update card (hidden during play/group sessions/modals; **Not now** snoozes 12 h; **Update now** applies + reloads once), install/iOS hint, offline pill, EN/ES copy. See [docs/PWA.md](docs/PWA.md).
- **Live groups** — see above.
- **Content** — 3,024 published bilingual prompts (2,076 single-choice · 136 multiple-correct · 530 numeric · 101 estimate · 66 sizing · 115 name-one) with aliases/synonyms and sources, compiled from `content/bank/`; 2,770 sourced and dual-source/corroboration verified via `scripts/questions/pipeline/` (246 uncertain facts held in the human review queue).

## Architecture (files)

```
public/                  static assets — the only directory the server exposes
  index.html             shell (SEO meta/OG/Twitter/JSON-LD, manifest link, #app root, cache-busted scripts)
  manifest.webmanifest   PWA manifest (name, icons, theme, shortcuts)
  sw.js                  service worker: precache app shell, offline fallback, SWR assets, /api/health fallback
  pwa.js                 PWA client: SW registration, unobtrusive update card, install pill/iOS hint, offline pill
  icons/ · favicon* · apple-touch-icon.png · og-image.png · robots.txt · sitemap.xml
  styles.css             design system (Fraunces @font-face, tokens, components, motion, responsive, PWA UI)
  i18n.js                EN/ES UI copy (window.SABER_I18N) — loaded before auth.js/app.js
  auth.js                custom-backend auth client (same-origin cookie session, Google start, callback cleanup, sign-out)
  questions.js / .json   GENERATED runtime content bank (EN/ES)
  logic.js               PURE logic: seeded mixes, number parsing, unit registry, scoring, matcher v2, share text, Dive Log simulation
  app.js                 solo game: state + morphing renderer + events (localStorage), sync outbox/merge, account modal, EN/ES switch, ?start shortcuts, groups CTA + window.SaberUI bridge
  groups.js              Groups & live sessions client (rooms, lobby, live session, reveal, leaderboard, polling, recent rooms)
  fonts/                 self-hosted Fraunces woff2
src/
  server.js              Node static + API server (static, SEO, /api/health, /api/config, /api/auth/*, /api/sync, /api/suggestions, /api/groups..., security headers/CSP, gzip, logs, graceful shutdown)
  db.js                  PostgreSQL (pg) pool/migrations wrapper + in-process pg-mem for local/tests
  migrations/001_init.sql  PostgreSQL schema (users, sessions, oauth_transactions, daily_results, runs, user_settings, question_suggestions, user_presets, tournaments, groups, group_matches)
  auth.js                Google OAuth/OIDC + PKCE/state/nonce, RS256 JWKS verification, opaque sessions, logout/account/export
  sync.js                progress/scores/settings/presets/tournaments validation + deterministic merge
  groups.js              live-groups API: PostgreSQL-persisted rooms (12 h TTL, max 40 players), bearer/public-id split, host session state machine, authoritative scoring, match score snapshots
  config.js              loadConfig(env) — NODE_ENV, HOST, PORT, SITE_URL, DATABASE_URL, GOOGLE_CLIENT_ID/SECRET, COOKIE_SECURE, LOG_LEVEL + getAuthConfig
  seo.js                 runtime SEO head injection, robots.txt, sitemap.xml
content/                 question pipeline sources (bank/, seeds/, drafts/, rework-log.json)
assets/                  source artwork (logo/saber-logo.vectorcraft, icon*.svg, og-image.svg)
scripts/
  check-syntax.js · smoke.js · build-seo.js · build-og.js · build-icons.js · questions/*
tests/                   logic · features · units · server · groups · seo · pwa · questions · auth · backend · production
docs/                    BACKEND.md · REPORT.md · PLAN.md · QUESTIONS_PIPELINE.md · ANSWER_UNITS.md · SEO.md · PWA.md · DEPLOYMENT.md · OPERATIONS.md · ADS_ASSESSMENT.md · WEB_VS_NATIVE.md · WORKTREES.md · ROADMAP.md · FEATURE_EXPANSION.md · ARCHITECTURE.md · DECISIONS.md · PLAYER_COMPLAINTS_ACTION_PLAN.md · research/

Dockerfile               node:22-alpine production image (npm ci --omit=dev for pg, non-root, EXPOSE 8080, HEALTHCHECK /api/health)
.dockerignore            excludes .git/node_modules/shots/.env*/content/docs/tests/assets/scripts from image context
railway.json             Railway config-as-code — DOCKERFILE builder, /api/health healthcheck, ON_FAILURE restart (3 retries)
.github/workflows/ci.yml CI — npm ci + npm test + strict question validation/rework on Node 22
.env.example             documented runtime env vars (DATABASE_URL, Google OAuth, etc.; no secrets)
```

URLs are unchanged: `public/index.html` is served at `/`, and `public/<file>` at `/<file>`. Root files such as `package.json`, `README.md` and `src/` are not served (404).

## Known limits (on purpose)

- Local-only state (localStorage) is the offline source of truth; signed-in sync merges runs/daily scores/settings/presets/tournaments to PostgreSQL. Device-specific counters (`metrics`, `adsToday`) stay local.
- Live groups rooms persist in PostgreSQL (12 h TTL) and finished match snapshots are retained in `group_matches`; rooms still expire after inactivity, with no accounts/kick/host-transfer/chat and ~1.5 s poll latency. Because room state is cached in-process, live groups currently require a single app replica; the in-memory suggestions rate limiter is also per instance.
- Curated name-one lists: missing valid answers score 0 → suggestion button + tappable suggestions mitigate; moderation of stored suggestions is out-of-band (status defaults `pending`).
- Facts and funny copy are curated for the PoC; verify sources before production.
- Two languages, 3,024 prompts; new kinds (`multi`, `numeric`, `sizing`) are solo/game-mode only in live rooms; rooms stay on Classic/Naming until room UI renders them.
- No sound/haptics; accessibility basics only (big targets, `focus-visible`, reduced-motion, aria-live root, localized labels).

## Product direction

See [docs/ROADMAP.md](docs/ROADMAP.md). Next up: enable live Google OAuth credentials, verify Postgres backups/restore drills, more content per language, real crowd distribution stats backed by the PostgreSQL store, and PWA polish.
