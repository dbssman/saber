# Saber — product architecture

**Status:** current-state reference, 2026-12-31 · **Code baseline:** `main` @ `f06d69a` (v1.5.0)
**Companions:** [`DECISIONS.md`](DECISIONS.md) (why these choices were made) ·
[`PLAYER_COMPLAINTS_ACTION_PLAN.md`](PLAYER_COMPLAINTS_ACTION_PLAN.md) (what to fix next) ·
[`BACKEND.md`](BACKEND.md) · [`QUESTIONS_PIPELINE.md`](QUESTIONS_PIPELINE.md) · [`PWA.md`](PWA.md) · [`DEPLOYMENT.md`](DEPLOYMENT.md)

Saber is a bilingual **EN/ES daily knowledge game**: one deterministic 8-prompt
daily mix, practice/Blitz/archive modes, live group rooms, optional Google accounts
with progress sync, and a compiled question pipeline — delivered as a
dependency-free PWA on a Node 22 + PostgreSQL backend hosted on Railway.

---

## 1. Product in one view

### 1.1 Core loop

```mermaid
flowchart LR
  Home["Home<br/>preset + category picker"] --> Play["Round of 8 prompts<br/>untimed daily / practice / Blitz"]
  Play --> Reveal["Reveal per prompt<br/>answer, explanation, points"]
  Reveal --> Result["Result 0-40<br/>share, challenge, stats"]
  Result --> Share["Share / challenge link"]
  Result --> Dive["Dive Log<br/>simulated percentiles + shares"]
  Result --> Extra["Practice / Blitz / Archive<br/>hot-seat game modes"]
  Result --> Groups["Live groups<br/>6-char code / invite link"]
  Result --> Sync["Optional Google sign-in<br/>progress + scores sync"]
  Home --> Groups
  Share --> Friend["Friend plays the same mix"]
  Groups --> Leaderboard["Host-paced session<br/>server scoring → leaderboard"]
```

### 1.2 Invariants

- **8 prompts × 5 points = 40** (`DAILY_MAX_POINTS`); enforced in client logic, sync
  validation and PostgreSQL `CHECK` constraints.
- **Local-first**: `localStorage` is the offline source of truth; accounts and sync
  are optional and additive.
- **Bilingual EN/ES** (Spain Spanish, `es-ES` formatting) with 469/469 i18n key parity
  and bilingual content in both runtime and source bank.
- **No timer by default**; Blitz is an opt-in 25 s/prompt practice mode.
- **Six question kinds**, orthogonal to the 13 topic categories: `mc`, `multi`,
  `numeric`, `magnitude`, `sizing`, `rarity`.
- **Dependency-free frontend**; the Node backend's only runtime dependency is `pg`.
- **Strict self-only CSP**; no third-party scripts or connect origins.

### 1.3 Question kinds and scoring

| Bank kind | UI aliases | Interaction | Max points | Scoring rule |
|---|---|---|---|---|
| `mc` | trivia / single choice | Pick 1 of 4 | 5 | Exact option: +5, else 0 |
| `multi` | multiple correct | Pick all correct (2–3 of 4) | 5 | Exact set: +5, else 0 |
| `numeric` | numeric recall | Free numeric entry with number grammar | 5 | Relative error ≤2% 5 · ≤10% 4 · ≤25% 3 · ≤50% 2 · ≤100% 1 · else 0 |
| `magnitude` | Fermi estimate | Free numeric entry + convertible units | 5 | Factor ≤1.15× 5 · ≤1.5× 4 · ≤2.5× 3 · ≤5× 2 · ≤10× 1 · else 0 (symmetric) |
| `sizing` | relative size | Log-scale slider + live `×` readout | 5 | Reuses magnitude factor bands (currently seeded at geometric mean — see action A4) |
| `rarity` | name one | Open text, curated answer tiers | 2–5 | Tier 2→2 pts · 3→3 · 4→4 · 5→5; aliases/synonyms + matcher v2 |

### 1.4 Presets, categories and modes

- **Presets are category-agnostic 8-prompt recipes**: `classic` (4 mc · 2 mag · 2
  rarity), `full` (2 mc · 1 multi · 1 numeric · 1 mag · 1 sizing · 2 rarity), `general`
  "Trivia only" (4 mc · 4 multi), `naming` (2 mc · 2 mag · 4 rarity); legacy
  `geo-trivia` / `geo-classic` resolve and migrate to preset + `geography` category.
- **Categories** (13): `geography, science, history, spain, world, space, biology,
  film, music, sport, landmark, time, everyday`; picker narrows any preset.
- **Modes**: daily, practice, Blitz (25 s, random practice mix), archive (last 7
  classic dailies, streak-safe), challenge links, custom 8-prompt presets, 1–14-day
  tournaments, and opt-in hot-seat modes (turn duel, Golden Bullet, answer grid).
- **Live groups**: host-paced 8-prompt sessions (Classic/Naming) with server scoring.

---

## 2. System architecture

### 2.1 Context: users, edge, external identity, data

```mermaid
flowchart TB
  subgraph Players["Players"]
    Solo["Solo player<br/>mobile / desktop browser"]
    Group["Group players + host<br/>room code or invite link"]
  end

  subgraph Railway["Railway project: saber"]
    direction TB
    Web["Web service<br/>Docker image: Node 22 src/server.js<br/>public/ static app + /api/*"]
    PG[("PostgreSQL service<br/>private postgres.railway.internal")]
  end

  Google["Google Identity<br/>OAuth 2.0 / OIDC"]
  Repo["GitHub dbssman/saber<br/>main + GitHub Actions CI"]
  Build["Railway Docker build<br/>Dockerfile via railway.json"]

  Solo -->|"HTTPS same-origin"| Web
  Group -->|"HTTPS same-origin"| Web
  Web -->|"pg Pool max 10"| PG
  Web -->|"server-side code exchange + JWKS"| Google
  Repo -->|"push to main: CI, auto-deploy"| Build
  Build -->|"container deploy"| Web
```

### 2.2 Containers and runtime modules

```mermaid
flowchart LR
  subgraph Browser["Browser / installed PWA"]
    direction TB
    Shell["index.html + styles.css<br/>DOM shell, SEO fallback"]
    subgraph Scripts["Classic scripts in load order"]
      Q["questions.js<br/>window.SABER_DATA"]
      L["logic.js<br/>SaberLogic pure engine"]
      I["i18n.js<br/>SABER_I18N EN/ES"]
      A["auth.js<br/>SaberAuth"]
      APP["app.js<br/>SaberUI solo state + render"]
      G["groups.js<br/>SaberGroups live rooms"]
      P["pwa.js<br/>SW registration, update, install, offline"]
    end
    SW["sw.js v11<br/>precache app shell, SWR static, network-first nav"]
    subgraph LS["localStorage — offline source of truth"]
      K1["saber.v1<br/>progress, dailyResults, presets, tournaments"]
      K2["saber.v1.premerge<br/>one-time pre-sync backup"]
      K3["saber.suggestions.v1"]
      K4["saber.groups.v1<br/>room codes + playerId credentials"]
      K5["saber.pwa.*"]
    end
  end

  subgraph Server["Node 22 server — src/server.js"]
    direction TB
    H["HTTP pipeline<br/>security headers, CSP, gzip, logs, timeouts"]
    ST["Static server<br/>public/ only + runtime SEO"]
    CFG["config.js<br/>env + auth-enabled gate"]
    AU["auth.js<br/>OAuth/OIDC + sessions"]
    SY["sync.js<br/>validation + deterministic merge"]
    GR["groups.js<br/>rooms + state machine + scoring"]
    SE["seo.js<br/>meta, robots.txt, sitemap.xml"]
    DB["db.js<br/>pg Pool + migrations; pg-mem fallback"]
  end

  PG[("PostgreSQL<br/>11 app tables + schema_migrations")]

  Browser -->|"same-origin HTTPS"| H
  H --> ST
  H --> AU
  H --> SY
  H --> GR
  ST --> SE
  AU --> DB
  SY --> DB
  GR --> DB
  DB --> PG
  A -.->|"/api/auth/*"| H
  APP -.->|"sync + suggestions"| H
  G -.->|"poll /api/groups/* every 1.5 s"| H
  GR -.->|"require public/logic.js + questions.js"| L
```

### 2.3 Module responsibilities

| Layer | Module | Responsibility |
|---|---|---|
| Client | `public/questions.js` / `.json` | Generated runtime bank: `{version, mc, multi, numeric, magnitude, sizing, rarity}` (254 items) |
| Client | `public/logic.js` (`window.SaberLogic`) | Pure game engine: seeded mixes, presets/categories, number parser, units, scoring, matcher v2, game-mode engines, share text, simulated Dive Log |
| Client | `public/i18n.js` (`window.SABER_I18N`) | 469 EN/ES UI strings, loaded before auth/app |
| Client | `public/auth.js` (`window.SaberAuth`) | Same-origin cookie auth client: config/me, Google start, callback cleanup, logout; no token storage |
| Client | `public/app.js` (`window.SaberUI`) | Solo state machine, localStorage persistence, DOM morph renderer, events, sync push, account modal, EN/ES switch, `SaberUI` bridge for groups |
| Client | `public/groups.js` (`window.SaberGroups`) | Room creation/join, lobby, live session polling (1.5 s), reveal, leaderboard, recent rooms |
| Client | `public/pwa.js` | SW registration, update card, install/iOS hint, offline pill |
| Client | `public/sw.js` | Service worker v11: app-shell precache, offline fallback, SWR static assets, `/api/health` offline JSON |
| Server | `src/server.js` | HTTP server: static files (public only), runtime SEO, API routing, security headers/CSP, gzip, JSON logs, body caps, graceful shutdown |
| Server | `src/config.js` | `loadConfig(env)` and `getAuthConfig` (NODE_ENV, HOST, PORT, SITE_URL, DATABASE_URL, Google creds, COOKIE_SECURE, LOG_LEVEL) |
| Server | `src/auth.js` | Google OAuth 2.0 Authorization Code + PKCE/state/nonce, server-side exchange, RS256 JWKS verification, opaque hashed sessions, account delete/export |
| Server | `src/sync.js` | Sync payload validation, caps, deterministic merge over daily results/runs/settings/presets/tournaments |
| Server | `src/groups.js` | Live-room API: Postgres-backed rooms (12 h TTL, 40 players), secret `playerId` / public `pubId`, host state machine, authoritative scoring, `group_matches` snapshots |
| Server | `src/db.js` + `src/migrations/001_init.sql` | `pg` pool, transactional migration runner (`schema_migrations`), pg-mem fallback for local/tests |
| Server | `src/seo.js` | Runtime head injection at `SITE_URL`, `?lang=es` metadata, JSON-LD, `robots.txt`, `sitemap.xml` |
| Content | `content/` + `scripts/questions/*` | Seeds → drafts → human review/promotion → bank → validate/rework/build → runtime bank |

---

## 3. Client and PWA

### 3.1 Boot and load order

`public/index.html` loads, at the end of `<body>`, cache-busted classic scripts
(`?v=21`) in order: `questions.js` → `logic.js` → `i18n.js` → `auth.js` → `app.js`
→ `groups.js` → `pwa.js`. There is no bundler or module system; every file attaches
to a global (`SABER_DATA`, `SaberLogic`, `SABER_I18N`, `SaberAuth`, `SaberUI`,
`SaberGroups`). The page renders the home view immediately; `/api/config` is fetched
non-blocking so auth stays optional and disabled gracefully when credentials are absent.

**Views** (`body[data-view]`): home, play, result, divelog, stats, groups. `app.js`
keeps state `S` in `localStorage` (`saber.v1`) and paints via a custom DOM-morph
`paintApp` that preserves focus/scroll/selection; `groups.js` morphs live room views
the same way. URL helpers: `?date=YYYY-MM-DD`, `?lang=en|es`, `?reset=1` (clears
`saber.v1`), `?group=CODE`, `?ads=1|banner|native` (layout mock), `?ch=…` challenge,
`?start=daily|practice`.

### 3.2 Browser storage

| Key | Contents |
|---|---|
| `saber.v1` | Language, mix/category, custom presets, tournaments, streak/best/days, today's run, `dailyResults` (marks/items/answers/fun/repair), settings timestamp, `adsToday`, history (max 80), metrics, deletion tombstones |
| `saber.v1.premerge` | One-time snapshot before the first remote sync merge, if absent |
| `saber.suggestions.v1` | Local copy of rarity suggestions |
| `saber.groups.v1` | Recent rooms: code → `{pid, name, groupName, at}`; `pid` is a bearer credential |
| `saber.pwa.installDismissed`, `saber.pwa.updateSnoozedUntil` | PWA UI flags |
| `saber.auth.v1`, `saber.auth.pkce.v1` | Legacy keys removed on load; no tokens are ever stored |

### 3.3 PWA and offline behaviour

- **Manifest** (`public/manifest.webmanifest`): `id:"/"`, name "Saber — daily trivia &
  estimates", `start_url:"/?source=pwa"`, standalone, portrait-primary, theme/background
  `#f5efe3`, 5 icons (192/512/1024 + maskable 192/512), shortcuts `?start=daily|practice`
  (the manifest is currently static `lang:"en"` — see action A8).
- **Service worker v11** (`saber-shell-v11`) precaches 24 shell files (HTML, JS except
  `questions.json`, manifest, self-hosted Fraunces fonts, icons/favicons). No auto
  `skipWaiting`: the in-app update card offers **Update now** / **Not now** (12 h
  snooze), hidden during play/groups/modals.
- **Fetch strategies:** navigation → network-first, cached `/index.html` fallback;
  `/api/health` → network-first with offline JSON; other `/api/*` → network-only;
  static assets → stale-while-revalidate keyed without query strings.
- **Install/offline UI** (`pwa.js`): install pill (or iOS Share hint), offline pill,
  update card; `body[data-view]` + `saber:ui` events coordinate with the app.
- **Offline scope:** solo daily/practice/archive/Blitz play from cached shell + bank;
  auth, sync, groups, suggestions and real crowd stats need network. The cached shell
  is currently a single English head (localisation gap — action A8).

---

## 4. Node server and API

### 4.1 Request lifecycle

```mermaid
flowchart TD
  REQ["Incoming request"] --> HDR["applySecurityHeaders<br/>CSP, nosniff, Referrer-Policy, X-Frame-Options DENY, COOP, Permissions-Policy, HSTS on HTTPS"]
  HDR --> ROUTE{"Path"}
  ROUTE -->|"/ or /index.html"| SEO["seo.js runtime head injection<br/>SITE_URL, ?lang=es, JSON-LD"]
  ROUTE -->|"/robots.txt or /sitemap.xml"| SEO2["seo.js generated from SITE_URL"]
  ROUTE -->|"other static path"| STATIC{"Safe path inside public/?<br/>no hidden segment, no null byte"}
  STATIC -->|"yes"| FILE["serve file<br/>cache headers + gzip + HEAD"]
  STATIC -->|"no"| ERR["400 / 403 / 404 / 405"]
  ROUTE -->|"/api/health or /api/config"| PUB["public JSON, no-store"]
  ROUTE -->|"/api/auth/*"| AUTH["auth.js handler<br/>OAuth, cookies, session lookup"]
  ROUTE -->|"/api/sync"| SYNC["session + origin check<br/>64 KB cap, validate, transaction merge"]
  ROUTE -->|"/api/suggestions"| SUG["origin check, 8 KB cap<br/>in-memory IP limiter 30/10 min<br/>optional session, insert pending"]
  ROUTE -->|"/api/groups/*"| GRP["groups.js handler<br/>playerId / host checks, server scoring"]
  ROUTE -->|"unknown /api/*"| NF["404 JSON no-store"]
  AUTH --> DB[("PostgreSQL / pg-mem")]
  SYNC --> DB
  SUG --> DB
  GRP --> DB
  PUB --> RESP["response: gzip if accepted, Vary, request log method+pathname+status+duration"]
  FILE --> RESP
  SEO --> RESP
  SEO2 --> RESP
  ERR --> RESP
  NF --> RESP
```

Static serving is restricted to `public/`; root files (`package.json`, `src/`, etc.)
return 404. Responses are gzip-compressed when accepted (>1 KB), HEAD mirrors GET
headers, and APIs send `Cache-Control: no-store`. Request logs are structured JSON
containing method, pathname (no query string, IP, headers or body), status, duration
and request id. Timeouts: 30 s request / 15 s headers; SIGTERM/SIGINT graceful
shutdown closes idle connections and the DB pool after a 10 s cap.

### 4.2 API surface

| Method & path | Auth / guards | Limits | Behaviour |
|---|---|---|---|
| `GET /api/health` | public | — | `{ok, app:"saber", now, version, uptime, groups, features:{auth,suggestions,groups,sync}}`; awaits DB/groups readiness |
| `GET/HEAD /api/config` | public | — | `{ok:true, authEnabled, provider:"google"}`; never exposes credentials |
| `GET /api/auth/google/start?next=` | public; 503 if disabled | `next` relative ≤512 | Creates 10-min single-use txn (state/nonce hashes, PKCE verifier), sets `saber_oauth` cookie, 302 to Google |
| `GET /api/auth/google/callback` | public; txn cookie | — | Validates state/expiry, exchanges code server-side, verifies RS256 ID token via JWKS (iss/aud/exp/iat/nonce/sub), upserts user, creates 30-day session, sets `saber_session`, 303 to app |
| `GET/HEAD /api/auth/me` | optional session | — | `{authenticated, user}` or unauthenticated; updates `last_seen_at` at most hourly |
| `POST /api/auth/logout` | origin-checked | body drained | Deletes session row, clears cookie, 204 |
| `DELETE`/`POST /api/auth/account` | session; origin-checked | 8 KB JSON; `{confirm:true}` | Deletes user (cascades synced data; suggestions nulled), clears cookie, 204 |
| `GET/HEAD /api/auth/export` | session | — | JSON export: profile, settings, daily results, runs, presets, tournaments, own suggestions |
| `GET /api/sync` | session | — | Full merged state (≤400 daily, ≤400 runs, ≤50 presets, ≤50 tournaments) |
| `POST /api/sync` | session; origin-checked | 64 KB JSON | Validates and merges in one transaction; returns merged state |
| `POST /api/suggestions` | origin-checked; optional session | 8 KB; 30/10 min per IP | Stores pending rarity suggestion `{promptId, text 1–200, lang, date?}`; 201 |
| `POST /api/groups` | public (no origin/rate limit) | 64 KB; names ≤48/24 | Creates room: 6-char code, 96-bit `playerId` + public `pubId`; 201 |
| `GET /api/groups/:code?pid=` | public | — | Public room view; refreshes TTL; viewer flags if `pid` matches; secrets/unrevealed answers hidden |
| `POST /api/groups/:code/join` | public | 64 KB; name ≤24; max 40 | Join or reconnect with existing `playerId`; returns secret id + room |
| `POST /api/groups/:code/start` | host | 64 KB; preset classic/naming | New server-picked mix or same-mix rematch; 409 if active session |
| `POST /api/groups/:code/answer` | member (`playerId`) | 64 KB | Server scores mc/mag/rarity with `public/logic.js` + units; hides until reveal; 409 on stale/already answered |
| `POST /api/groups/:code/reveal` | host | 64 KB | Moves phase answer → reveal |
| `POST /api/groups/:code/next` | host | 64 KB | Advances or finishes; on finish writes once to `group_matches` |

Unknown `/api/*` routes return 404 JSON; wrong methods return 405 with `Allow`.

### 4.3 Configuration

| Env var | Default / rule |
|---|---|
| `NODE_ENV` | `development`; production binds `0.0.0.0` and logs JSON; test silences logs |
| `HOST` / `PORT` | `127.0.0.1:4173` dev; `0.0.0.0` prod; Docker sets `PORT=8080`; invalid PORT falls back to 4173 |
| `SITE_URL` | Else production `https://$RAILWAY_PUBLIC_DOMAIN`, else `http://localhost:<PORT>`; drives canonical/OG/hreflang/JSON-LD/sitemap and OAuth redirect URI |
| `DATABASE_URL` | Empty → in-process `pg-mem` (devDependency); production requires Postgres URL (Railway reference `${{Postgres.DATABASE_URL}}`) |
| `DATABASE_SSL` / `PGSSLMODE` | `require` / `1` / `true` or URL `sslmode=require` enables TLS (`rejectUnauthorized:false`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Auth enabled iff both are non-empty; otherwise `/api/config` reports `authEnabled:false` and app stays local-only |
| `COOKIE_SECURE` | Empty → auto from `https` `SITE_URL`; explicit `1/true/yes` or `0/false/no` overrides |
| `LOG_LEVEL` | Empty → `info` (silent in test); `debug|info|warn|error|silent` |
| `RAILWAY_PUBLIC_DOMAIN` | Railway-injected fallback for `SITE_URL` in production |

`.env.example` documents these (it does not include the optional SSL vars); the
server reads `process.env` directly and never loads `.env` itself.

### 4.4 Security headers, CSP and limits

- **CSP** (every response): `default-src 'self'; script-src 'self'; style-src 'self'
  'unsafe-inline'; img-src 'self' data: https://lh3.googleusercontent.com
  https://*.googleusercontent.com; font-src 'self'; connect-src 'self';
  frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none';
  manifest-src 'self'; worker-src 'self'`.
- **Other headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, restrictive
  `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`,
  HSTS on HTTPS, `X-Request-Id`, no `X-Powered-By`.
- **Origin checks** apply to suggestion POST, sync POST, logout and account deletion
  when an `Origin` header is present (absent Origin allowed; header is not currently
  checked on groups writes). Body caps: suggestions/account 8 KB, sync/groups 64 KB.
- **Rate limiting** exists only for suggestions (30 requests / 10 min per IP, in-memory
  per instance, using first `X-Forwarded-For` — trusted-proxy hardening is action A7).

---

## 5. Data model (PostgreSQL)

`src/db.js` opens a `pg.Pool` (max 10, idle 30 s, connect timeout 8 s, optional TLS)
and applies `src/migrations/NNN_*.sql` in order inside a transaction, recording
`schema_migrations(version PK, name, applied_at)`. Without `DATABASE_URL` (local/tests)
it uses `pg-mem` with the same schema and SQL. There are **11 application tables**.

```mermaid
erDiagram
  users ||--o{ sessions : "has"
  users ||--o{ daily_results : "syncs"
  users ||--o{ runs : "syncs"
  users ||--o{ user_settings : "has"
  users ||--o{ user_presets : "owns"
  users ||--o{ tournaments : "owns"
  users |o--o{ question_suggestions : "submits optionally"
  groups ||..o{ group_matches : "snapshots by code"

  users {
    TEXT id PK
    TEXT google_sub UK
    TEXT email
    INTEGER email_verified
    TEXT display_name
    TEXT avatar_url
    TEXT locale
    TEXT created_at
    TEXT updated_at
  }
  sessions {
    TEXT token_hash PK
    TEXT user_id FK
    TEXT created_at
    TEXT last_seen_at
    TEXT expires_at
    TEXT revoked_at
  }
  oauth_transactions {
    TEXT id PK
    TEXT state_hash UK
    TEXT pkce_verifier
    TEXT nonce_hash
    TEXT return_to
    TEXT created_at
    TEXT expires_at
  }
  daily_results {
    TEXT user_id PK
    TEXT date PK
    TEXT preset
    INTEGER score
    INTEGER max_score
    TEXT marks_json
    TEXT items_json
    TEXT answers_json
    INTEGER fun
    TEXT repair_json
    TEXT client_updated_at
    TEXT updated_at
  }
  runs {
    TEXT user_id PK
    TEXT client_id PK
    TEXT date
    TEXT mode
    TEXT preset
    INTEGER score
    INTEGER max_score
    INTEGER fun
    TEXT client_updated_at
    TEXT created_at
  }
  user_settings {
    TEXT user_id PK
    TEXT lang
    TEXT mix
    TEXT client_updated_at
    TEXT updated_at
  }
  question_suggestions {
    BIGSERIAL id PK
    TEXT user_id FK
    TEXT prompt_id
    TEXT suggestion
    TEXT lang
    TEXT status
    TEXT created_at
  }
  user_presets {
    TEXT user_id PK
    TEXT id PK
    TEXT slug
    TEXT name_en
    TEXT name_es
    TEXT categories_json
    TEXT config_json
    TEXT created_at
    TEXT updated_at
  }
  tournaments {
    TEXT user_id PK
    TEXT id PK
    TEXT name_en
    TEXT name_es
    TEXT preset_id
    TEXT category
    INTEGER days
    TEXT start_date
    TEXT config_json
    TEXT created_at
    TEXT updated_at
  }
  groups {
    TEXT code PK
    TEXT state_json
    TEXT created_at
    TEXT updated_at
    TEXT seen_at
    TEXT expires_at
  }
  group_matches {
    BIGSERIAL id PK
    TEXT code
    TEXT session_id UK
    TEXT preset
    TEXT started_at
    TEXT done_at
    INTEGER player_count
    TEXT players_json
    TEXT results_json
    TEXT totals_json
    TEXT winner_ids_json
    TEXT created_at
  }
```

| Table | Key constraints / lifecycle |
|---|---|
| `users` | Unique `google_sub`; `locale` NULL/`en`/`es`; indexed email |
| `sessions` | `token_hash` PK (SHA-256 of opaque token only); 30-day expiry; cascade on user delete; expired rows purged on access/auth start; `revoked_at` unused (logout deletes) |
| `oauth_transactions` | Single-use; 10-min expiry; state/nonce stored as hashes; PKCE verifier plaintext; deleted on callback/cleanup |
| `daily_results` | PK `(user_id, date)`; scores CHECK 0–40; JSON marks/items/answers, `fun`, `repair_json`; cascade on user delete |
| `runs` | PK `(user_id, client_id)`; mode enum includes daily/practice/blitz/archive/challenge/turn/golden/grid/tournament; idempotent insert |
| `user_settings` | PK `user_id`; `lang`, `mix`; last-writer-wins timestamp |
| `question_suggestions` | Optional user (`ON DELETE SET NULL`); `status` pending/approved/rejected default pending; text retained (moderation/retention gap) |
| `user_presets` | PK `(user_id, id)`; unique `(user_id, slug)`; bilingual name; categories/config JSON |
| `tournaments` | PK `(user_id, id)`; days CHECK 1–14; bilingual name; preset/category/start date/config JSON |
| `groups` | PK `code`; entire room in `state_json` (players with secret/public ids, host, session, answers); 12 h inactivity TTL (`max(updated_at, seen_at)`); index `expires_at`; plus in-process Map cache |
| `group_matches` | One immutable snapshot per finished session (`session_id` unique); players/results/totals/winners JSON; retained indefinitely (retention gap) |

---

## 6. Authentication and sync

### 6.1 Google OAuth / OIDC flow

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser or PWA
  participant S as Node server
  participant G as Google Identity
  participant DB as PostgreSQL

  B->>S: GET /api/auth/google/start?next=/path
  S->>DB: INSERT oauth_transactions with state hash, PKCE verifier, nonce hash, 10 min expiry
  S-->>B: 302 to Google plus Set-Cookie saber_oauth HttpOnly SameSite=Lax Path=/api/auth
  B->>G: Authorization request with client_id, redirect_uri, scope openid email profile, state, nonce, code_challenge S256
  G-->>B: Consent, then 302 to callback with code and state
  B->>S: GET /api/auth/google/callback?code&state
  S->>DB: Validate and delete single-use transaction
  S->>G: POST token exchange with code, client secret, PKCE verifier, redirects disabled, 8 s timeout
  G-->>S: ID token RS256
  S->>G: Fetch JWKS cached 1 h, refresh unknown kid
  S->>S: Verify iss, aud, exp, iat, nonce hash, sub
  S->>DB: Upsert user by google_sub, insert session with SHA-256 token hash and 30 day expiry
  S-->>B: 303 to return_to?auth=callback plus Set-Cookie saber_session HttpOnly SameSite=Lax Secure on HTTPS
  B->>S: Later API requests with cookie
  S->>DB: Look up session hashes, return user-scoped data
  S-->>B: JSON response, no tokens exposed to JavaScript
```

Only the Google **ID token** is used for identity; access/refresh tokens are never
requested or stored. Sessions are opaque 32-byte tokens stored only as SHA-256 hashes
in `sessions`, sent as HttpOnly/SameSite=Lax (Secure on HTTPS) cookies with fixed
30-day expiry. Logout deletes the row; account deletion cascades synced data and
nulls suggestion ownership; `/api/auth/export` returns the user's data (groups are
excluded). Legacy client token storage is cleaned on load.

### 6.2 Sync flow and merge rules

```mermaid
flowchart LR
  A["localStorage saber.v1<br/>offline source of truth"] -->|"saveState debounced 500 ms, boot, online, sign-in"| B["Build payload<br/>settings, dailyResults, runs, presets, tournaments, tombstones"]
  B --> C{"Signed in and online?"}
  C -->|"no"| L["Stay local only<br/>no durable outbox; retried on next save or online"]
  C -->|"yes"| D["POST /api/sync, 64 KB cap, origin-checked"]
  D --> E["Validate payload, scope to session user"]
  E --> F["Single PostgreSQL transaction merge"]
  F --> G["200 merged state"]
  G --> H["Apply merged state locally<br/>save one-time saber.v1.premerge backup"]
```

| Record | Merge rule |
|---|---|
| `settings` | Last-writer-wins by `clientUpdatedAt`; omitted fields preserved |
| `dailyResults` | Per `(user, date)`: higher score wins; tie → later timestamp; `fun` latest non-null; `repair` taken from winning record |
| `runs` | Per `(user, clientId)`: insert immutable; later only `fun` (latest non-null); timestamp max |
| `presets` / `tournaments` | Unconditional upsert by id; tombstones delete in same transaction |

The client keeps `localStorage` authoritative and pushes full state (never GETs
`/api/sync`); guest play is local-only. Payload caps: 400 daily results, 400 runs,
50 presets, 50 tournaments, 64 KB total. Known defect: the client's `recomputeProgress`
rebuilds streaks from consecutive `dailyResults` dates and drops repaired gaps on the
next merge (action A6).

---

## 7. Live groups

Room creation returns a 6-character code (no `I/O/0/1`) and a secret 96-bit
`playerId`; public room views expose only random `pubId`s and hide unrevealed answers
and points until the host reveals. Rooms live in PostgreSQL with a 12 h inactivity
TTL refreshed by polling, max 40 players/room, 64 KB body caps. The client polls
every 1.5 s (10 s abort, skips overlapping polls, ignores older `updatedAt`, skips
repaint on identical signatures).

```mermaid
stateDiagram-v2
  [*] --> Lobby
  Lobby --> Answer: host POST /start new mix or rematch
  Answer --> Answer: member POST /answer server scores, hidden
  Answer --> Reveal: host POST /reveal
  Reveal --> Answer: host POST /next
  Reveal --> Done: host POST /next on last prompt
  Done --> Answer: host POST /start rematch or new preset
  Lobby --> [*]: 12 h inactivity TTL
  Done --> [*]: match snapshot saved in group_matches
```

```mermaid
sequenceDiagram
  autonumber
  participant H as Host browser
  participant P as Player browsers
  participant S as Node server groups.js
  participant DB as PostgreSQL

  H->>S: POST /api/groups with room and host names
  S->>DB: INSERT groups room with code, state_json, 12 h expiry
  S-->>H: 201 code, playerId, group
  P->>S: POST /api/groups/:code/join with name
  S-->>P: 201 code, playerId, group
  loop every 1.5 s
    P->>S: GET /api/groups/:code?pid=...
    S->>DB: Touch seen_at and expires_at, read state
    S-->>P: Public room view, secrets and unrevealed answers hidden
  end
  H->>S: POST /api/groups/:code/start
  S->>S: Pick classic or naming mix, set phase answer
  P->>S: POST /api/groups/:code/answer with raw answer, optional unitId
  S->>S: Score authoritatively with public/logic.js
  S->>DB: Persist state_json
  H->>S: POST /api/groups/:code/reveal
  H->>S: POST /api/groups/:code/next
  S->>DB: On final prompt INSERT group_matches snapshot once
```

**Current group limits and risks:** rooms support only `classic` (4 mc · 2 mag · 2
rarity) and `naming` (2 mc · 2 mag · 4 rarity) — `multi`, `numeric` and `sizing` are
not rendered/scored in rooms; scoring supports only mc/mag/rarity. The in-process
room cache with whole-`state_json` upserts is safe for a single replica but can serve
stale or clobbered rooms with multiple replicas (README/DEPLOYMENT claims otherwise
— action B8/B11). No origin check, rate limit, kick, host transfer, chat or report
tool exists; `group_matches` retains names/answers indefinitely (action A7/B8).

---

## 8. Question pipeline and content model

```mermaid
flowchart LR
  subgraph Inputs["Authoring inputs"]
    SEEDS["content/seeds/*.json<br/>6 demo seeds; 145 promoted seeds not read by default"]
    DRAFTS["content/drafts/*.json + REVIEW.md<br/>unreviewed generated drafts"]
  end
  SEEDS -->|"questions:generate --seed 2026"| DRAFTS
  DRAFTS -->|"human review + fact-check<br/>questions:promote --id --reviewer"| BANK["content/bank/{mc,multi,numeric,magnitude,sizing,rarity}.json<br/>source of truth: 254 published items"]
  BANK --> VAL["questions:validate --strict<br/>schema, bilingual, balance, near-dupes"]
  BANK --> RW["questions:rework --check / --apply<br/>audit, mc option balance, retire + rework-log.json"]
  RW --> BANK
  BANK -->|"questions:build deterministic"| OUT["public/questions.js + public/questions.json<br/>window.SABER_DATA six kind arrays"]
  OUT --> APP["public/app.js solo game<br/>public/groups.js live scoring"]
  OUT --> CI["CI gates<br/>npm test · validate --strict · rework --check --strict"]
```

### 8.1 Published bank (verified 2026-12-31)

| Kind | Items | Original / promoted | Categories | Difficulty d1/d2/d3 | Has `explain` | Has `hint` |
|---|---:|---|---:|---|---:|---:|
| `mc` | 62 | 50 / 12 | 2–8 | 30 / 25 / 7 | 62 | 0 |
| `multi` | 57 | 14 / 43 | 3–8 | 28 / 27 / 2 | 57 | 0 |
| `numeric` | 22 | 10 / 12 | 1–3 | 8 / 12 / 2 | 22 | 22 |
| `magnitude` | 35 | 24 / 11 | 2–4 | 9 / 22 / 4 | 35 | 35 |
| `sizing` | 22 | 8 / 14 | 1–3 | 6 / 13 / 3 | 22 | 22 |
| `rarity` | 56 | 16 / 40 | 3–6 | 20 / 29 / 7 | 0 | 56 |
| **Total** | **254** | **122 / 132** | **13 categories (13–28 each)** | **101 / 128 / 25** | **198** | **135** |

- **Metadata:** 254/254 have `source` (222 URLs, 23 domains: Wikipedia 120, Britannica
  75, NASA 10, UNESCO 7, UN 6, …), `sourceTitle`, `reviewedBy:"Saber Editorial"`,
  `reviewedAt`/`sourceAccessedAt` all 2026-12-31; 132 have `factKey`; 8 have `variants`;
  4 have `asOf`/`reviewAfter` (and these are not projected to runtime). Sources are
  never rendered in the app.
- **Rarity:** 56 prompts with 686 answers (tier 2: 222 · 3: 228 · 4: 161 · 5: 84),
  341 aliases, 0 synonyms; 5–34 answers/prompt (14 have <10); 7 prompts max tier 3–4;
  several duplicate facts with conflicting tiers (action A2).
- **MC/multi:** 476 options, 185 identical EN/ES (names/acronyms); mc correct-index
  spread 17/15/13/17 (27/24/21/27%); multi 41 items with 3 correct, 16 with 2 (72%
  "pick 3 of 4").
- **Pipeline scripts** (`scripts/questions/`): `lib.js` (shared schema/projection),
  `generate.js` (deterministic six-kind generator, `--check`), `validate.js`
  (`--strict`: schema/bilingual/duplicate ids+factKey within kind/near-dupes/option
  balance/answer bounds; **no factual/source/asOf enforcement**), `promote.js`
  (reviewer+source required, atomic validate + rebuild), `rework.js`
  (`--check/--strict/--resize/--target/--apply/--retire`, logs to
  `content/rework-log.json`), `build.js` (deterministic runtime projection with
  `--check`). The default generator reads only top-level demo seeds; the 145 seeds in
  `content/seeds/promoted/` are outside its default path.
- **CI** runs `npm test` plus strict validation and rework audit; tests use pg-mem only.

---

## 9. Deployment, CI and operations

```mermaid
flowchart LR
  DEV["Developer push to main"] --> GH["GitHub dbssman/saber"]
  GH --> CI["GitHub Actions — Node 22<br/>npm ci → npm test<br/>questions:validate --strict<br/>questions:rework --check --strict"]
  GH -->|"auto-deploy"| RB["Railway build<br/>Dockerfile node:22-alpine<br/>npm ci --omit=dev, non-root USER node"]
  RB --> WEB["Railway web service<br/>PORT 8080, HOST 0.0.0.0<br/>healthcheck GET /api/health"]
  WEB --> PG[("Railway Postgres<br/>DATABASE_URL reference<br/>private postgres.railway.internal")]
  WEB --> ENV["Runtime env<br/>NODE_ENV, SITE_URL, DATABASE_URL<br/>GOOGLE_CLIENT_ID/SECRET, COOKIE_SECURE, LOG_LEVEL"]
  SMOKE["scripts/smoke.js<br/>npm run smoke -- URL<br/>10 production checks"] -.-> WEB
```

- **Dockerfile:** `node:22-alpine`; `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080`;
  `npm ci --omit=dev`; copies only `src/` and `public/`; `USER node`; `HEALTHCHECK`
  hitting `/api/health`.
- **railway.json:** DOCKERFILE builder, healthcheck `/api/health` (30 s),
  `ON_FAILURE` restart max 3.
- **CI:** `.github/workflows/ci.yml` on push/PR to `main`: Node 22, `npm ci`,
  `npm test`, strict question validation/rework. No deploy job, no real-Postgres
  service, no browser E2E/axe job yet (action B10).
- **Smoke:** `scripts/smoke.js` checks health, `/`, robots, sitemap, manifest, SW
  no-cache, OG 1200×630, config, gzip and headers.
- **Tests (11 suites + syntax check):**
  `logic` (content integrity, presets, scoring, matcher v2, Dive Log, i18n),
  `features` (categories/presets, new scoring, game engines, custom presets/tournaments,
  UI/schema), `units` (parser/units/estimate validation), `server` (static/config/
  health/groups wiring), `groups` (client/API/TTL/limits/logging), `seo`,
  `pwa` (manifest/icons/SW via VM), `questions` (validator/compiler/generator/rework),
  `auth` (client, no token storage), `backend` (schema, ID-token verification,
  OAuth/session, sync merges, suggestions, group persistence via pg-mem),
  `production` (headers/CSP/gzip/cache/logs/shutdown/deploy config/smoke).
- **Ops gaps already documented** (`REPORT.md`, `LAUNCH_READINESS.md`,
  `LAUNCH_GAPS.md`, `LEGAL_PRIVACY.md`): no backup schedule/restore drill, no
  analytics/error monitoring, live Google OAuth not configured, legal pages/operator
  identity missing, retention cleanup unimplemented, in-memory per-instance rate
  limiter, no deploy verification beyond smoke.

---

## 10. Cross-cutting concerns

| Concern | Current implementation |
|---|---|
| **SEO** | Runtime head injection on `/` and `/index.html` from `SITE_URL`; `?lang=es` swaps title/description/OG/Twitter/locale/JSON-LD with self-canonical + hreflang; `robots.txt` + `sitemap.xml` generated from `SITE_URL`; WebSite/WebApplication/Organization/FAQPage JSON-LD; OG image from `assets/og-image.svg`. Static fallbacks still use placeholder `https://saber.up.railway.app` and stale 4·2·2 FAQ. |
| **Privacy** | Local-first; one optional auth session cookie (`saber_session`) and short-lived OAuth transaction cookie (`saber_oauth`), both HttpOnly; no analytics, no ad SDK, no third-party scripts; account export/delete endpoints; no cookie banner today. Planned legal/retention work in `LEGAL_PRIVACY.md`. |
| **Observability** | Structured JSON request logs (pathname only), request ids, `/api/health` with version/uptime/features/groups count, Railway healthcheck; no metrics/tracing/error tracking yet (action B9). |
| **Performance & footprint** | Runtime bank ~326 KB JS (63 KB gz), `app.js` 157 KB (38 KB gz), `logic.js` 76 KB (22 KB gz), `styles.css` 85 KB (17 KB gz), self-hosted fonts; gzip level 6 >1 KB; SW precache 24 files; no third-party requests. |
| **Accessibility** | Focus-visible outlines, reduced-motion CSS, native range slider with `aria-valuetext`, aria-pressed toggles, live conversion hint. Gaps: no dialog semantics/focus trap/Escape, whole `#app` `aria-live="polite"`, no skip link, outdated focus shadow colour, no statement/audit (action B6). |
| **Simulated vs real** | Dive Log percentiles/distributions are client-side simulated (~1,000 virtual players/day, deterministic per day, curated difficulty + tier weights, ready to switch to live aggregates at the threshold); demo shop is demo-only; hints/repair currently show simulated rewarded-ad countdowns (actions A5/C2). |

---

## 11. Architecture risks and evolution

| Risk | Impact | Mitigation / action |
|---|---|---|
| Mutable bank-order daily shuffle | Repeats, history/challenge rewrite, ignored items | Frozen manifests + cooldown + cross-preset exclusion (B1) |
| Client scoring/matcher bugs (`42.195`, sizing midpoint, alias false positives) | Wrong scores, trust loss | Pure-engine fixes + golden tests (A1, A3, A4, B10) |
| Priced/simulated-ad UI vs "no ads" | Brand contradiction, store/legal risk | Hide demo shop & fake ads pre-launch (A5) |
| Local-first sync edge cases | Streak/progress loss | Repair-aware merge, max-score replay, tests (A6) |
| Whole-room JSON cache/upsert in `groups` | Stale/clobbered rooms on multiple replicas | DB locking/refactor or enforced single replica (B8) |
| Unauthenticated/short-code abuse & unbounded retention | Spam/PII/legal exposure | Rate limits, origin checks, retention jobs, legal pages (A7, B8) |
| No backups/restore drill or real-Postgres CI | Data loss; migration regressions | Backup schedule + restore drill; Postgres service in CI (A7, B10) |
| Stale docs/SEO/claims | Misleading players/crawlers; wrong decisions | Claims lint + docs refresh (A8, B5, B11) |
| Single-instance in-memory limiter/cache | Scaling limit | Move limits to shared store when scaling; keep single replica now (B8/B10) |
| Simulated crowd stats | Players doubt rarity honesty | Label consistently; implement aggregate-on-write real stats (C2) |

Evolution guardrails: keep the frontend dependency-free; preserve pure
`public/logic.js` as the single scoring engine reused by server groups; keep schema
changes as numbered SQL migrations; all new content goes through the bank + strict
validation; every new surface needs EN/ES copy, tests and a doc update.

---

## 12. Diagram index

| # | Diagram | Section |
|---|---|---|
| 1 | Core product loop | §1.1 |
| 2 | System context (players, Railway, Google, GitHub) | §2.1 |
| 3 | Containers and runtime modules | §2.2 |
| 4 | Server request lifecycle | §4.1 |
| 5 | PostgreSQL entity-relationship model | §5 |
| 6 | Google OAuth authorization sequence | §6.1 |
| 7 | Sync push and merge flow | §6.2 |
| 8 | Live-groups state machine | §7 |
| 9 | Live-groups API sequence | §7 |
| 10 | Question pipeline (seeds → bank → runtime → CI) | §8 |
| 11 | Deployment and CI on Railway/GitHub | §9 |
