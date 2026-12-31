# Saber — custom backend

Saber's custom backend is the existing Node server (`src/server.js`) extended
with PostgreSQL persistence (`src/db.js` + migrations in `src/migrations/`).
There is no external auth/database SaaS dependency: accounts, sessions,
progress/scores, suggestions, presets, tournaments, live groups and finished
group-match scores are stored in the Railway Postgres service (`DATABASE_URL`).

The runtime dependency is the PostgreSQL driver `pg` (frontend/client remains
dependency-free vanilla JS). Migrations and queries are plain SQL so the same
schema runs on Railway Postgres and on the in-process PostgreSQL-compatible
engine (`pg-mem`, devDependency) used for local development/tests when
`DATABASE_URL` is unset.

## Persistence and schema

Environment:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection URL. On Railway use the Postgres service reference `${{Postgres.DATABASE_URL}}` (private `postgres.railway.internal` networking). |
| `DATABASE_SSL` / `PGSSLMODE` | Optional `require` if a connection needs TLS (Railway private networking does not). |
| default (no `DATABASE_URL`) | Local dev/tests use an in-process Postgres-compatible database (`pg-mem`); `:memory:` is fresh per server, named test paths share in-process. |

Migrations in `src/migrations/*.sql` (currently `001_init.sql` and
`002_retention.sql`) are applied idempotently at startup (`schema_migrations`
records applied versions). Tables:

- `users` — one row per Google account (`google_sub` unique/stable key, email,
  email_verified, display_name, avatar_url, locale).
- `sessions` — opaque session tokens stored as `SHA-256(token)` only, with
  expiry and revocation timestamps; cascade on user deletion.
- `oauth_transactions` — single-use PKCE/state/nonce login transactions bound
  to a short-lived HttpOnly browser cookie.
- `daily_results` — synced daily scores (per user/date; marks/items/answers/
  fun/repair as JSON).
- `runs` — synced compact game runs (idempotent by user + clientId).
- `user_settings` — synced language/preset choices.
- `question_suggestions` — name-one answer suggestions (optional user id,
  `ON DELETE SET NULL`, moderation status `pending`).
- `user_presets` — custom 8-prompt recipes (owner-scoped, unique slug/user).
- `tournaments` — single-run/multi-day tournaments (owner-scoped, `doneDays`
  in config JSON).
- `groups` — live room state (players with secret/private ids, host-paced
  session, answers/scores, 12 h inactivity TTL).
- `group_matches` — immutable snapshot of each completed group session
  (players, per-question results, totals, winner ids; unique per session id;
  deleted automatically after 30 days by retention cleanup).

## Auth API (Google OAuth 2.0 / OIDC)

Set `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (both required) and
`SITE_URL` (used for the redirect URI
`<SITE_URL>/api/auth/google/callback`). Without both, `/api/config` returns
`{ ok: true, authEnabled: false, provider: "google" }` and everything stays
local-only.

| Endpoint | Behaviour |
|---|---|
| `GET /api/auth/google/start?next=/path` | Creates a single-use transaction (10 min) with random `state`, PKCE S256 verifier/challenge and OIDC `nonce`; sets `saber_oauth` (HttpOnly, SameSite=Lax, Path=/api/auth, Secure on HTTPS); 302 to Google. `next` must be a same-origin relative path (open redirects collapse to `/`). |
| `GET /api/auth/google/callback?code&state` | Validates the transaction cookie, state hash and expiry; exchanges the code server-side with Google (redirects disabled, 8 s timeout, secret + PKCE verifier); verifies the RS256 ID token against Google JWKS (issuer, audience, expiry, nonce hash, subject); upserts the user by `google_sub`; creates a 30-day opaque session; sets `saber_session` (HttpOnly, SameSite=Lax, Path=/, Secure on HTTPS); 303 to `return_to?auth=callback`. Provider/verification failures redirect with `auth=error&error=<code>` and never create a session. |
| `GET /api/auth/me` | Returns `{ authenticated, user }` (`user`: id, displayName, avatarUrl, locale, email, emailVerified, createdAt). |
| `POST /api/auth/logout` | Origin-checked; deletes the session row, clears the cookie, 204. |
| `DELETE /api/auth/account` | Origin-checked; requires JSON `{ "confirm": true }`; in one transaction deletes account-linked suggestions and the user (cascades sessions, synced results, runs, settings, presets and tournaments), clears cookie, 204. |
| `GET /api/auth/export` | Authenticated JSON export of profile, settings, daily results, runs, presets, tournaments and own suggestions. |

No tokens are exposed to client JavaScript; `public/auth.js` only talks to
same-origin endpoints. Legacy client token/PKCE keys are removed from storage.

## Sync API (scores, settings, presets, tournaments)

`GET /api/sync` (authenticated) returns `{ ok, user, settings, dailyResults,
runs, presets, tournaments, syncedAt }`.

`POST /api/sync` accepts JSON up to 64 KB with optional `settings`,
`dailyResults` (max 400), `runs` (max 400), `presets` (max 50), `tournaments`
(max 50), `deletedPresets`, `deletedTournaments`. Writes run in a PostgreSQL
transaction and are scoped to the session user id. Deterministic merge rules:

| Record | Identity | Rule |
|---|---|---|
| `settings` | user | Last-writer-wins by `clientUpdatedAt`; omitted fields preserved. |
| `daily_results` | user + date | Higher score wins; tie -> latest `clientUpdatedAt`; `fun` is latest non-null; `repair` preserved from winning record. |
| `runs` | user + `clientId` | Idempotent upsert; immutable except `fun` latest non-null by `clientUpdatedAt`. |
| `user_presets` | user + slug | Upsert; `deletedPresets` removes by slug. |
| `tournaments` | user + id | Upsert; `deletedTournaments` removes by id. |

Invalid bodies return `400 { error: "invalid_payload", details: [...] }`;
oversized bodies return `413 payload_too_large`; missing/invalid sessions return
`401 unauthorized`; mismatched browser `Origin` returns `403 forbidden_origin`.

The client keeps `localStorage` (`saber.v1`) as the offline source of truth and
merges with the server on sign-in/boot and after changes (settings, daily run,
fun/repair votes, custom presets/tournaments), backing up the pre-merge local
state under `saber.v1.premerge`.

## Suggestions

`POST /api/suggestions` validates and rate-limits (30 requests / 10 min per IP,
8 KB body cap) then inserts into `question_suggestions`. A valid session cookie
attaches the user id server-side; guests store `user_id NULL`; a stale session
cookie returns `401 invalid_session`. Returns `201 { ok: true, stored: true,
id }`.

## Groups and scores

`src/groups.js` keeps authoritative scoring in Node and persists room state to
the PostgreSQL `groups` table on every mutation/poll, loading active rooms on
startup and deleting expired rooms on cleanup. When a host advances past the
last question, the completed session snapshot is written once to
`group_matches` (`ON CONFLICT (session_id) DO NOTHING`) with per-question
results, totals and winner ids. Rooms expire after 12 h of inactivity and
finished match snapshots are deleted after 30 days.

## Retention cleanup

`src/retention.js` implements the storage-limitation schedule: expired sessions
(30 d) and OAuth transactions (10 min), expired groups (12 h), `group_matches`
(30 days), pending/rejected suggestions (12 months) and approved suggestions
(24 months), and accounts with 24 months without login/session/sync activity
(cascading their data and deleting account-linked suggestions). It runs once at
startup, on a 6-hour interval, and is covered by `tests/retention.test.js`.

## Tests

`npm test` includes `tests/backend.test.js`: schema/migration checks,
ID-token verification negatives, full mock-Google OAuth flow
(PKCE/state/nonce/cookies), account deletion/export/logout, sync merge rules
and validation, suggestions persistence/rate limits, and group/score
persistence across server restarts. Tests use `pg-mem` so no local Postgres is
required; CI runs `npm ci` before `npm test`.

## Pending external setup

- Google Cloud OAuth 2.0 Web client credentials and authorized redirect URI
  `<SITE_URL>/api/auth/google/callback` are required to enable live Google
  sign-in (set `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` on Railway).
- Railway Postgres service connected via `DATABASE_URL=${{Postgres.DATABASE_URL}}`;
  enable/verify Postgres backups and a restore drill.
