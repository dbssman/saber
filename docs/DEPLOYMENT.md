# Saber — Deployment (Railway + Docker)

**Live:** https://web-production-66af03c7.up.railway.app — Railway project
`saber` / service `web`, source GitHub `dbssman/saber` `main`. The app runs as
one zero-dependency Node 22 process with a SQLite database on a persistent
volume. Custom backend details: [docs/BACKEND.md](BACKEND.md). Runbook:
[docs/OPERATIONS.md](OPERATIONS.md).

## What ships in this repo

| File | Purpose |
|---|---|
| `Dockerfile` | `node:22-alpine` image, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080`, `DATA_DIR=/data`, copies `package.json`, `src/`, `public/`, creates writable `/data`, runs as `USER node`, `EXPOSE 8080`, `HEALTHCHECK` against `/api/health`. No package installation step (zero runtime dependencies). |
| `.dockerignore` | Keeps `.git`, `node_modules`, `shots`, `.playwright-mcp`, `.env*`, `content/`, `docs/`, `tests/`, `assets/`, `scripts/`, local `.data`/`data` and editor/OS junk out of the image context. |
| `railway.json` | Railway config-as-code: builder `DOCKERFILE`, `dockerfilePath: Dockerfile`, healthcheck `/api/health` (30 s), restart policy `ON_FAILURE` with max 3 retries. |
| `.env.example` | Documented runtime env vars; no secrets. |
| `src/server.js` / `src/config.js` | Static PWA/SEO server + custom backend routes (`/api/auth/*`, `/api/sync`, `/api/suggestions`, `/api/groups...`), security headers + strict self-only CSP, gzip, caching, structured logs, graceful shutdown. |
| `src/db.js` + `src/migrations/001_init.sql` | Built-in `node:sqlite` persistence and idempotent schema migrations. |
| `src/auth.js` | Google OAuth + OIDC verification + opaque HttpOnly cookie sessions. |
| `src/sync.js` | Score/progress settings/presets/tournaments sync merge rules. |
| `src/groups.js` | Live groups API with persistent rooms and finished match scores. |
| `scripts/smoke.js` | Zero-dependency live smoke test (`npm run smoke -- <baseUrl>`). |
| `.github/workflows/ci.yml` | Node 22 CI: `npm test` (includes `tests/backend.test.js` and `tests/production.test.js`) + strict question bank validation/rework checks. |

## Railway deployment

Railway runs the `Dockerfile` from `railway.json` and injects `PORT` at runtime.
The server binds `HOST` (defaults to `0.0.0.0` when `NODE_ENV=production`) and
`PORT`. Do **not** set `PORT` manually.

### Service variables

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SITE_URL` | `https://web-production-66af03c7.up.railway.app` (or custom domain) |
| `DATA_DIR` | `/data` (must match the Railway volume mount path) |
| `LOG_LEVEL` | `info` (optional; `silent` disables logs) |
| `GOOGLE_CLIENT_ID` | Google OAuth Web client id (optional; enables sign-in with the secret below) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Web client secret (server-only; never exposed via `/api/config` or logs) |
| `COOKIE_SECURE` | optional `1`/`0`; auto-detects `https://` from `SITE_URL` (leave unset in production) |

`HOST` and `PORT` stay unset on Railway. Attach **one Railway volume mounted at
`/data`** to the `web` service so `saber.sqlite` (plus WAL files) survives
deploys and restarts. Enable Railway volume backups (daily + weekly) or take
scheduled SQLite backups.

### Google OAuth setup (live sign-in)

1. In Google Cloud Console create an OAuth 2.0 Web application client.
2. Add authorized redirect URI:
   `https://web-production-66af03c7.up.railway.app/api/auth/google/callback`
   (plus `http://localhost:4173/api/auth/google/callback` for local testing).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on Railway and redeploy.
4. Verify `GET /api/config` returns `{ "ok": true, "authEnabled": true,
   "provider": "google" }` and complete a real sign-in; `/api/auth/me` should
   return the Google profile via an HttpOnly `saber_session` cookie.

Without Google credentials, `authEnabled:false` and the app remains fully
playable local-only. The custom backend auth/sessions/sync/suggestions/groups
still work anonymously; signed-in features require the Google client.

### Domain setup and custom domain

1. Railway service → **Settings → Networking → Custom Domain**, add the DNS
   records Railway shows; TLS is issued automatically.
2. Update `SITE_URL=https://<custom-domain>` and redeploy so canonical/hreflang/
   OG/Twitter/JSON-LD, `robots.txt`, `sitemap.xml` and the OAuth redirect URI
   use the new origin. Add the new callback URI to the Google OAuth client.
3. Re-run `npm run smoke -- https://<custom-domain>`.

### Static hosts

`public/` is a static PWA (solo play works offline), but auth, sync,
suggestions, groups and score persistence require the Node custom backend.
Static hosting needs `manifest.webmanifest` as `application/manifest+json`,
`sw.js` with `Cache-Control: no-cache`, and regenerated SEO files via
`SITE_URL=https://your.domain npm run seo:build`.

## Environment variable matrix

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | production: `production` | `development` | Production defaults host `0.0.0.0`, enables info logs and full security headers (HSTS only on HTTPS requests). `test` forces silent logs. |
| `PORT` | provided by Railway | `4173` (Docker: `8080`) | Railway injects it; invalid/out-of-range values fall back to `4173`. |
| `HOST` | optional | `127.0.0.1` dev · `0.0.0.0` production | Leave unset on Railway/Docker. |
| `SITE_URL` | production: `https://<domain>` | `http://localhost:<PORT>`; `https://$RAILWAY_PUBLIC_DOMAIN` in production if set | Public origin for SEO plus Google OAuth redirect URI. |
| `DATA_DIR` | production: `/data` | empty | Directory holding `saber.sqlite`; Docker sets `/data`; mount the Railway volume here. |
| `DATABASE_PATH` | optional | empty | Full path override; `:memory:` for ephemeral runs/tests. |
| `GOOGLE_CLIENT_ID` | optional | empty | Enables Google login only together with the secret. |
| `GOOGLE_CLIENT_SECRET` | optional | empty | Server-only OAuth secret; never sent to browsers. |
| `COOKIE_SECURE` | optional | auto from `SITE_URL` https | Override Secure cookie detection (`1`/`true` or `0`/`false`). |
| `LOG_LEVEL` | optional | `info` | `debug`, `info`, `warn`, `error`, `silent`. Single-line JSON stdout. |
| `RAILWAY_PUBLIC_DOMAIN` | auto (Railway) | — | Used as `SITE_URL` fallback in production when `SITE_URL` is unset. |

## Healthcheck and runtime behaviour

`GET /api/health` (fast, `Cache-Control: no-store`, no external calls):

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
  rooms loaded from SQLite.
- `GET /api/config` returns only `{ ok, authEnabled, provider: "google" }`.
- Request timeouts: 30 s request / 15 s headers. Graceful shutdown on
  `SIGTERM`/`SIGINT` stops accepting connections, closes idle keep-alive
  sockets, logs `shutdown`/`shutdown complete`, force-closes after ~10 s, and
  closes the SQLite database.

### Security headers, compression and caching

- Every response carries `Content-Security-Policy` (strict self-only
  `connect-src 'self'`; Google avatar images allowed in `img-src`),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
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

1. **Pull requests** → GitHub Actions on Node 22: `npm test` (syntax, logic,
   units, server, groups, features, SEO, PWA, questions, auth, backend,
   production hardening/deploy) + `npm run questions:validate -- --strict` +
   `npm run questions:rework -- --check --strict`.
2. **Merge to `main`** → Railway GitHub integration auto-deploys the commit.
3. **Post-deploy**: `npm run smoke -- https://<domain>`; verify `/api/health`
   and `/api/config`; check sign-in when Google credentials are set.
4. **Secrets**: none in the repo; Google client secret and Railway variables
   live only in Railway. SQLite lives on the `/data` volume.

## Local Docker run and smoke test

```bash
docker build -t saber .
docker run --rm -p 8080:8080 \
  -e SITE_URL=http://localhost:8080 \
  -v saber-data:/data \
  saber

# another terminal
curl -s http://localhost:8080/api/health
npm run smoke -- http://localhost:8080
```

Without Docker:

```bash
DATA_DIR=/tmp/saber-data NODE_ENV=production HOST=127.0.0.1 PORT=8080 SITE_URL=http://127.0.0.1:8080 \
  node src/server.js
node scripts/smoke.js http://127.0.0.1:8080
```

## Rollback

- **Railway dashboard**: service → Deployments → previous good deployment →
  Redeploy. The SQLite volume is kept; schema migrations are additive and
  idempotent.
- **Git**: revert the offending commit/PR on `main`; Railway redeploys.
- **Env-only incident**: fix variables and restart/redeploy (e.g. clear Google
  credentials to return to local-only auth without losing data).
- **Data restore**: restore the `/data` volume from a Railway backup, or stop
  writes and copy `saber.sqlite` (plus `-wal`/`-shm` if present) off the volume.

## Scaling notes

- One replica is required while SQLite + in-memory rate limiting are used.
  Static content and gzip caches are in-memory per process.
- Rate limiting for `POST /api/suggestions` is per instance (30/10 min/IP);
  auth/session writes are in SQLite. SQLite uses WAL + busy timeout for
  single-node concurrency.
- `GET /api/health` makes no external/DB network calls; it reads SQLite
  synchronously from the local volume.

## Related docs

- [docs/BACKEND.md](BACKEND.md) — custom backend schema, auth, sync, groups.
- [docs/OPERATIONS.md](OPERATIONS.md) — runbook, env checklist, incident steps.
- [docs/SEO.md](SEO.md) · [docs/PWA.md](PWA.md).
