# Saber — daily knowledge mix + live groups

> **Feature expansion (Dec 31, 2026):** presets, categories, six question types and opt-in game modes.
> - **Question types:** single-choice trivia (`mc`), multiple-correct (`multi`), numeric free-entry with closeness feedback (`numeric` — population/factual recall lives in `geography`/`spain`, not a separate category), Fermi estimates (`magnitude`), Magnetoodle-style relative sizing slider (`sizing`) and name-one rarity (`rarity`).
> - **Presets** (8 prompts, 40 pts): General trivia, Geography trivia, Geography classic (Fermi + numeric + rarity), Full mix (all six types), Classic and Naming; plus a General/single-category picker that scopes any preset to one category (e.g. Classic + History).
> - **Game modes** (opt-in, hot-seat, practice-style so streaks stay untouched): Turn-based duel (Trivial Pursuit style categories/wedges), Golden Bullet (sudden-death pot sections) and Answer grid (claim tiles from prompts with many valid answers; valid keeps the turn, a miss passes it).
> - **Custom presets & tournaments:** create own 8-prompt recipes (categories + type counts) and single quick-run or multi-day tournaments locally; Supabase owner-only schema ready in `supabase/migrations/20261231000001_presets_tournaments.sql`.
> - **Content:** 122 published bilingual prompts (50 mc · 14 multi · 10 numeric · 24 magnitude · 8 sizing · 16 rarity), strict-validated. Full design/data model: [docs/FEATURE_EXPANSION.md](docs/FEATURE_EXPANSION.md). Tests: `tests/features.test.js` (`npm run test:features`).


A small, testable **web PoC** of the trivia concept picked from the 13-genre scan (`game-miner/studies/word-trivia/CONCEPTS.md`, concept #1) — mixing three formats in one 3-minute daily ritual, now with **live group sessions**:

| Format | Count/day | Reference feel | Scoring |
|---|---|---|---|
| **Trivia** (multiple choice) | 4 | Preguntados / Trivia Crack questions, without lives, duels or ad spam | +5 correct |
| **Estimate** (Fermi / magnitude) | 2 | Magnitudle-style daily estimation games | 0–5 by how close (within 1.15× = 5, 1.5× = 4, 2.5× = 3, 5× = 2, 10× = 1) |
| **Name one** (rarity) | 2 | Krillion / Pointless-style open prompts | 2–5 pts by answer rarity tier (common → deep cut) |

Max 40 points per day. Bilingual **EN / ES**, mobile-first, self-contained (self-hosted fonts, no external requests), **zero npm dependencies**, installable **PWA** with offline play.

**Live:** https://web-production-66af03c7.up.railway.app · **Final production report:** [docs/REPORT.md](docs/REPORT.md) · **Plan:** [docs/PLAN.md](docs/PLAN.md)

> **Branches / worktrees:** `main` (`~/source/saber`) includes the playable solo app **plus** live Groups & sessions in the shared `public/` + `src/` layout. The `groups` branch/worktree (`~/source/saber-groups`) was merged into `main` on 2026-12-30; see [docs/WORKTREES.md](docs/WORKTREES.md) for the worktree history and local preview commands.

## Run it

```bash
cd ~/source/saber
npm start                 # node src/server.js → http://localhost:4173 — static app + /api/health + /api/groups
# or: PORT=4180 node src/server.js   (any free port)
```

- `src/server.js` is a zero-dependency Node static + API server (built-ins only) serving `public/` only. It mounts the live-groups API from `src/groups.js` and keeps all production hardening: `src/config.js` runtime settings (`NODE_ENV`, `HOST`, `PORT`, `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `LOG_LEVEL`; see `.env.example`), security headers + CSP (auto-includes the configured Supabase origin), gzip, cache policy, structured JSON request logs (pathname only — never query tokens/bodies), request timeouts and graceful shutdown. Any static host can serve `public/` too, but live groups need the Node server for `/api/groups`.
- **Deploy (Docker + Railway):** `Dockerfile` (`node:22-alpine`, non-root, `EXPOSE 8080`, healthcheck), `.dockerignore`, `railway.json` (Dockerfile builder, `/api/health` healthcheck, `ON_FAILURE` restart policy) and `scripts/smoke.js` (`npm run smoke -- <baseUrl>`). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Railway setup, env matrix, custom domain/static hosts, rollback and scaling, and [docs/OPERATIONS.md](docs/OPERATIONS.md) for the runbook. **Live deployment:** Railway project `saber` / service `web` from `main` (Docker builder), domain https://web-production-66af03c7.up.railway.app, `SITE_URL` set to that domain. Run `npm run smoke -- https://web-production-66af03c7.up.railway.app` after deploys.

- **SEO:** `GET /`, `/index.html`, `/robots.txt` and `/sitemap.xml` are generated at runtime from `SITE_URL` (`src/seo.js`), including `?lang=es` Spanish metadata and JSON-LD for crawlers. The share image `public/og-image.png` is built from `assets/og-image.svg` (`npm run og:build`); static crawler fallbacks are regenerated with `npm run seo:build`. See [docs/SEO.md](docs/SEO.md).
- **Brand & PWA:** the Saber logo mark (custom vector `S`, persimmon slash and spark) is designed in VectorCraft (`assets/logo/saber-logo.vectorcraft`) and exported as SVG + full favicon/PWA icon set (`favicon.ico` 16/32/48, `favicon.svg`, 16/32 PNG, `apple-touch-icon.png` 180, `icons/icon-192/512/1024`, maskable 192/512). The app is installable (manifest, shortcut actions `?start=daily|practice`), works offline (`public/sw.js`: network-first navigation with cached app-shell fallback, stale-while-revalidate static assets, `/api/health` offline JSON) with install/update/offline UI (`public/pwa.js`, EN/ES). `npm run icons:build` regenerates the icon set from `assets/icon*.svg`. See [docs/PWA.md](docs/PWA.md).
- **Accounts & suggestions (optional, Supabase):** the top bar always shows a labelled **Sign in / Entrar** entry point (or the signed-in initial avatar) — when `SUPABASE_URL` + `SUPABASE_ANON_KEY` are set it runs Google login via Supabase Auth (PKCE, no SDK) with a session stored in localStorage; when auth is unconfigured the modal clearly explains that Google sign-in is not set up yet while local play continues. The account modal explains that local progress stays on device. `GET /api/config` exposes only the public anon key; `POST /api/suggestions` validates/rate-limits and relays suggestions to Supabase REST (202 local-only when unconfigured); suggestions are also kept in localStorage. `npm run supabase:provision` creates/reuses the `saber` project and writes `~/.config/saber/supabase.env` (mode 600). Without credentials the app stays local-only: no external requests, zero console errors, and no account is required. Schema/RLS, provisioning, Google OAuth setup and current quota blocker are documented in [docs/SUPABASE.md](docs/SUPABASE.md).
- **Language switch:** the top bar always shows a visible segmented **EN | ES** toggle with both language codes and the active language highlighted (`aria-pressed`), so the current language and the alternative are obvious on first visit, mobile and desktop. The choice persists in `localStorage` and updates `<html lang>` (including the PWA UI).
- **Live groups:** `POST /api/groups` + `GET /api/groups/:code` + join/start/answer/reveal/next in `src/groups.js`; `public/groups.js` is loaded after `app.js` and served from `public/`. Groups are in-memory on the server (12 h inactivity TTL, max 40 players/room, 64 KB body cap). Create/join a room by 6-character code or `?group=CODE` link, play a host-paced synchronized 8-prompt session (Classic 4·2·2 or Naming 2·2·4), answer with estimate units, reveal and finish on the leaderboard with the points matrix. The former `groups` branch is merged into `main`; see [docs/WORKTREES.md](docs/WORKTREES.md).


Dev helpers: `?date=2026-12-31` (another day's mix), `?lang=es|en` (also the Spanish alternate URL with server-rendered head metadata), `?reset=1` (wipe local state), `?group=CODE` (join a room; the app also adds it to the URL when you create/open one), `?ads=1|banner|native` (layout-only ad-slot mock on the result screen; the default app has no ads and makes no external requests).

### Tests

```bash
node scripts/check-syntax.js  # node --check over src/, public/, scripts/, tests/
node tests/logic.test.js      # pure logic + content integrity + presets + matcher v2 + i18n parity
node tests/features.test.js   # categories/presets, new scoring, game-mode engines, custom presets/tournaments, UI copy + migration
node tests/units.test.js      # number formats, unit conversions, estimate answer validation
node tests/server.test.js     # static server + /api/health + groups route wiring
node tests/groups.test.js     # live groups API: rooms/auth tokens, session flow, units, TTL/limits, logging
node tests/seo.test.js        # SEO meta/JSON-LD, SITE_URL injection, robots/sitemap, og-image
node tests/pwa.test.js        # manifest/icons, SW precache + offline strategies, PWA headers/UI wiring
node tests/questions.test.js  # question bank validator/compiler/generator/rework tests
node tests/auth.test.js       # client auth module: PKCE vector, callback, refresh, sign-out, mocks
node tests/supabase.test.js   # migration/config checks, provisioning script mocks, /api/config + /api/suggestions
node tests/production.test.js # security headers/CSP, gzip/HEAD, caching, logs, shutdown, deploy config + smoke script
npm test                      # syntax check + logic + units + server + groups + features + SEO + PWA + questions + auth + supabase + production suites
```

Scripts: `npm run check` (syntax only), `npm run test:logic`, `npm run test:features`, `npm run test:units`, `npm run test:server`, `npm run test:groups`, `npm run test:seo`, `npm run test:pwa`, `npm run test:questions`, `npm run test:auth`, `npm run test:supabase`, `npm run test:production`, `npm run smoke -- <baseUrl>` (live deployment smoke checks), `npm run supabase:provision` (`-- --dry-run` to preview Management API calls; see [docs/SUPABASE.md](docs/SUPABASE.md)), `npm run seo:build` (static `robots.txt`/`sitemap.xml` from `SITE_URL`), `npm run og:build` (share image via `rsvg-convert`), `npm run icons:build` (full favicon + PWA icon set + `favicon.ico` via `rsvg-convert`), `npm run dev` (same as `start`). `server.test.js`, `groups.test.js`, `seo.test.js`, `pwa.test.js`, `auth.test.js`, `supabase.test.js` and `production.test.js` need Node 18+ (global `fetch`, and `crypto.subtle` for the auth tests — pure-JS SHA-256 fallback is also tested). CI runs `npm test` plus `npm run questions:validate -- --strict` and `npm run questions:rework -- --check --strict` on Node 22 for pushes and pull requests to `main` (`.github/workflows/ci.yml`).


### Question pipeline

The runtime bank `public/questions.js` (plus `public/questions.json`) is compiled from the JSON source bank in `content/bank/`. Curated seeds generate reviewable drafts in `content/drafts/` that only ship after human review and promotion.

```bash
npm run questions:validate      # schema, bilingual content, ids, balance + reports
npm run questions:build         # compile content/bank → public/questions.{js,json}
npm run questions:generate      # deterministic seed → draft generator + REVIEW.md
npm run questions:promote -- --id <draft-id> --reviewer "Name"
npm run questions:rework -- --check          # audit counts, spread, option balance, long items
npm run questions:rework -- --apply          # balance mc option positions / retire items + log
```

See [docs/QUESTIONS_PIPELINE.md](docs/QUESTIONS_PIPELINE.md) for schemas, the review/fact-check policy and the full workflow.

### Estimate units & number formats

Convertible estimate questions (length, mass, time, volume, area, speed) show a unit selector beside the answer input, default to the question's canonical unit, and display a live `= …` conversion hint when another unit is picked. The input accepts EN/ES separators and space grouping, suffixes (`1.5k`, `2,5 M`, `3 millones`, `2 billones`, `1,5 mil millones`), fractions/mixed numbers (`1 1/2`, `1½`) and scientific notation (`1.5 × 10^6`); answers are stored with entered value + unit + canonical value, and feedback/Dive Log show both. Count-like estimates keep the static unit pill. See [docs/ANSWER_UNITS.md](docs/ANSWER_UNITS.md) for the unit table, grammar, UI behaviour and how to add dimensions to new questions.

The same units work in **live groups**: the group estimate input has the unit selector + equivalent hint, `POST /api/groups/:code/answer` accepts an optional `unitId` (omitted → item's canonical unit, so old payloads keep working), the server converts with `L.resolveMagnitudeGuess`, and reveal stores/shows the entered value + unit (plus the canonical equivalent) before scoring in canonical units.

### Live groups

Create a named room, share the **6-character code** or invite link (`?group=CODE`), and play a host-paced live session where everyone answers the same 8 prompts from the 90-prompt bank. Players authenticate with a secret bearer `playerId`; public room payloads only expose separate random `pubId`s and hide unrevealed answers/points.

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/groups` `{name, hostName, preset?}` | anyone | create room → `{code, playerId, group}` |
| `POST /api/groups/:code/join` `{name, playerId?}` | anyone | join or reconnect → `{code, playerId, group}` |
| `GET /api/groups/:code?pid=` | anyone | poll public state (no unrevealed answers/points) |
| `POST /api/groups/:code/start` `{playerId, preset?, rematch?}` | host | new session (fresh mix or same mix for rematch) |
| `POST /api/groups/:code/answer` `{playerId, sessionId, qIndex, raw, unitId?}` | player | submit one answer (server scores it) |
| `POST /api/groups/:code/reveal` `{playerId}` | host | reveal current question for everyone |
| `POST /api/groups/:code/next` `{playerId}` | host | next question, or finish → final leaderboard |
| `GET /api/health` | anyone | `{ok, app, version, uptime, groups, features:{auth,suggestions,groups}, now}` |

`public/groups.js` polls every 1.5 s (no WebSocket dependency), morphs state updates in place via `window.SaberUI.morph` (no re-animation/focus/scroll reset on same-view polls), delegates its own `data-g` events and talks to `app.js` through `window.SaberUI`. Rooms live in **in-memory** maps in `src/groups.js` (12 h inactivity TTL refreshed by polling, max 40 players/room, 64 KB JSON body cap, graceful shutdown stops the sweeper). Scoring is authoritative on the server with `public/logic.js` + `public/questions.js` (matcher v2 + estimate unit conversion). Tradeoffs: rooms reset on server restart, no accounts/kick/host-transfer/chat, host-paced with ~1.5 s poll latency.

## Follow-up pass (Dec 30, 2026)

### 1. Smooth rendering — odd re-renders/flicker fixed
- **Cause found live (Playwright, 390×844) + in code:** `render()` replaced the whole `#app` with `innerHTML` on every state change, and every entrance animation was unconditional (`#app > *`, `.opt`, `.fb`, `.score-ring`, …). So hint reveal, a validation error while typing, a fun vote, or a language switch replayed the card/option/topbar animations and rebuilt the DOM. The simulated rewarded-ad modal was also rebuilt from scratch every second of its countdown, replaying its fade/slide each tick. (On the `groups` branch, the 1.5 s poll repainted the entire room on any state change, so another player joining/answering replayed every animation too.)
- **Fix:** `app.js` now morphs the existing DOM in place (`paintApp` + `morphChildren`) and only touches changed nodes — inputs keep focus/value/selection, scroll stays put, and running animations don't restart. CSS entrance animations are scoped to `#app.enter` (real screen/question transitions) and `#app.answered` (the answer→feedback step); the topbar no longer re-enters on every question. The ad countdown updates only its number/button text. `formError` stores an i18n key so language switches re-translate it.
- **Verified at 390×844:** hint flow → only 15 changed nodes, 0 app animations (was 52 nodes / 8 animations); invalid estimate → 0 animations, value + focus preserved (was 8 animations / 94 nodes); answer → only feedback badge/box animate; next question → only question area animates; language switch + fun vote → 0 animations / 0 DOM replacements; modal countdown → one fade/slide total. Zero console errors.

### 2. Copy & spelling pass 2 (EN + ES)
Reviewed every UI string (`i18n.js`), the content bank (`questions.js`), share copy (`logic.js`) and `index.html`; fixed grammar, literal translations, facts and consistency:
- ES: natural Spain phrasing (“De media…”, “lo bordas”, “Ni idea — pasar”, “Tu estimación”, “Esta vez no”, “¿Mantienes tu racha… con un anuncio demo?”, “la comunidad” instead of literal “la multitud”, “Respuestas más repetidas”, “comodines para no perder la racha”, “Ya hay una sesión en vivo activa…”), unified “pregunta” (not “reto/prompt”), mode name “Nombra uno”.
- EN/ES facts & clarity: “6-character code” (codes can contain digits, not just letters), trivia categories no longer claim “six” (13 categories exist), “Who directed Pulp Fiction?” instead of the ambiguous “behind the camera”, clearer egg etymology, “how many Earths would it take to match it?”, Spain title *Mi amigo el gigante* for *The BFG* (old title kept as alias), “Only for the demo” etc.
- Share text ES mid-tier quip rewritten; “Monetisation demo” → “Shop & ads demo” / “Demo de tienda y anuncios”; tie → “¡Empate!”; fun yes → “👍 Guay”.
- Existing content-integrity, matcher and i18n parity tests still pass (216 solo keys EN/ES).

### 3. Ads assessment + flag-gated layout mock
See [docs/ADS_ASSESSMENT.md](docs/ADS_ASSESSMENT.md) for the full assessment (formats, placements, page-weight/privacy impact, web/PWA vs packaged app, rollout + kill criteria). Short version: keep the default ad-free; best first formats are opt-in rewarded video (hint/streak repair) and a height-reserved banner at the bottom of the result screen; direct-sold “sponsored question” cards are the best brand fit; avoid interstitials and never interrupt a question/Blitz; real ad SDKs add 150–500 KB+ JS + consent/tracking obligations.

Layout-only mock (no network, no SDK) is available for judging on the result screen:
- `?ads=1` — both slots · `?ads=banner` — banner between rounds · `?ads=native` — sponsored question card. Omit the flag for the normal ad-free experience.
- Strings are in `i18n.js` (`adSlot*`), styles in `styles.css` (`.ad-slot*`), markup in `renderResult()` (`app.js`).

### 3b. User feedback pass (Dec 30, 2026 — PRs #16–#17, live verified)

- **Sign-in entry point (PR #16):** top bar always shows a labelled `Sign in` / `Entrar` pill (or the signed-in avatar). With Supabase configured it opens the Google PKCE flow; on the currently unconfigured live server it opens a clear modal explaining that Google sign-in is not set up yet (button disabled, "coming soon" badge) and that local play/progress stays available — verified end-to-end against a local mock Supabase server (authorize → callback → signed-in avatar).
- **Language switch (PR #16):** replaced the single-letter toggle with a visible `EN | ES` segmented control showing both languages and highlighting the active one (`aria-pressed`, titles/labels), responsive to 320px. Verified live at 390×844: ES active on `?lang=es`, tap EN switches copy/`<html lang>`/PWA UI, tap ES switches back.
- **Spain Spanish copy review (PR #17):** reviewed all user-facing Spanish across `i18n.js` (UI, buttons, feedback, validation/auth errors), share text + percent formatting (`13 %`, `5,2 %`), the 90-prompt question bank (50 trivia / 24 estimates / 16 name-one), SEO metadata/FAQ/JSON-LD for `?lang=es`, and the offline fallback page. Replaced literal `mezcla`/`Mix Lab`/`Dive Log`/`experimento` wording with natural Spain terms (`ronda`, `Elige tu receta`, `Análisis de la ronda`), fixed singular `Racha de 1 día`, DGT-style `señal de STOP (R-2)`, Spain sports/film titles, `teremín`, and agreement/wording issues.
- **Verification:** `npm test` all green; strict question validation + rework audit clean; live Railway deploy `f7152de` (PR #17 merge) smoke 10/10; live Chromium 390×844 (ES/EN home, sign-in modal, daily mix question + updated Spain options) zero console errors, no horizontal overflow. `groups` branch left separate at that time (not merged into `main` and not deployed); later merged and deployed in PR #19.

### 4. Web/PWA vs packaged app vs rebuild
See [docs/WEB_VS_NATIVE.md](docs/WEB_VS_NATIVE.md). Recommendation: **stay web-first (PWA)** and, when store distribution/rewarded ads/IAP justify it, wrap the same code with **Capacitor** (AdMob + Play Billing); do **not** rebuild in a game engine/native stack. The app is ~180 KB of dependency-free code + ~280 KB self-hosted fonts, DOM/CSS is ideal, share/challenge links are URL-native, and groups already use a plain same-origin JSON API.

## Existing features (kept working)
- **Daily mix** — 8 deterministic prompts from the local date; same for everyone; **Practice** random mix; **Blitz** 25 s/prompt timed practice; **Archive** replays the last 7 classic dailies without touching the streak.
- **Dive Log** — simulated crowd percentile (floored so ties never read 100%), score histogram, per-prompt crowd stats and name-one answer distributions; labelled simulated.
- **Mix Lab** — Classic 4·2·2 vs Naming 2·2·4; streak counts once per day either way; stats per mix.
- **Challenge a friend** — `?ch=28&chdate=…&chmix=…&chitems=…&chn=…` links; same exact mix for daily, archive, practice and Blitz (prompt ids encoded in the link, old links still fall back to the daily mix), win/lose/tie banner; copy falls back to a visible-link modal if the clipboard is blocked.
- **Streaks / repair / stats** — streak, best, days; streak repair via simulated rewarded ad; fun votes; local experiment stats + JSON export; simulated fair-monetisation shop and rewarded-ad hint flow.
- **Accounts & suggestions (optional)** — Google login through Supabase Auth with PKCE (`public/auth.js`, zero dependencies; active when `SUPABASE_URL` + `SUPABASE_ANON_KEY` are configured): always-visible sign-in entry point + account modal in EN/ES (signed-in avatar, session persistence/auto-refresh/sign-out, "progress stays on device" note, callback error handling; unconfigured servers show a clear "coming soon" modal with the Google button disabled). Suggestions keep the local copy and fire a best-effort `POST /api/suggestions` (validated, 8 KB limit, 30/10 min per-IP rate limit, verified bearer token → `user_id`, 202 local-only fallback). SQL migration for `profiles` + `question_suggestions` with RLS and new-user trigger, provisioning script, and full setup docs in [docs/SUPABASE.md](docs/SUPABASE.md). The live project is currently blocked by Supabase's 2/2 free-plan limit; until then the sign-in modal explains that Google sign-in is coming soon.
- **PWA** — installable web app: `manifest.webmanifest` (standalone, cream theme, 192/512/maskable 192+512/1024 icons, "Play today's mix"/"Free practice" shortcuts), VectorCraft logo + generated favicon/icon set from `assets/icon*.svg`, offline service worker (`public/sw.js` v6 precaches the app shell incl. `groups.js`, network-first navigation with cached `index.html` fallback incl. `?lang=es`, stale-while-revalidate static assets, `/api/health` offline JSON `{ok:false, offline:true}`, network-only other APIs incl. `/api/groups`), in-app update bar (Update/Later → `SKIP_WAITING` + single reload), install pill/`beforeinstallprompt` + iOS Share hint, offline pill, EN/ES copy. See [docs/PWA.md](docs/PWA.md).
- **Live groups** — create/join a room by 6-character code or `?group=CODE` link, host-paced synchronized 8-prompt sessions (Classic 4·2·2 or Naming 2·2·4 from the full 90-prompt bank), answer lock-in with unit selector on convertible estimates, reveal with every player's answer + points (matcher v2, target `matched` name, entered unit/value), final leaderboard with points matrix, Play again (same mix) / New mix, share result, recent groups per device, reconnect banner + friendly server-unreachable state. API/server logic in `src/groups.js`; client in `public/groups.js`; EN/ES strings + styles included.
- **Content** — 122 published bilingual prompts: 50 trivia · 14 multiple-correct · 10 numeric · 24 estimate · 8 sizing · 16 name-one (with curated answer lists, aliases/synonyms and sources), compiled from `content/bank/` via the question pipeline.

## Architecture (files)

```
public/                  static assets — the only directory the server exposes
  index.html             shell (SEO meta/OG/Twitter/JSON-LD, manifest link, one #app root, cache-busted script tags)
  manifest.webmanifest   PWA manifest (name, icons, theme, shortcuts)
  sw.js                  service worker: precache app shell, offline navigation fallback, SWR assets, /api/health fallback
  pwa.js                 PWA client: SW registration, update bar, install pill/iOS hint, offline pill (#pwa-ui outside #app)
  icons/                 PWA icons: icon-192.png · icon-512.png · icon-1024.png · icon-maskable-192.png · icon-maskable-512.png
  favicon.ico · favicon.svg · favicon-16.png · favicon-32.png · favicon-48.png · apple-touch-icon.png   favicons
  og-image.png           1200×630 share preview (generated from assets/og-image.svg)
  robots.txt · sitemap.xml   static fallback crawler files (generated by scripts/build-seo.js)
  styles.css             design system v4 (Fraunces @font-face, tokens, components, motion, responsive, ad-slot mock, PWA UI)
  i18n.js                EN/ES UI copy (window.SABER_I18N) — loaded before auth.js/app.js
  auth.js                Supabase Auth client (PKCE Google login, session/refresh/sign-out, window.SaberAuth + CommonJS factory)
  questions.js           GENERATED runtime content bank (EN/ES) — SABER_DATA (from content/bank)
  questions.json         GENERATED published runtime data as JSON (same content as questions.js)
  logic.js               PURE logic: seeded mixes, number parsing, unit registry/conversions, Fermi scoring, matcher v2, share text, Dive Log simulation
  app.js                 solo game: state + morphing renderer + events (localStorage), sign-in pill/account modal, EN/ES switch, suggestions API fire-and-forget, ?start=daily|practice shortcuts, groups CTA + window.SaberUI bridge
  groups.js              Groups & live sessions client (rooms, lobby, live session with estimate units, reveal, leaderboard, polling, recent rooms) — loaded after app.js
  fonts/                 self-hosted Fraunces woff2 (latin + latin-ext, regular + italic)
supabase/
  config.toml            Supabase CLI config (project_id "saber", API/DB/Auth + local Google provider section)
  migrations/            SQL migrations (20261230000001_saber_init.sql: profiles, question_suggestions, RLS, triggers, indexes)
src/
  server.js              zero-dependency Node static + API server (serves public/ only, + /api/health, /api/config, /api/suggestions, mounts /api/groups..., SEO head injection, robots/sitemap, PWA MIME/cache headers, security headers/CSP, gzip, structured logs, graceful shutdown, startServer helper)
  groups.js              live-groups API module: in-memory rooms (12 h TTL, max 40 players), bearer-token/public-id split, host-paced session state machine, authoritative scoring with matcher v2 + estimate units
  config.js              loadConfig(env) — NODE_ENV, HOST (0.0.0.0 in production), PORT (defensive parse), SITE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, LOG_LEVEL + getSupabaseConfig public-only helper
content/                 question pipeline sources (see content/README.md)
  bank/                  mc.json · multi.json · numeric.json · magnitude.json · sizing.json · rarity.json — source of truth (122 published items + metadata)
  seeds/                 bilingual fact seeds for the draft generator
  drafts/                generated unpublished drafts + REVIEW.md checklist
  rework-log.json        append-only rework/retire log
assets/                  source artwork: logo/saber-logo.vectorcraft (VectorCraft master), icon.svg, icon-maskable.svg, og-image.svg
scripts/
  check-syntax.js        zero-dependency node --check over src/, public/, scripts/, tests/
  smoke.js               live smoke checks for a deployed URL (`npm run smoke -- <baseUrl>`)
  supabase/provision.js  Management API provisioning (create/reuse "saber", poll ACTIVE_HEALTHY, write ~/.config/saber/supabase.env 0600; --dry-run)
  questions/             lib.js · validate.js · build.js · generate.js · promote.js · rework.js
  build-seo.js           generates static public/robots.txt + public/sitemap.xml from SITE_URL
  build-og.js            renders assets/og-image.svg → public/og-image.png via rsvg-convert
  build-icons.js         renders assets/icon*.svg → public/icons/*.png via rsvg-convert + validates PNG IHDR
tests/                   logic.test.js · features.test.js · units.test.js · server.test.js · groups.test.js · seo.test.js · pwa.test.js · questions.test.js · auth.test.js · supabase.test.js · production.test.js
docs/                    REPORT.md · PLAN.md · QUESTIONS_PIPELINE.md · ANSWER_UNITS.md · SEO.md · PWA.md · SUPABASE.md · DEPLOYMENT.md · OPERATIONS.md · ADS_ASSESSMENT.md · WEB_VS_NATIVE.md · WORKTREES.md · ROADMAP.md

Dockerfile               node:22-alpine production image (non-root, EXPOSE 8080, HEALTHCHECK /api/health, no install step)
.dockerignore            excludes .git/node_modules/shots/.env*/content/docs/tests/assets/supabase/scripts from image context
railway.json             Railway config-as-code — DOCKERFILE builder, /api/health healthcheck, ON_FAILURE restart (3 retries)
.github/workflows/ci.yml CI — npm test + strict question validation/rework on Node 22 for push/PR to main (no install step)
.env.example             documented runtime env vars (NODE_ENV, HOST, PORT, SITE_URL, LOG_LEVEL, SUPABASE_URL/ANON_KEY; no secrets)
```

URLs are unchanged: `public/index.html` is served at `/`, and `public/<file>` at `/<file>` (for example `/app.js`, `/logic.js`, `/fonts/...`). Root files such as `package.json`, `README.md` and `src/` are not served (404).

Groups live in `public/groups.js` + `src/groups.js` on `main` (merged from the `groups` branch and deployed to Railway).


## Known PoC limits (on purpose)
- Local-only state (localStorage). ~~No service worker/offline cache yet~~ **Resolved (Goal 4 PWA):** the app shell, fonts, icons and all prompts (plus `groups.js`) are precached by `public/sw.js` after one online visit, so Saber installs as a standalone PWA and plays offline; only `/api/health`, `/api/groups` and other `/api/*` endpoints stay network-only (see [docs/PWA.md](docs/PWA.md)). Optional Supabase accounts (Goal 6) add Google sign-in and server-side suggestions, but game progress stays device-local; the live Supabase project + Google OAuth credentials are still pending the quota/credential unblock documented in [docs/SUPABASE.md](docs/SUPABASE.md).
- **Live groups are in-memory** on the Node server (they disappear on restart), have no accounts/auth beyond the host bearer token, no server-side leave/kick/host reassignment, no chat, and no per-question timer (the host paces); polling gives ~1.5 s worst-case latency. A production version would swap the store for SQLite/Postgres/Redis and add accounts/push/reconnect presence.
- Curated name-one lists: missing valid answers still score 0 → the suggestion button + tappable “Did you mean” + “Suggest this answer” mitigate it; production needs a validation/rarity pipeline. Partial tokens like `castilla` that match two communities resolve to the first list entry — deterministic, but ambiguous.
- Facts and funny copy are curated for the PoC; verify sources before production.
- Two languages, 122 prompts; daily mixes draw from the whole bank (full coverage within ~4 months of daily draws, ~2 weeks for estimates/name-one). New kinds (`multi`, `numeric`, `sizing`) are solo/game-mode only in live rooms; rooms stay on Classic/Naming until the room UI renders them.
- No sound/haptics; accessibility basics only (big targets, `focus-visible`, reduced-motion, aria-live root, localized labels). The bright persimmon primary buttons are still below 4.5:1 white-text contrast on their top gradient stop.

## Product direction

See [docs/ROADMAP.md](docs/ROADMAP.md) for the evidence-based backlog. v4 shipped matcher v2, the copy passes and design v4; `main` now carries the live groups work alongside all main features (90-prompt bank, units, SEO, PWA, auth, production hardening). Next up: persistence/accounts and real (non-simulated) crowd data, more content per language, and PWA polish.

