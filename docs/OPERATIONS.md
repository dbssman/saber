# Saber — Operations runbook

Short day-2 checklist for the Saber production service. Full setup lives in
[DEPLOYMENT.md](DEPLOYMENT.md) and [BACKEND.md](BACKEND.md).

## Environment checklist

Before/after any deploy, confirm the service variables in Railway:

- [ ] `NODE_ENV=production` (host defaults to `0.0.0.0`, info logs enabled)
- [ ] `PORT` left to Railway (injected at runtime); `HOST` unset
- [ ] `SITE_URL=https://<public-domain>` matches the active domain (including
      custom domains; also used for the Google OAuth redirect URI)
- [ ] `DATA_DIR=/data` and a Railway volume is mounted at `/data` (SQLite
      `saber.sqlite` survives deploys/restarts)
- [ ] `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` both set to enable Google
      sign-in, or both empty for local-only mode (never commit the secret)
- [ ] `LOG_LEVEL` is `info` (or `warn`/`error`; `silent` only if logs ship elsewhere)
- [ ] No secrets in git, `.env.example`, logs, `/api/config` or browser JS

After a domain change update `SITE_URL`, update the Google OAuth client's
authorized redirect URI (`https://<domain>/api/auth/google/callback`), redeploy,
and re-check `/robots.txt` + `/sitemap.xml`.

## Pre-deploy / post-deploy verification

```bash
npm test                                          # full suite incl. backend.test.js + production.test.js
npm run questions:validate -- --strict
npm run questions:rework -- --check --strict

# Local production-like check
DATA_DIR=/tmp/saber-data NODE_ENV=production HOST=127.0.0.1 PORT=8080 SITE_URL=http://127.0.0.1:8080 \
  node src/server.js
node scripts/smoke.js http://127.0.0.1:8080

# After Railway deploys
npm run smoke -- https://<domain>
```

Post-deploy checklist:

- [ ] `GET /api/health` → `200`, `ok:true`, `app:"saber"`, expected `version`,
      `features.auth` matches Google env config, `features.sync:true`,
      `features.groups:true`, `groups` count from persistent store
- [ ] `GET /api/config` → `{ ok:true, authEnabled:<bool>, provider:"google" }`
- [ ] Smoke passes all 10 checks (health, SEO/PWA shell, robots/sitemap,
      manifest, SW no-cache, og-image, config, gzip, security headers)
- [ ] Groups persistence: create a room, finish a session, redeploy/restart,
      confirm the room still serves its final leaderboard and `/data` volume
      contains `saber.sqlite`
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
| Railway deploy fails / healthcheck times out | Build logs; runtime logs for `Saber failed to start` / `EADDRINUSE`; `PORT` not set manually; `/data` writable by `node` user | Fix env/volume or code, redeploy. Healthcheck is `/api/health`, timeout 30 s. |
| Site stale / wrong canonical URLs | `SITE_URL` vs actual domain; `cache-control: no-cache` | Update `SITE_URL`, update Google redirect URI if domain changed, redeploy, rerun smoke. |
| Sign-in modal shows "Google sign-in coming soon", `/api/config` says `authEnabled:false` | Both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set? Startup warning `partial Google OAuth`? | Set both variables and redeploy. Clear both to intentionally stay local-only. |
| Google callback fails with `redirect_uri_mismatch` | Google Cloud authorized redirect URI vs `<SITE_URL>/api/auth/google/callback` | Add exact HTTPS callback URI (and localhost for local dev) in Google Cloud Console. |
| Callback redirects `?auth=error&error=invalid_state` | Clock skew / expired 10 min transaction / browser blocked `saber_oauth` cookie / replay | Retry sign-in from the app; check HTTPS + `SITE_URL` and that cookies are not blocked. |
| Data disappears after deploy / groups reset | Volume mounted at `/data`, `DATA_DIR=/data`, logs/storage errors | Attach persistent Railway volume at `/data`, redeploy; restore from volume backup if needed. |
| `/api/suggestions` returns `429 rate_limited` | `Retry-After`; per-IP bucket 30 req/10 min (in-memory per instance) | Wait for window reset; scale single replica or move limiter to shared store. |
| `/api/suggestions` returns `401 invalid_session` | Stale `saber_session` cookie | Client refreshes `/api/auth/me`; user signs in again. |
| `/api/sync` returns `401 unauthorized` | No/expired session cookie | Sign in; sessions last 30 days and are revoked on logout. |
| Need to roll back | Railway Deployments history; recent merges to `main` | Redeploy previous good deployment or revert commit/PR; data schema migrations are additive; verify smoke + health. |

## Data, backups and secrets

- SQLite data lives on the `/data` Railway volume (`saber.sqlite`, WAL/SHM
  files). Enable Railway volume backup schedules and periodically test a
  restore into a separate service/volume.
- Manual backup: stop writes (or use SQLite `.backup`) and copy the database
  files off the volume; restore by mounting the volume with the restored file.
- Google client secret and Railway variables stay in Railway only; never in the
  repo, `.env.example`, logs or browser JS. Rotate a leaked Google secret in
  Google Cloud Console and update Railway variables; existing sessions remain
  valid until expiry/logout unless revoked in `sessions`.
- Account/data deletion: `DELETE /api/auth/account` with `{ "confirm": true }`
  cascades user-owned rows and nulls suggestion ownership; `GET /api/auth/export`
  gives a JSON data export.
- Logs: Railway service → Deployments → Logs. One JSON line per request, no
  query strings/headers/bodies/tokens. Correlate with `X-Request-Id`.
