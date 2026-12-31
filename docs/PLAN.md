# Saber — production readiness plan

Status: custom-backend migration completed 2026-12-31 · Report: [REPORT.md](REPORT.md).

Saber ships a playable solo PWA (daily mix, practice, Blitz, archive, Dive Log,
Mix Lab, challenges, stats, presets/game modes) in EN/ES with a dependency-free
frontend (vanilla JS, self-hosted assets) plus live Groups & sessions and a
custom backend for Google accounts, score/progress sync, suggestions and
persisted group scores.

## Working agreement

- One feature per branch + PR against `main`; Conventional Commits; atomic commits.
- Every change ships with tests (`tests/*.test.js`) and docs where relevant.
  The client stays dependency-free; the backend has one runtime dependency
  (`pg` for PostgreSQL) and tests use `pg-mem` so CI needs no database service.
- No secrets in the repo. Google OAuth credentials, `DATABASE_URL` and other
  Railway variables live in Railway/host environment variables only.

## Workstreams

| # | Workstream | Outcome | Status |
|---|---|---|---|
| 0 | Structured project layout | `public/`, `src/`, `content/`, `scripts/`, `docs/`, config, CI | merged |
| 1 | Question generation pipeline | source bank, validator, generator, rework/resize tooling, compiler, 122-prompt EN/ES bank | merged |
| 2 | Answer units | unit selector/conversion, robust number parsing, tests | merged |
| 3 | SEO | meta/OG/canonical/hreflang, JSON-LD, sitemap, robots, share image, runtime SITE_URL, tests | merged |
| 4 | PWA | manifest, icon set, installable app, offline SW, update flow, tests | merged |
| 5 | Custom backend persistence | PostgreSQL schema/migrations (`pg`), auth sessions, sync/scores, suggestions, persistent groups/match scores | merged |
| 6 | Google login (custom backend) | same-origin Google OAuth (PKCE/state/nonce), HttpOnly cookie sessions, account UI, graceful unconfigured mode, mock-tested | code merged · live pending Google credentials |
| 7 | Production hardening + Railway | strict CSP, gzip, shutdown, Dockerfile/railway.json, Railway Postgres `DATABASE_URL`, env vars, live verification | merged · live at https://web-production-66af03c7.up.railway.app |
| 8 | Brand identity + icons | VectorCraft logo, favicon/PWA icon set, build script + tests | merged · live |

## Custom backend (Goals 5–6)

- `src/migrations/001_init.sql` + `src/db.js`: users, sessions,
  oauth_transactions, daily_results, runs, user_settings, question_suggestions,
  user_presets, tournaments, groups, group_matches. Migrations run idempotently
  at startup; storage is PostgreSQL via the `pg` driver on a Railway Postgres
  service referenced by `DATABASE_URL=${{Postgres.DATABASE_URL}}`. Local
  development/tests fall back to an in-process PostgreSQL-compatible engine
  (`pg-mem`) when `DATABASE_URL` is empty.
- `src/auth.js`: Google OAuth 2.0 Authorization Code flow with PKCE (S256),
  `state` and OIDC `nonce` bound to a short-lived HttpOnly transaction cookie;
  server-side code exchange with redirects disabled; RS256 ID-token validation
  against Google JWKS (issuer, audience, expiry, nonce hash, subject); opaque
  256-bit session tokens stored only as SHA-256 hashes in `sessions` and set as
  HttpOnly + SameSite=Lax (+ Secure on HTTPS) cookies; origin checks on writes;
  logout, account deletion (cascade + suggestion nulling), JSON export.
- `src/sync.js`: transactional sync of settings, daily results, runs, custom
  presets and tournaments with deterministic merge rules; client outbox/push
  and pre-merge backup in `localStorage`.
- `src/groups.js`: rooms persisted to `groups`; completed sessions recorded
  once in `group_matches` with per-question results/totals/winners.
- `src/server.js`: routes for `/api/auth/*`, `/api/sync`, `/api/suggestions`,
  `/api/groups...`; `/api/config` exposes only `{ ok, authEnabled, provider }`;
  strict self-only CSP (no third-party connect origins).
- `public/auth.js`: same-origin cookie-session client; no tokens in
  JS/localStorage; legacy storage keys cleaned; account modal + sync wiring in
  `public/app.js`.
- Removed all legacy provider schema/client/provisioning/env/deploy/docs
  artifacts and replaced tests with `tests/backend.test.js`.

## Goal 7 — production hardening + Railway

- Server: `HOST=0.0.0.0` in production, graceful shutdown, structured request
  logs, gzip, strict security headers/CSP, cache policy, body limits, input
  validation, suggestions rate limit, `/api/health` readiness details.
- Deploy: `railway.json`/`Dockerfile` (`npm ci --omit=dev`), healthcheck
  `/api/health`, restart policy, env vars (`NODE_ENV`, `SITE_URL`,
  `DATABASE_URL`, `LOG_LEVEL`, optional `GOOGLE_CLIENT_ID/SECRET`), Railway
  Postgres service, live smoke tests.

## Verification matrix

- `npm test` (syntax + logic/content + features + units + server + groups +
  auth + backend + SEO + PWA + questions + production hardening).
- `npm run questions:validate -- --strict` and
  `npm run questions:rework -- --check --strict`.
- Live checks after deploy: smoke 10/10, `/api/health` features, `/api/config`
  shape, Postgres-backed suggestion/group persistence across redeploy, Google
  OAuth when credentials exist.

## Remaining external blockers

1. **Google OAuth live credentials**: create a Google Cloud OAuth 2.0 Web client
   with redirect URI `<SITE_URL>/api/auth/google/callback` and set
   `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` on Railway. Code and mock-OIDC
   tests are complete; live Google consent still needs these credentials.
2. **Postgres backups**: enable/verify Railway Postgres backups and run a
   restore drill.
3. **GitHub Actions runners**: shared queueing issue is external to the repo.
