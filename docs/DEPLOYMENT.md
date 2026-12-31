# Saber — Deployment (Railway + Docker)

**Live:** https://web-production-66af03c7.up.railway.app — Railway project
`saber` / service `web`, source GitHub `dbssman/saber` `main`, with a Railway
**Postgres** service in the same project. Custom backend details:
[docs/BACKEND.md](BACKEND.md). Runbook: [docs/OPERATIONS.md](OPERATIONS.md).

## What ships in this repo

| File | Purpose |
|---|---|
| `Dockerfile` | `node:22-alpine` image, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080`, copies `package.json` + `package-lock.json`, installs production dependency (`npm ci --omit=dev`, i.e. `pg`), copies `src/` + `public/`, runs as `USER node`, `EXPOSE 8080`, `HEALTHCHECK` against `/api/health`. |
| `.dockerignore` | Keeps `.git`, `node_modules`, `shots`, `.playwright-mcp`, `.env*`, `content/`, `docs/`, `tests/`, `assets/`, `scripts/` and editor/OS junk out of image context; keeps `package-lock.json`. |
| `railway.json` | Railway config-as-code: builder `DOCKERFILE`, `dockerfilePath: Dockerfile`, healthcheck `/api/health` (30 s), restart policy `ON_FAILURE` with max 3 retries. |
| `.env.example` | Documented runtime env vars; no secrets. |
| `src/server.js` / `src/config.js` | Static PWA/SEO server + custom backend routes (`/api/auth/*`, `/api/sync`, `/api/suggestions`, `/api/groups...`), security headers + strict self-only CSP, gzip, caching, structured logs, graceful shutdown. |
| `src/db.js` + `src/migrations/001_init.sql` | PostgreSQL (`pg`) pool wrapper and idempotent migrations. |
| `src/auth.js` | Google OAuth + OIDC verification + opaque HttpOnly cookie sessions. |
| `src/sync.js` | Transactional score/progress settings/presets/tournaments sync merge rules. |
| `src/groups.js` | Live groups API with PostgreSQL-persisted rooms and finished match scores. |
| `scripts/smoke.js` | Live smoke test (`npm run smoke -- <baseUrl>`). |
| `.github/workflows/ci.yml` | Node 22 CI: `npm ci`, `npm test` (includes `tests/backend.test.js` with pg-mem + `tests/production.test.js`) + strict question validation/rework checks. |

## Railway deployment

The app runs as a Node service (`web`) and uses a Railway Postgres service in
the same project over private networking. Railway injects `PORT`; the server
binds `HOST` (`0.0.0.0` in production) and `PORT`. Do **not** set `PORT`.

### Service variables (`web`)

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SITE_URL` | `https://web-production-66af03c7.up.railway.app` (or custom domain) |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway reference variable to the Postgres service) |
| `LOG_LEVEL` | `info` (optional; `silent` disables logs) |
| `GOOGLE_CLIENT_ID` | Google OAuth Web client id (optional; enables sign-in with the secret below) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Web client secret (server-only; never exposed via `/api/config` or logs) |
| `COOKIE_SECURE` | optional `1`/`0`; auto-detects `https://` from `SITE_URL` (leave unset in production) |
| `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_NIF`, `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL` | Legal operator identity rendered on `/legal`, `/privacy`, `/terms`, `/delete-account`, `/contact` and their Spanish versions; empty values show clearly marked placeholders naming the env var |
| `LEGAL_PRIVACY_EMAIL`, `LEGAL_SECURITY_EMAIL` | Optional dedicated addresses; fall back to `LEGAL_CONTACT_EMAIL` when empty |
| `LEGAL_DPO_NAME`, `LEGAL_DPO_EMAIL` | Optional Data Protection Officer; when empty the privacy policy states no DPO is appointed |
| `ANALYTICS_ENABLED`, `ADS_ENABLED` | Off by default. Leave `false` at launch; when set to `true`, `/api/config` advertises the consent category and `public/consent.js` requires explicit prior consent (Accept all / Reject all / granular settings) before optional storage/scripts may run |

`HOST` and `PORT` stay unset on Railway. The Postgres service is private
(`postgres.railway.internal`); do not create a public TCP proxy unless needed
for external admin tooling.

### Google OAuth setup (live sign-in)

1. In Google Cloud Console create an OAuth 2.0 Web application client.
2. Add authorized redirect URI:
   `https://web-production-66af03c7.up.railway.app/api/auth/google/callback`
   (plus `http://localhost:4173/api/auth/google/callback` for local testing).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on `web` and redeploy.
4. Verify `GET /api/config` returns `{ "ok": true, "authEnabled": true,
   "provider": "google" }` and complete a real sign-in; `/api/auth/me` should
   return the Google profile via an HttpOnly `saber_session` cookie.

Without Google credentials, `authEnabled:false` and the app remains fully
playable local-only. Anonymous suggestions and group rooms still persist in
Postgres; signed-in features require the Google client.

### Domain setup and custom domain

1. Railway service → **Settings → Networking → Custom Domain**, add the DNS
   records Railway shows; TLS is issued automatically.
2. Update `SITE_URL=https://<custom-domain>` and redeploy so canonical/hreflang/
   OG/Twitter/JSON-LD, `robots.txt`, `sitemap.xml` and the OAuth redirect URI
   use the new origin. Add the new callback URI to the Google OAuth client.
3. Re-run `npm run smoke -- https://<custom-domain>`.

### Static hosts

`public/` is a static PWA (solo play works offline), but auth, sync,
suggestions, groups and score persistence require the Node custom backend plus
PostgreSQL. Static hosting needs `manifest.webmanifest` as
`application/manifest+json`, `sw.js` with `Cache-Control: no-cache`, and
regenerated SEO files via `SITE_URL=https://your.domain npm run seo:build`.

## Environment variable matrix

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | production: `production` | `development` | Production defaults host `0.0.0.0`, enables info logs and full security headers (HSTS only on HTTPS requests). `test` forces silent logs. |
| `PORT` | provided by Railway | `4173` (Docker: `8080`) | Railway injects it; invalid/out-of-range values fall back to `4173`. |
| `HOST` | optional | `127.0.0.1` dev · `0.0.0.0` production | Leave unset on Railway/Docker. |
| `SITE_URL` | production: `https://<domain>` | `http://localhost:<PORT>`; `https://$RAILWAY_PUBLIC_DOMAIN` in production if set | Public origin for SEO plus Google OAuth redirect URI. |
| `DATABASE_URL` | production: Postgres URL | empty | Railway Postgres reference `${{Postgres.DATABASE_URL}}`. Empty uses the in-process `pg-mem` dev/test engine (devDependencies installed). |
| `DATABASE_SSL` / `PGSSLMODE` | optional | unset | Set `require` when TLS is needed (private Railway networking does not require it). |
| `GOOGLE_CLIENT_ID` | optional | empty | Enables Google login only together with the secret. |
| `GOOGLE_CLIENT_SECRET` | optional | empty | Server-only OAuth secret; never sent to browsers. |
| `COOKIE_SECURE` | optional | auto from `SITE_URL` https | Override Secure cookie detection (`1`/`true` or `0`/`false`). |
| `LOG_LEVEL` | optional | `info` | `debug`, `info`, `warn`, `error`, `silent`. Single-line JSON stdout. |
| `RAILWAY_PUBLIC_DOMAIN` | auto (Railway) | — | Used as `SITE_URL` fallback in production when `SITE_URL` is unset. |
| `LEGAL_OPERATOR_NAME` / `LEGAL_OPERATOR_NIF` / `LEGAL_OPERATOR_ADDRESS` / `LEGAL_CONTACT_EMAIL` | legal pages | empty (placeholder shown) | Required owner decisions before commercial publication; see `.env.example` and `docs/LEGAL_PRIVACY.md`. |
| `LEGAL_PRIVACY_EMAIL` / `LEGAL_SECURITY_EMAIL` | optional | fall back to `LEGAL_CONTACT_EMAIL` | Dedicated privacy/security contacts. |
| `LEGAL_DPO_NAME` / `LEGAL_DPO_EMAIL` | optional | empty | Optional DPO; empty discloses no DPO appointed. |
| `ANALYTICS_ENABLED` / `ADS_ENABLED` | optional | `false` | Non-essential consent categories; keep false at launch. `/api/config` exposes `consent: { version, analytics, ads }`. |

## Startup and migrations

At startup `src/server.js` opens the PostgreSQL pool and runs idempotent
migrations from `src/migrations/*.sql` before accepting requests
(`startServer` awaits `db.ready`). Schema creation uses `IF NOT EXISTS`; new
migrations get the next numeric prefix and are recorded in
`schema_migrations`. A connection failure prevents startup so Railway's
healthcheck reports the failure instead of silently losing data.

## Healthcheck and runtime behaviour

`GET /api/health` (fast, `Cache-Control: no-store`):

```json
{
  "ok": true,
  "app": "saber",
  "now": 1767225600000,
  "version": "1.5.0",
  "uptime": 42,
  "groups": 0,
  "features": { "auth": false, "suggestions": true, "groups": true, "sync": true }
}
```

- `features.auth` reflects whether `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`
  are both configured; `features.sync` is true (endpoint requires a session);
  `features.groups` is true and `groups` is the count of active persistent
  rooms loaded from Postgres.
- `GET /api/config` returns only `{ ok, authEnabled, provider: "google" }`.
- Request timeouts: 30 s request / 15 s headers. Graceful shutdown on
  `SIGTERM`/`SIGINT` stops accepting connections, closes idle keep-alive
  sockets, logs `shutdown`/`shutdown complete`, force-closes after ~10 s, and
  closes the PostgreSQL pool.

### Legal pages, consent and retention

- Server-rendered bilingual legal routes (GET/HEAD, `Cache-Control: no-cache`,
  `Content-Language`): `/legal` & `/es/aviso-legal`, `/privacy` &
  `/es/privacidad`, `/cookies` & `/es/cookies`, `/terms` & `/es/terminos`,
  `/delete-account` & `/es/eliminar-cuenta`, `/contact` & `/es/contacto`.
  Each has self-canonical, hreflang EN/ES/x-default, OG/Twitter and WebPage
  JSON-LD built from `SITE_URL`; sitemap and robots list all routes.
- `/api/config` returns `{ ok, authEnabled, provider: "google", consent: {
  version, analytics, ads } }`. With both flags false (launch) no cookie
  banner is shown or stored; the client consent manager is ready for future
  analytics/ads (equal Accept all/Reject all, granular settings, withdrawal,
  consent proof in `saber.consent.v1`).
- Retention cleanup (`src/retention.js`) runs at startup and every 6 hours:
  expired sessions/OAuth transactions/groups, `group_matches` after 30 days,
  suggestions after 12 months (pending/rejected) or 24 months (approved), and
  accounts inactive for 24 months (cascading data and suggestions).
- `DELETE /api/auth/account` deletes account-linked suggestions and the user in
  one transaction; `GET /api/auth/export` remains the JSON export path.

### Security headers, compression and caching

- Every response carries `Content-Security-Policy` (strict self-only
  `connect-src 'self'`; Google avatar images allowed in `img-src`),
  `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy:
  same-origin-allow-popups`, and `Strict-Transport-Security` only on HTTPS.
- Auth cookies are `HttpOnly`, `SameSite=Lax`, `Path=/` (transaction cookie
  `Path=/api/auth`), `Secure` on HTTPS. Session tokens are stored only as
  SHA-256 hashes. No tokens/secrets in JS storage, URLs or logs.
- gzip for compressible responses > 1024 bytes; `Vary: Accept-Encoding`;
  HEAD matches GET headers without body.
- Cache policy: `no-cache` for HTML/JS/CSS/`sw.js`/manifest; 30-day public
  cache for fonts/icons/`og-image.png`; `no-store` for all `/api/*` responses.

### Logs

One structured JSON line per request on stdout (`ts`, `level`, `msg`,
`method`, `path`, `status`, `durationMs`, `requestId`) — query strings, bodies,
headers, cookies and tokens are never logged. `X-Request-Id` is returned.

## CI/CD flow

1. **Pull requests** → GitHub Actions on Node 22: `npm ci`, `npm test`
   (syntax, logic, units, server, groups, features, SEO, PWA, questions, auth,
   backend, production hardening/deploy) +
   `npm run questions:validate -- --strict` +
   `npm run questions:rework -- --check --strict`.
2. **Merge to `main`** → Railway GitHub integration auto-deploys the commit.
3. **Post-deploy**: `npm run smoke -- https://<domain>`; verify `/api/health`
   and `/api/config`; check sign-in when Google credentials are set.
4. **Secrets**: none in the repo; `GOOGLE_CLIENT_SECRET`, `DATABASE_URL` and
   other Railway variables live only in Railway.

## Local run and smoke test

```bash
# Dev/test without Postgres uses in-process pg-mem (install devDependencies first)
npm install
NODE_ENV=development PORT=4173 node src/server.js

# Or against a real local Postgres
DATABASE_URL=postgresql://localhost:5432/saber node src/server.js
npm run smoke -- http://localhost:4173
```

Docker:

```bash
docker build -t saber .
docker run --rm -p 8080:8080 \
  -e SITE_URL=http://localhost:8080 \
  -e DATABASE_URL=postgresql://host.docker.internal:5432/saber \
  saber
```

## Rollback

- **Railway dashboard**: service → Deployments → previous good deployment →
  Redeploy. Postgres data is untouched; migrations are additive and idempotent.
- **Git**: revert the offending commit/PR on `main`; Railway redeploys.
- **Env-only incident**: fix variables and restart/redeploy (e.g. clear Google
  credentials to return to local-only auth without losing data; fix
  `DATABASE_URL` reference if the Postgres service was recreated).
- **Data restore**: use Railway Postgres backups or `pg_dump`/`psql` restore.

## Scaling notes

- Multiple `web` replicas can share Postgres (sessions/groups/sync/suggestions
  are all in Postgres). The only per-instance state is the in-memory
  suggestions rate limiter (30/10 min/IP) and static/gzip memory caches; keep
  one replica or move rate limiting to a shared store before scaling out.
- PostgreSQL handles concurrent group/room updates; keep `DATABASE_URL` on the
  private Railway network.
- `GET /api/health` reads the current group count and runs expired-room
  cleanup against PostgreSQL; keep the connection pool warm (server startup
  already connects).

## Related docs

- [docs/BACKEND.md](BACKEND.md) — custom backend schema, auth, sync, groups.
- [docs/OPERATIONS.md](OPERATIONS.md) — runbook, env checklist, incident steps.
- [docs/SEO.md](SEO.md) · [docs/PWA.md](PWA.md).
