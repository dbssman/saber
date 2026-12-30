# Saber — Operations runbook

Short day-2 checklist for the Saber production service. Full setup and Railway
steps live in [docs/DEPLOYMENT.md](DEPLOYMENT.md).

## Environment checklist

Before/after any deploy, confirm the service variables in Railway:

- [ ] `NODE_ENV=production` (host defaults to `0.0.0.0`, info logs enabled)
- [ ] `PORT` left to Railway (injected at runtime); `HOST` unset
- [ ] `SITE_URL=https://<public-domain>` matches the active domain (including
      custom domains)
- [ ] `SUPABASE_URL` + `SUPABASE_ANON_KEY` are either **both** set (public anon
      key only — never a service-role/secret key) or **both** empty
- [ ] `LOG_LEVEL` is `info` (or `warn`/`error`); use `silent` only if logs are
      shipped elsewhere
- [ ] No secrets in git, `.env.example`, logs or `/api/config`

After a domain change update `SITE_URL`, redeploy, and re-check
`/robots.txt` + `/sitemap.xml` for the new absolute URLs. With Supabase auth
enabled, also update Supabase URL Configuration and Google OAuth redirect URLs.

## Pre-deploy / post-deploy verification

```bash
npm test                                          # full suite incl. production.test.js
npm run questions:validate -- --strict
npm run questions:rework -- --check --strict

# Local production-like check
NODE_ENV=production HOST=127.0.0.1 PORT=8080 SITE_URL=http://127.0.0.1:8080 \
  node src/server.js
node scripts/smoke.js http://127.0.0.1:8080

# After the orchestrator deploys to Railway
npm run smoke -- https://<domain>
```

Smoke success prints 10 `ok` lines and `SMOKE-OK`; any `FAIL` line exits `1`.
Checklist after deploy:

- [ ] `GET /api/health` → `200`, `ok:true`, `app:"saber"`, expected `version`
      (from `package.json`), `features.auth` matches Supabase config and
      `features.groups` is `true` (with `groups` room count)
- [ ] Smoke script passes all 10 checks (SEO, robots/sitemap, manifest, SW
      no-cache, og-image 1200×630, config, gzip, security headers)
- [ ] Groups API smoke: create a room via `POST /api/groups`, confirm
      `GET /api/groups/:code` returns it and `/api/health` shows `groups: 1`
- [ ] Response headers include CSP, `nosniff`, `Referrer-Policy`,
      `Permissions-Policy`, `X-Frame-Options: DENY`, and HSTS on HTTPS
- [ ] Deployment logs show the `listening` line with `url`, `host`, `port` and
      `authEnabled`; request lines are single-line JSON without query strings
- [ ] Service worker updates cleanly in a browser (no console/CSP errors);
      bump `SW_VERSION` in `public/sw.js` when precache/caching changes

## Incident basics

| Symptom | First checks | Action |
|---|---|---|
| Railway deploy fails / healthcheck times out | Build logs; runtime logs for `Saber failed to start` / `EADDRINUSE`; `PORT` not set manually | Fix env or code, redeploy. Healthcheck is `/api/health`, timeout 30 s. |
| `/api/health` 200 but site looks stale / wrong canonical URLs | `SITE_URL` variable vs actual domain; response headers `cache-control: no-cache` | Update `SITE_URL`, redeploy, rerun smoke. Content is cached in memory per process and refreshed on restart. |
| Sign-in pill opens "Google sign-in coming soon" modal, `/api/config` says `authEnabled:false` | Whether both Supabase vars are set; `SUPABASE_URL` valid http(s); startup warning in logs | Set both variables (public anon key only) and redeploy. Empty both to intentionally stay local-only; the sign-in pill remains visible in both modes. |
| Browser blocks Supabase auth requests (CSP) | CSP header `connect-src` contains the configured Supabase origin + `wss://` | Verify `SUPABASE_URL` is set and redeploy; CSP is derived automatically at startup. |
| `/api/suggestions` returns `429 rate_limited` | `Retry-After` header; per-IP bucket 30 requests/10 min (in memory per instance) | Wait for window reset; if legitimate traffic, adjust limiter or move to shared store (see scaling notes). |
| `/api/suggestions` returns `502 upstream_error` | Supabase status; logs `Saber: request failed`; auth token validity | Upstream/network issue or invalid config. App stays usable; suggestions fall back to local copy. |
| `npm run smoke` fails on robots/sitemap base URL | Base URL passed to smoke vs `SITE_URL` (localhost vs 127.0.0.1, http vs https, trailing slash) | Run smoke against the exact `SITE_URL` origin; check redirects/TLS at proxy. |
| Need to roll back | Railway Deployments history; recent merges to `main` | Redeploy previous good deployment in Railway or revert the commit/PR on `main`; then rerun smoke and verify `version`. |

## Logs and debugging

- Railway → service → **Deployments / Logs**; or `railway logs`.
- Format: one JSON object per line on stdout (`ts`, `level`, `msg`, plus request
  fields `method`, `path`, `status`, `durationMs`, `requestId`). Errors add a
  concise error message; tokens/bodies/headers/query strings are never logged.
- Correlate a user report with the `X-Request-Id` response header.
- Graceful shutdown: `SIGTERM`/`SIGINT` logs `shutdown` then `shutdown complete`
  (or a warning if connections were force-closed after ~10 s).

## Secrets and access

- Live deployment, Railway project/domain/env changes and Supabase setup are
  performed by the orchestrator after PR merge — never commit credentials.
- Supabase provisioning output lives outside the repo at
  `~/.config/saber/supabase.env` (mode 600). Only `SUPABASE_URL` and the public
  `SUPABASE_ANON_KEY` are copied to Railway; database password, access token and
  service-role keys stay out of the app environment.
- Rotate a leaked anon key via Supabase and update Railway variables; anon keys
  are public by design, but abuse is controlled by RLS and the rate limiter.
