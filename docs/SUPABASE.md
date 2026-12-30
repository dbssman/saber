# Supabase + Google login (Goals 5 & 6)

Status: **code, schema, provisioning and tests are complete; the live project is
blocked by Supabase's free-plan quota and Google OAuth credentials are not
available yet.** The app ships gracefully unconfigured — without
`SUPABASE_URL` + `SUPABASE_ANON_KEY` it behaves like the local-only solo game
(suggestions stay in localStorage, no external requests). The top bar still
shows a labelled **Sign in / Entrar** entry point; tapping it on an
unconfigured server opens a clear modal explaining that Google sign-in is not
set up yet (the Google button is disabled with a "coming soon" badge) while
local progress stays on device.

## Current blocked status

- Supabase CLI (`supabase` 2.109.x) and Management API access are available
  locally, **but no project has been created or modified**.
- The account already owns **2 / 2 active free projects** (`app` in `horsite`
  and `production` in `gatelit`, per `docs/PLAN.md`). `POST /v1/projects` is
  rejected by the Management API with **`entitlement_required` /
  `free_project_limit`** (see `printLimitRemediation` in
  `scripts/supabase/provision.js`, which exits with code 2 and prints the
  remediation below).
- No existing project is reused and no migration has been applied anywhere.
  `supabase/migrations/20261230000001_saber_init.sql` only lives in the repo.
- Google Cloud OAuth credentials (Client ID/secret) are also unavailable, so
  live Google sign-in has not been exercised end-to-end. The full PKCE flow is
  covered by mock tests (`tests/auth.test.js`, `tests/supabase.test.js`) and was
  smoke-tested in a browser against a local mock Supabase server.

## Exact remediation steps

1. **Free a project slot (or upgrade the org).** In the Supabase Dashboard
   (<https://supabase.com/dashboard/projects>) pause or delete one of the active
   free projects (`app` or `production`), or upgrade the target organization to
   a paid plan (<https://supabase.com/dashboard/org/_/billing>). The free plan
   allows 2 active projects.
2. **Provision the `saber` project** (creates it if missing, reuses an existing
   `saber` project, waits for `ACTIVE_HEALTHY`, fetches the public anon key and
   writes `~/.config/saber/supabase.env` with mode 600):

   ```bash
   export SUPABASE_ACCESS_TOKEN=...   # https://supabase.com/dashboard/account/tokens
   export SUPABASE_ORG_ID=...         # optional: auto-picked if exactly one org has 0 projects
   export SUPABASE_DB_PASSWORD=...    # database password for the new project (min 6 chars)

   npm run supabase:provision -- --dry-run   # prints planned API calls, no network
   npm run supabase:provision
   ```

   Options: `--org <id>`, `--db-password <pass>`, `--name saber`,
   `--region eu-central-1` (default), `--env-file <path>`,
   `--poll-interval-ms <n>`, `--timeout-ms <n>` (default 600000 = 10 min).
   The script exits `0` on success, `1` on other errors, and `2` when the
   free-plan limit is still reached (with the remediation reminder above).
   It never prints or writes the access token, database password or any
   service-role key to stdout; only `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
   `SUPABASE_PROJECT_REF` and `SUPABASE_DB_PASSWORD` go into the env file.
3. **Link the CLI and push the migration** (the migration has not been applied
   anywhere yet):

   ```bash
   set -a; . ~/.config/saber/supabase.env; set +a
   supabase link --project-ref "$SUPABASE_PROJECT_REF"
   supabase db push --dry-run --password "$SUPABASE_DB_PASSWORD"   # optional preview
   supabase db push --password "$SUPABASE_DB_PASSWORD"
   ```

   This applies `supabase/migrations/20261230000001_saber_init.sql`
   (`profiles`, `question_suggestions`, triggers, indexes, RLS + grants).
4. **Set host/Railway environment variables** (runtime only, never commit):

   | Variable | Value |
   |---|---|
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | public anon/publishable key from the env file |
   | `SITE_URL` | `https://<railway-domain>` |

   `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` and `SUPABASE_ACCESS_TOKEN`
   are **not** runtime app variables — do not put them on Railway. Never set a
   service-role/secret key in the app environment; the server never reads one.
   For local development, source the env file before `npm start` (or copy
   `SUPABASE_URL` / `SUPABASE_ANON_KEY` into an untracked `.env` and export them).

## Google OAuth setup (after the project exists)

The app redirects the browser to Supabase Auth, which handles Google and then
returns to the app with `?code=…` (PKCE). Google therefore redirects to
**Supabase**, not directly to the app.

1. **Google Cloud Console** (<https://console.cloud.google.com/>):
   - APIs & Services → OAuth consent screen: External; app name `Saber`,
     support email, developer email; scopes `openid`, `email`, `profile`
     (non-sensitive); publish the app or add test users while in testing.
   - Credentials → Create credentials → OAuth client ID → Application type
     **Web application** (name e.g. `Saber (Supabase)`).
2. **Authorized redirect URI** on that Google OAuth client (exact):

   ```text
   https://<project-ref>.supabase.co/auth/v1/callback
   ```

   (`<project-ref>` is `SUPABASE_PROJECT_REF` in `~/.config/saber/supabase.env`.)
   Do not put the Railway or localhost URL here.
3. **Supabase Dashboard** → project → Authentication → Providers → **Google**:
   enable it, paste the Google **Client ID** and **Client Secret**, save. The
   secret stays in Supabase; never commit it.
4. **Supabase Dashboard** → Authentication → URL Configuration:
   - **Site URL**: `https://<railway-domain>` (or `http://localhost:4173` for
     local-only testing).
   - **Redirect URLs** (allow-list, `/**` wildcards are supported):
     - `https://<railway-domain>/**`
     - `http://localhost:4173/**`
     - add `http://127.0.0.1:4173/**` and/or a staging domain if you use them.
   The app sends `redirect_to=<current origin + path>?auth=callback` (for
   example `https://<railway-domain>/?auth=callback`), so these entries must
   cover every origin/path you open the app from.
5. **Local Supabase stack (optional):** `supabase/config.toml` already has
   `site_url = "http://localhost:4173"` and localhost redirect URLs. To test
   Google against the local stack, set
   `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in your shell, fill in a test client
   ID and set `[auth.external.google] enabled = true` in `supabase/config.toml`
   (local only; sync the hosted settings in the Dashboard).

## Architecture

```text
Browser (public/)
  app.js + auth.js (window.SaberAuth) ──GET /api/config──────────────► src/server.js
      │                                                                   │
      │ signInWithGoogle() → Supabase /auth/v1/authorize?provider=google  │ GET /api/config
      │   (PKCE S256; verifier in sessionStorage)                         │  → public URL + anon key
      │                                                                   │  only when both env vars set
      │ callback ?code= → POST /auth/v1/token?grant_type=pkce ──► Supabase Auth
      │ session → localStorage saber.auth.v1; refresh within 60 s         │
      │                                                                   │ POST /api/suggestions
      └─ best-effort POST /api/suggestions (user JWT or none) ───────────►│  ├─ validate + 8 KB limit + rate limit
                                                                          │  ├─ optional GET {url}/auth/v1/user
                                                                          │  ├─ 202 not_configured if no env
                                                                          │  └─ POST {url}/rest/v1/question_suggestions
                                                                          ▼
                                                               Supabase (Postgres + Auth + PostgREST)
                                                                 public.profiles
                                                                 public.question_suggestions
```

- **Zero runtime dependencies**: Node 18+ built-ins only (`http`, `fs`, `path`,
  `fetch`, `AbortController`); browser code is vanilla JS (UMD-style
  `public/auth.js`).
- **Local progress stays local**: streaks, stats, Dive Log and history remain
  in `localStorage` (`saber.v1`). Signing in does not migrate or reset them —
  the account UI explicitly explains this.
- **Suggestions**: the client always stores in `localStorage`
  (`saber.suggestions.v1`) first and then fires a best-effort
  `POST /api/suggestions` (once per answer); failures are ignored. When auth
  is configured, the server verifies a player bearer token via
  `GET {SUPABASE_URL}/auth/v1/user` and forwards with the user JWT so RLS sees
  `auth.uid()`; otherwise it inserts with the anon key and `user_id: null`.
- **Service worker (`public/sw.js`, v2)** precaches `/auth.js`; other `/api/*`
  requests stay network-only (only `/api/health` has an offline fallback).

### Files

| Path | Purpose |
|---|---|
| `supabase/config.toml` | Minimal Supabase CLI config (`project_id = "saber"`, API/DB/Auth/Google sections) |
| `supabase/migrations/20261230000001_saber_init.sql` | Tables, constraints, indexes, triggers, RLS policies, grants |
| `scripts/supabase/provision.js` | Zero-dep Management API provisioning (`npm run supabase:provision`) |
| `src/config.js` | `loadConfig` + `getSupabaseConfig` (public-only helper) |
| `src/server.js` | `/api/config`, `/api/suggestions` (validation, rate limit, auth verify, REST relay) |
| `public/auth.js` | `createSaberAuth` factory + `window.SaberAuth` singleton (PKCE, session, refresh, sign-out, onChange, loadConfig) |
| `public/app.js` | Account pill + modal, callback bootstrap, remote suggestion fire-and-forget |
| `public/i18n.js` | EN/ES account/auth copy (parity-tested) |
| `public/styles.css` | Account pill + auth modal styles (390px-friendly) |
| `tests/supabase.test.js`, `tests/auth.test.js` | Schema/provision/server and client auth tests |

## Schema + RLS summary

Migration: `supabase/migrations/20261230000001_saber_init.sql`. Applied with
`supabase db push` only — not applied anywhere yet.

### `public.profiles`

| Column | Type / constraint |
|---|---|
| `id` | `uuid primary key references auth.users(id) on delete cascade` |
| `display_name` | `text` (from OAuth `full_name` / `name`, else email local part) |
| `avatar_url` | `text` (from OAuth `avatar_url` / `picture`) |
| `locale` | `text check (locale in ('en','es'))`, nullable |
| `created_at` | `timestamptz not null default now()` |
| `updated_at` | `timestamptz not null default now()` (stamped by `profiles_set_updated_at` trigger) |

- Trigger `on_auth_user_created` (AFTER INSERT on `auth.users`) calls
  `public.handle_new_user()` — `SECURITY DEFINER`, `set search_path = ''`,
  schema-qualified objects, inserts the profile with `on conflict do nothing`.
  `EXECUTE` is revoked from `public`, `anon`, `authenticated` (trigger-only, not
  an RPC endpoint).
- RLS enabled. Grants: `select, update` to `authenticated` only; `revoke all`
  from `anon, authenticated` first.
  - `profiles: select own` — `for select to authenticated using ((select auth.uid()) = id)`.
  - `profiles: update own` — `for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id)`.
  - No INSERT policy/grant (trigger only); no DELETE policy/grant (cascade from
    `auth.users`).

### `public.question_suggestions`

| Column | Type / constraint |
|---|---|
| `id` | `bigint generated always as identity primary key` |
| `user_id` | `uuid null references auth.users(id) on delete set null` |
| `prompt_id` | `text not null check (char_length(prompt_id) between 1 and 40)` |
| `suggestion` | `text not null check (char_length(suggestion) between 1 and 200)` |
| `lang` | `text not null check (lang in ('en','es'))` |
| `status` | `text not null default 'pending' check (status in ('pending','approved','rejected'))` |
| `created_at` | `timestamptz not null default now()` |

- Indexes: `question_suggestions_user_id_idx (user_id)`,
  `question_suggestions_created_at_idx (created_at desc)`,
  `question_suggestions_status_idx (status)`.
- RLS enabled. Grants: `insert` to `anon, authenticated`; `select` to
  `authenticated`; sequence `usage, select` to `anon, authenticated`; `revoke
  all` first; no UPDATE/DELETE grants.
  - `question_suggestions: insert public` — `for insert to anon, authenticated with check ((user_id is null) or (user_id = (select auth.uid())))`.
  - `question_suggestions: select own` — `for select to authenticated using (user_id = (select auth.uid()))`.
  - No update/delete policies: moderation (`status`) happens with the service
    role / dashboard only.

`question_suggestions_id_seq` is the identity sequence, granted so PostgREST
inserts work under the newer Supabase cloud default where new `public` tables
are not auto-exposed. Indexes/constraints are also covered by
`tests/supabase.test.js`. Optional cross-device `runs` / `feedback` tables are
deliberately deferred (future work).

## API reference

### `GET /api/config`

Public, cacheable only as `no-store`. Exposes client settings **only when both**
`SUPABASE_URL` (http/https) and `SUPABASE_ANON_KEY` are non-empty; otherwise
returns empty strings and `authEnabled: false`. Partial/invalid config logs one
startup warning and behaves as unconfigured. A service-role key is never read
or exposed.

```json
{ "ok": true, "authEnabled": true, "supabaseUrl": "https://<ref>.supabase.co", "supabaseAnonKey": "<public anon key>" }
{ "ok": true, "authEnabled": false, "supabaseUrl": "", "supabaseAnonKey": "" }
```

### `POST /api/suggestions`

JSON body (max **8 KB**, `413 { error: 'payload_too_large' }`), validated with
`400 { error: 'invalid_payload', details: [...] }`:

```json
{ "promptId": "rar-06", "text": "An alternative answer", "lang": "en", "date": "2026-12-30" }
```

- `promptId`: `/^[a-z0-9-]{1,40}$/`
- `text`: trimmed, 1–200 characters
- `lang`: `en` | `es`
- `date` (optional): `YYYY-MM-DD` (metadata only; not stored in the table)

Rate limit: per-IP fixed window, default **30 requests / 10 minutes** →
`429 { error: 'rate_limited' }` with `Retry-After` seconds (`Cache-Control:
no-store`). In-memory and single-instance; configurable via
`createSaberServer({ suggestionsRateLimit: { windowMs, max } })` or disabled
with `false` (tests). Client IP uses the first `X-Forwarded-For` hop when
present, otherwise the socket address.

Responses:

| Situation | Status + body |
|---|---|
| Supabase not configured | `202 { ok: true, stored: false, reason: 'not_configured' }` |
| Inserted (PostgREST 200/201/204) | `201 { ok: true, stored: true }` |
| `Authorization: Bearer <token>` invalid (`/auth/v1/user` 4xx) | `401 { error: 'invalid_token' }` (no insert) |
| Supabase auth/rest failure, network error or ~8 s timeout | `502 { error: 'upstream_error' }` |
| Validation / JSON / size | `400` / `413` as above |

Upstream calls use `AbortController` with an ~8 s timeout
(`createSaberServer({ upstreamTimeoutMs })` for tests). Verified insert headers:
`apikey: <anon key>`, `Authorization: Bearer <user token || anon key>`,
`Content-Type: application/json`, `Prefer: return=minimal`; body
`{ prompt_id, suggestion, lang, user_id }`.

## Client auth module (`public/auth.js`)

`SaberAuth` (browser singleton) / `createSaberAuth({ fetchImpl, storage,
sessionStorage, location, history, cryptoImpl, now })` (Node tests):

- `configure(config)` / `isConfigured()` / `getConfig()` — enabled only when
  `authEnabled !== false` and both URL + anon key are present and valid.
- `loadConfig()` — best-effort `GET /api/config`; failure leaves auth
  unconfigured and the solo app unaffected.
- `signInWithGoogle(redirectTo)` — generates a 43-char URL-safe verifier (32
  random bytes) + state, computes `S256` challenge via `crypto.subtle` (with a
  pure-JS SHA-256 fallback for non-secure contexts), stores
  `{ verifier, state, redirectTo, createdAt }` in **sessionStorage**
  (`saber.auth.pkce.v1`), returns
  `${supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=…&code_challenge=…&code_challenge_method=s256`.
  The caller navigates (`location.href = url`). Rejects with
  `code: 'not_configured'` when disabled.
- `handleCallback(href)` — handles `?error=`/`error_description`, PKCE
  `?code=` (POST `/auth/v1/token?grant_type=pkce` with
  `{ auth_code, code_verifier }`), and implicit `#access_token=…` fallback
  (user fetched best-effort from `/auth/v1/user`). Stores the session in
  **localStorage only** (`saber.auth.v1`), clears the PKCE verifier, removes
  callback params via `history.replaceState` (keeps unrelated params), notifies
  listeners, and returns `{ status: 'signed_in' | 'error' | 'none', user?, error? }`.
- Session API: `getSession()`, `getUser()`, `isSignedIn()`,
  `getAccessToken()` (auto-refreshes when `expires_at` is within **60 s** via
  `POST /auth/v1/token?grant_type=refresh_token`; concurrent calls share one
  refresh; any refresh failure/expired session without refresh token clears the
  session), `signOut()` (clears local session + PKCE, then best-effort
  `POST /auth/v1/logout` with the bearer token), `onChange(cb)` (returns an
  unsubscribe function; listener errors are swallowed).

Every endpoint is built from the configured `supabaseUrl` and checked to start
with it before a token is attached. Tokens are never stored in
`sessionStorage`, cookies, URLs after callback cleanup, or printed to logs.

### Account UI (`public/app.js`)

- Always-visible sign-in entry point in the topbar (`data-action="account"`):
  labelled **Sign in / Entrar** pill with a user icon when signed out, or the
  signed-in initial avatar when a session exists.
- Signed-out modal (configured): explains local progress stays on device +
  "Continue with Google" (`data-action="login-google"`) →
  `signInWithGoogle(baseUrl() + '?auth=callback')` → navigates; error banner
  when a callback failed (e.g. `access_denied`).
- Signed-out modal (unconfigured): explains that Google sign-in is not set up
  on this server yet, shows a disabled "Continue with Google" button with a
  "coming soon" badge and keeps local play available.
- Language switch: visible segmented **EN | ES** toggle with the active
  language highlighted (`aria-pressed`), independent of auth configuration.
- Signed-in modal: initial avatar, name, email, local-progress note, "Sign out"
  (`data-action="sign-out"` → awaits `signOut()`, re-renders, toast).
- `?auth=callback` on boot is handled asynchronously after the first render;
  errors show the account modal with a friendly EN/ES message and a toast.
- Suggestions keep the localStorage write and add one best-effort
  `POST /api/suggestions` per answer (bearer token when signed in; duplicates
  for the same answer in a run are ignored).

## Verification checklist

Local / automated (all green now, no live project required):

- [ ] `npm test` — syntax, logic + i18n parity, units, server, SEO, PWA
      (including `/auth.js` precache + script order), questions, `test:auth`,
      `test:supabase` (mock Management API + mock Supabase HTTP server).
- [ ] Unconfigured browser: sign-in pill visible, modal explains Google sign-in
      is coming soon (button disabled), zero console errors, play a daily mix,
      suggestions stored locally only, `GET /api/config` → `authEnabled:false`,
      `POST /api/suggestions` → `202 { stored:false, reason:'not_configured' }`.
- [ ] Configured against mock Supabase (as done during development): sign-in
      pill opens the Google modal at 390×844, Continue with Google → PKCE authorize URL
      → callback code exchange → session stored in localStorage, URL cleaned,
      signed-in modal, reload persists, sign-out clears session + calls
      `/auth/v1/logout`, suggestion inserts carry `Bearer <user token>` +
      `user_id`, anonymous inserts use the anon key + `user_id:null`.

After the project + Google credentials exist (live checks still to do):

- [ ] `npm run supabase:provision -- --dry-run`, then real
      `npm run supabase:provision`; env file mode is `600`;
      `~/.config/saber/supabase.env` contains the four values (no service key).
- [ ] `supabase link --project-ref "$SUPABASE_PROJECT_REF"` and
      `supabase db push --password "$SUPABASE_DB_PASSWORD"` succeed; in the SQL
      editor confirm `profiles` + `question_suggestions`, RLS enabled, both
      triggers, and the three indexes exist.
- [ ] SQL checks: `select * from public.profiles` as `anon` fails/returns 0
      rows; inserting a suggestion as `anon` with a non-null `user_id` fails the
      RLS `with check`; `authenticated` can select only own suggestions;
      updating a suggestion as `authenticated` affects 0 rows.
- [ ] Railway env has `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SITE_URL`;
      `GET https://<railway-domain>/api/config` returns `authEnabled:true` with
      the anon key only.
- [ ] Google Cloud redirect URI is exactly
      `https://<project-ref>.supabase.co/auth/v1/callback`; Supabase URL
      configuration lists the Railway site + `https://<railway-domain>/**` +
      `http://localhost:4173/**`.
- [ ] Browser (390×844, online + after SW update): sign in with a real Google
      account; a profile row is created with name/avatar; reload keeps the
      session; refresh after expiry works; sign out clears the session; a
      suggested answer appears in `question_suggestions` with the user's
      `user_id` (and `null` when signed out); no console errors; local progress
      (streak/stats) unchanged before/after sign-in.
- [ ] CSP/security headers in Goal 7 allow `https://<project-ref>.supabase.co`
      for `connect-src` (and Google avatar images if ever used).

## Security notes

- **No secrets in the repo or browser.** Only the public anon/publishable key
  is exposed via `/api/config`. The service-role key is never read by the
  server, never written by the provisioning script, and must never be added to
  Railway/app env. The Supabase access token and DB password live only in
  `~/.config/saber/supabase.env` (mode 600, outside the repo) or CI/local env.
- **`.gitignore`** covers `.env`, `.env.local` and `supabase/.temp/`.
- **OAuth**: Authorization Code + PKCE (`S256`), single-use verifier kept in
  sessionStorage and cleared on the callback; optional state comparison; no
  tokens in URLs after `history.replaceState`; invalid/expired bearer tokens get
  `401 invalid_token` so the client clears the session.
- **RLS + grants**: least-privilege policies and explicit grants; profiles are
  own-row read/update only and inserted via the SECURITY DEFINER trigger with
  pinned `search_path`; suggestions are insert-only for clients (own
  `auth.uid()` or `NULL`), select-own for signed-in users, no update/delete.
- **Rate limiting/body size**: 30 req / 10 min per IP (in-memory) and 8 KB JSON
  body cap keep the public proxy from being an easy abuse vector; for multi-
  instance deployments move the limiter to a shared store or gateway.
- **TLS**: use HTTPS in production; `http://` Supabase URLs are accepted only
  for local/mock testing.
- If the access token, DB password or anon key is ever exposed, rotate it in
  the Supabase Dashboard (Project Settings → Database / API) and re-run
  provisioning/env updates.

## Unconfigured / failure behaviour

- `SUPABASE_URL` and/or `SUPABASE_ANON_KEY` missing (or only one set / invalid
  URL): `/api/config` → `{ ok: true, authEnabled: false, supabaseUrl: '',
  supabaseAnonKey: '' }` (one startup warning when partially set); sign-in pill
  stays visible and its modal explains Google sign-in is coming soon;
  `/api/suggestions` validates input and answers `202 { ok: true,
  stored: false, reason: 'not_configured' }`; suggestions remain in
  localStorage; app plays offline via the PWA.
- `/api/config` fetch failure (offline/static host): `auth.js` stays
  unconfigured; no console errors; solo app unaffected.
- Supabase upstream down/timeout: suggestion POST returns `502
  { error: 'upstream_error' }`; the client ignores it (local copy kept).
- Google sign-in cancelled/denied: callback error is surfaced in the account
  modal (EN/ES) and URL is cleaned; local progress untouched.

## Future work

- Create the live project + apply migration + configure Google OAuth once the
  quota/credentials are unblocked (checklist above).
- Cross-device progress sync (`runs` / `feedback` tables) and an explicit
  "merge local progress" flow; current scope keeps progress device-local.
- Moderation tooling for `question_suggestions` (status transitions, admin
  views) and a rate limiter suited to multi-instance hosting.
- Account deletion/export UX and profile editing (locale/display name) using the
  existing `profiles: update own` policy.
