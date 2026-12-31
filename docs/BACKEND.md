# Saber — custom backend

Saber's custom backend is the existing zero-dependency Node server (`src/server.js`)
extended with a built-in SQLite persistence layer (Node's `node:sqlite`,
`src/db.js`). There is no external backend or auth SaaS dependency: accounts,
sessions, progress/scores, suggestions, presets, tournaments, live groups and
finished group-match scores are all stored in one SQLite database managed by
`src/migrations/001_init.sql`.

Why this shape: the repo's existing custom backend was the Node API server (with
in-memory groups); Node 22 ships `node:sqlite` built-in, so the migration keeps
the zero-npm-dependency runtime, runs as one Railway service with one volume,
and keeps all game/scoring logic (`public/logic.js`, `src/groups.js`) in its
existing authoritative place.

## Persistence and schema

Environment:

| Variable | Purpose |
|---|---|
| `DATA_DIR` | Directory containing `saber.sqlite` (Docker image sets `/data`; mount a Railway volume there). |
| `DATABASE_PATH` | Full SQLite file path override (`:memory:` for ephemeral runs/tests). |
| default | Production without either variable uses `./.data/saber.sqlite`; development/test uses `:memory:`. |

Migrations in `src/migrations/*.sql` are applied automatically and
idempotently at startup (`schema_migrations` records applied versions). Tables:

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
  (players, per-question results, totals, winner ids; unique per session id).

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
| `DELETE /api/auth/account` | Origin-checked; requires JSON `{ "confirm": true }`; deletes the user (cascades synced data; suggestions become guest/null-owned), clears cookie, 204. |
| `GET /api/auth/export` | Authenticated JSON export of profile, settings, daily results, runs, presets, tournaments and own suggestions. |

No tokens are exposed to client JavaScript; `public/auth.js` only talks to
same-origin endpoints. Legacy client token/PKCE keys are removed from storage.

## Sync API (scores, settings, presets, tournaments)

`GET /api/sync` (authenticated) returns `{ ok, user, settings, dailyResults,
runs, presets, tournaments, syncedAt }`.

`POST /api/sync` accepts JSON up to 64 KB with optional `settings`,
`dailyResults` (max 400), `runs` (max 400), `presets` (max 50), `tournaments`
(max 50), `deletedPresets`, `deletedTournaments`. Writes are transactional and
scoped to the session user id. Deterministic merge rules:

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
`groups` on every mutation/poll, loading active rooms on startup and deleting
expired rooms on cleanup. When a host advances past the last question, the
completed session snapshot is written once to `group_matches` (unique
`session_id`) with per-question results, totals and winner ids. Rooms still
expire after 12 h of inactivity; finished match history is retained.

## Tests

`npm test` includes `tests/backend.test.js`: schema/migration checks, ID-token
verification negatives, full mock-Google OAuth flow (PKCE/state/nonce/cookies),
account deletion/export/logout, sync merge rules and validation, suggestions
persistence/rate limits, and group/score persistence across server restarts.

## Pending external setup

- Google Cloud OAuth 2.0 Web client credentials and authorized redirect URI
  `<SITE_URL>/api/auth/google/callback` are required to enable live Google
  sign-in (set `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` on Railway).
- Railway volume at `/data` and `DATA_DIR=/data` are required for durable
  storage across deploys; configure volume backups.
