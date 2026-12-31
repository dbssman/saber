# Saber — Operations runbook

Short day-2 checklist for the Saber production service. Full setup lives in
[DEPLOYMENT.md](DEPLOYMENT.md) and [BACKEND.md](BACKEND.md).

## Environment checklist

Before/after any deploy, confirm the service variables in Railway:

- [ ] `NODE_ENV=production` (host defaults to `0.0.0.0`, info logs enabled)
- [ ] `PORT` left to Railway (injected at runtime); `HOST` unset
- [ ] `SITE_URL=https://<public-domain>` matches the active domain (also used
      for the Google OAuth redirect URI)
- [ ] `DATABASE_URL=${{Postgres.DATABASE_URL}}` references the Railway Postgres
      service (same project, private networking)
- [ ] `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` both set to enable Google
      sign-in, or both empty for local-only mode (never commit the secret)
- [ ] `LOG_LEVEL` is `info` (or `warn`/`error`; `silent` only if logs ship elsewhere)
- [ ] Legal operator identity set: `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_NIF`,
      `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL` (plus optional
      `LEGAL_PRIVACY_EMAIL`, `LEGAL_SECURITY_EMAIL`, `LEGAL_DPO_NAME/EMAIL`);
      empty values show clearly marked placeholders on the legal pages
- [ ] `ANALYTICS_ENABLED=false` and `ADS_ENABLED=false` at launch (no consent
      banner required; flip only together with updated privacy/cookie pages)
- [ ] No secrets in git, `.env.example`, logs, `/api/config` or browser JS

After a domain change update `SITE_URL`, update the Google OAuth client's
authorized redirect URI (`https://<domain>/api/auth/google/callback`), redeploy,
and re-check `/robots.txt` + `/sitemap.xml`.

## Pre-deploy / post-deploy verification

```bash
npm ci
npm test                                          # full suite incl. backend.test.js + production.test.js
npm run questions:validate -- --strict
npm run questions:rework -- --check --strict

# Local production-like check (in-process pg-mem if DATABASE_URL unset)
NODE_ENV=production HOST=127.0.0.1 PORT=8080 SITE_URL=http://127.0.0.1:8080 \
  node src/server.js
node scripts/smoke.js http://127.0.0.1:8080

# After Railway deploys
npm run smoke -- https://<domain>
```

Post-deploy checklist:

- [ ] `GET /api/health` → `200`, `ok:true`, `app:"saber"`, expected `version`,
      `features.auth` matches Google env config, `features.sync:true`,
      `features.groups:true`, `groups` count from Postgres
- [ ] `GET /api/config` → `{ ok:true, authEnabled:<bool>, provider:"google", consent:{ version, analytics, ads } }`
- [ ] Smoke passes all checks (health, SEO/PWA shell, robots/sitemap + legal
      URLs, bilingual legal pages, manifest, SW no-cache, og-image, config,
      gzip, security headers)
- [ ] Legal pages render in EN/ES (`/legal`, `/privacy`, `/cookies`, `/terms`,
      `/delete-account`, `/contact` + Spanish paths) with configured operator
      identity or clearly marked placeholders; footer links present on the game
- [ ] Groups persistence: create a room, finish a session, redeploy/restart,
      confirm the room still serves its final leaderboard and `group_matches`
      rows exist in Postgres
- [ ] Auth flow (when Google credentials set): start sign-in → Google consent →
      callback → `saber_session` HttpOnly cookie → `/api/auth/me` returns user;
      sync persists a run (`POST/GET /api/sync`)
- [ ] Response headers include strict self-only CSP, `nosniff`,
      `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, HSTS
      on HTTPS
- [ ] Deployment logs show `listening` (`url`, `host`, `port`, `authEnabled`);
      request logs contain no query strings/tokens
- [ ] Service worker updates cleanly (`SW_VERSION` bumped when precache/script
      changes)

## Incident basics

| Symptom | First checks | Action |
|---|---|---|
| Railway deploy fails / healthcheck times out | Build logs; runtime logs for `Saber failed to start` / database connection errors; `PORT` not set manually; `DATABASE_URL` reference resolves | Fix env/DB link or code, redeploy. Healthcheck is `/api/health`, timeout 30 s. |
| Site stale / wrong canonical URLs | `SITE_URL` vs actual domain; `cache-control: no-cache` | Update `SITE_URL`, update Google redirect URI if domain changed, redeploy, rerun smoke. |
| `/api/health` 500 or API storage errors | Postgres service status; `DATABASE_URL` reference; Railway Postgres logs/connection limits | Restart/verify the Postgres service; ensure `DATABASE_URL=${{Postgres.DATABASE_URL}}`; check pool exhaustion/logs. |
| Sign-in modal shows "Google sign-in coming soon", `/api/config` says `authEnabled:false` | Both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set? Startup warning `partial Google OAuth`? | Set both variables and redeploy. Clear both to intentionally stay local-only. |
| Google callback fails with `redirect_uri_mismatch` | Google Cloud authorized redirect URI vs `<SITE_URL>/api/auth/google/callback` | Add exact HTTPS callback URI (and localhost for local dev) in Google Cloud Console. |
| Callback redirects `?auth=error&error=invalid_state` | Clock skew / expired 10 min transaction / browser blocked `saber_oauth` cookie / replay | Retry sign-in from the app; check HTTPS + `SITE_URL` and that cookies are not blocked. |
| `/api/suggestions` returns `429 rate_limited` | `Retry-After`; per-IP bucket 30 req/10 min (in-memory per instance) | Wait for window reset; keep one replica or move limiter to shared store. |
| `/api/suggestions` returns `401 invalid_session` | Stale `saber_session` cookie | Client refreshes `/api/auth/me`; user signs in again. |
| `/api/sync` returns `401 unauthorized` | No/expired session cookie | Sign in; sessions last 30 days and are revoked on logout. |
| Need to roll back | Railway Deployments history; recent merges to `main` | Redeploy previous good deployment or revert commit/PR; schema migrations are additive; verify smoke + health. |

## Data, backups and secrets

- All persistent data lives in the Railway Postgres service (`users`,
  `sessions`, `oauth_transactions`, `daily_results`, `runs`, `user_settings`,
  `question_suggestions`, `user_presets`, `tournaments`, `groups`,
  `group_matches`). The Postgres volume currently has **no backup schedules**
  configured; enable Railway volume backup schedules (or scheduled `pg_dump`)
  and periodically test a restore.
- Manual backup: `pg_dump "$DATABASE_URL" --format=custom --file=saber.dump`
  from a machine with access (or Railway shell); restore with `pg_restore`.
- Google client secret, `DATABASE_URL` and other Railway variables stay in
  Railway only; never in the repo, `.env.example`, logs or browser JS. Rotate a
  leaked Google secret in Google Cloud Console and update Railway variables;
  existing sessions remain valid until expiry/logout unless revoked in
  `sessions`.
- Account/data deletion: `DELETE /api/auth/account` with `{ "confirm": true }`
  deletes account-linked suggestions and the user in one transaction (cascading
  sessions/synced data/settings/presets/tournaments); `GET /api/auth/export`
  gives a JSON export. The public deletion page is `/delete-account` (ES:
  `/es/eliminar-cuenta`).
- Retention cleanup (`src/retention.js`) runs at startup and every 6 hours:
  expired sessions (30 d)/OAuth (10 min)/groups (12 h), `group_matches` after
  30 days, suggestions after 12 months (pending/rejected) or 24 months
  (approved), and accounts inactive for 24 months (cascading data/suggestions).
- Logs: Railway service → Deployments → Logs. One JSON line per request, no
  query strings/headers/bodies/tokens. Correlate with `X-Request-Id`.
