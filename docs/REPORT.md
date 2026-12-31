# Saber — production readiness report

## Live

| Item | Value |
|---|---|
| Production URL | https://web-production-66af03c7.up.railway.app |
| Health | `GET /api/health` → `{ ok:true, app:"saber", version, features:{ auth, suggestions:true, groups:true, sync:true } }` |
| Railway project / service | `saber` (`724f65c5-6ef1-46b4-b88c-ecd48619a849`) / `web` (`329ed3ed-3b74-4f2a-9c40-47d5470e63be`) |
| Deploy source | GitHub `dbssman/saber` `main` (Dockerfile via `railway.json`) |
| Runtime env | `NODE_ENV=production`, `SITE_URL=https://web-production-66af03c7.up.railway.app`, `LOG_LEVEL=info`, `DATABASE_URL=${{Postgres.DATABASE_URL}}` |
| Database | Railway Postgres service `Postgres` (`5eaecaa7-9755-4ea0-99bc-7c8ecb6f4272`) in the same project (private networking); schema migrations applied automatically at startup |
| Latest deployment | `176eb345-9c54-437a-9174-21539234e52b` (`SUCCESS`, commit `047dcf0`) |

Smoke: `npm run smoke -- https://web-production-66af03c7.up.railway.app` →
**SMOKE-OK (10 checks)**. Live Postgres persistence check: created a group room
(`4ZLXGW`) and suggestion before deleting the unused SQLite volume/redeploy;
after redeploy `/api/health` still reported `groups:1`, `GET /api/groups/4ZLXGW`
returned `200` with the persisted room, and a new suggestion returned `201`
(`id:2`).

## Custom-backend migration (2026-12-31)

The legacy hosted auth/database integration was fully removed and replaced by
the project's custom Node backend backed by a Railway Postgres service:

- **Removed:** legacy provider schema/config/provisioning script, server relay,
  client token/PKCE flow, env vars, package scripts, deploy/docs references and
  provider-specific tests. `public/auth.js` cleans legacy storage keys on load.
- **Added:** `src/db.js` + `src/migrations/001_init.sql` (PostgreSQL schema:
  users, sessions, oauth_transactions, daily_results, runs, user_settings,
  question_suggestions, user_presets, tournaments, groups, group_matches);
  `src/auth.js` (Google OAuth/OIDC with PKCE + state + nonce, RS256 JWKS
  validation, opaque HttpOnly cookie sessions stored hashed, logout, account
  deletion, export); `src/sync.js` (deterministic transactional merge for
  scores/settings/presets/tournaments); persistent groups + match score
  snapshots in `src/groups.js`.
- **Server:** routes for `/api/auth/*`, `/api/sync`, `/api/suggestions`,
  `/api/groups...`; `/api/config` = `{ ok, authEnabled, provider:"google" }`;
  strict self-only CSP; `features.sync`; `pg` pool + startup migrations.
- **Client:** `public/auth.js` same-origin cookie client (no tokens in JS or
  localStorage); `public/app.js` sync push/pull with local-first state and
  `saber.v1.premerge` backup; account delete action; EN/ES copy updates.
- **Deploy config:** `Dockerfile` installs `pg` via `npm ci --omit=dev` and
  runs as non-root; `.env.example` documents `DATABASE_URL` +
  `GOOGLE_CLIENT_ID/SECRET`; `package-lock.json` committed; CI runs `npm ci`;
  `README.md` + `docs/BACKEND.md`/`DEPLOYMENT.md`/`OPERATIONS.md` updated.

## What was verified

- **Local suite:** `npm test` — syntax check, `logic`, `units`, `server`,
  `groups`, `features`, `seo`, `pwa`, `questions`, `auth`, `backend`,
  `production`. Strict question validation and rework checks clean.
- **Backend suite (`tests/backend.test.js`):** PostgreSQL migration
  idempotency; JWT signature/iss/aud/exp/nonce/sub negatives and open-redirect
  validation; full mock-Google OAuth flow (PKCE challenge/verifier,
  state/nonce, Secure HttpOnly cookies, hashed session storage, replay/expiry
  rejection, profile upsert); suggestions guest/user attribution + rate/body
  limits; sync merge rules (settings LWW, daily higher-score/tie/fun/repair,
  idempotent runs, preset and tournament upserts + deletion tombstones,
  per-user isolation); logout/export/account deletion cascade; group room +
  finished match score persistence across a server restart with no duplicate
  match rows.
- **Legacy cleanup:** obsolete provider directories/scripts/docs/tests absent,
  no provider references in code/config/docs/env.
- **Deploy:** Railway Postgres service provisioned (`Postgres`, deployment
  `43eb9fc4-abb7-4c7a-bf21-16daa5dd82c6` `SUCCESS`), `web` variable
  `DATABASE_URL=${{Postgres.DATABASE_URL}}` linked to it, unused SQLite volume
  removed from `web` (volume mounts now empty), `web` deployment `176eb345...`
  verified with smoke + Postgres-backed group persistence across redeploy.
  Backup schedules currently empty (`list-service-backups` reports no backups).

## Remaining / pending

1. **Live Google OAuth credentials.** The auth flow is implemented and
   mock-tested, but production `authEnabled` stays `false` until a Google Cloud
   OAuth 2.0 Web client is created with redirect URI
   `https://web-production-66af03c7.up.railway.app/api/auth/google/callback`
   (plus localhost for local dev) and `GOOGLE_CLIENT_ID` +
   `GOOGLE_CLIENT_SECRET` are set on Railway. Real Google consent and
   cross-device sync still need an end-to-end live check once credentials exist.
2. **Postgres backups / restore drill.** The Railway Postgres volume currently
   has no backup schedules/backups (`list-service-backups` empty). Configure
   daily/weekly backups or scheduled `pg_dump` and test a restore.
3. **GitHub Actions runners** remain externally queued; verification was local.
4. **Out of scope / unchanged:** in-room live scoring remains Classic/Naming
   only; suggestion moderation UI is still out-of-band; suggestions rate limiter
   is in-memory per instance (keep one replica or move to a shared store).
