# Saber — Deployment (Railway + Docker)

Status: deployed 2026-12-30 (PR #12; includes PRs #16–#17 and PR #19 Groups feature; latest deployment `8a291fc2-76f5-4273-bbdd-caf36bc634d9` from `af33e57`). **Live:** https://web-production-66af03c7.up.railway.app
— Railway project `saber` / service `web`, source GitHub `dbssman/saber` `main`
(Docker builder via `railway.json`), env `NODE_ENV=production`,
`SITE_URL=https://web-production-66af03c7.up.railway.app`, `LOG_LEVEL=info`;
Supabase env vars are not set yet (see `docs/SUPABASE.md`). Verify with
`npm run smoke -- https://web-production-66af03c7.up.railway.app`; see
[docs/REPORT.md](REPORT.md) and [docs/OPERATIONS.md](OPERATIONS.md).

## What ships in this repo

| File | Purpose |
|---|---|
| `Dockerfile` | `node:22-alpine` image, `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=8080`, copies only `package.json`, `src/`, `public/`, runs as `USER node`, `EXPOSE 8080`, `HEALTHCHECK` against `/api/health`. No package installation step (zero runtime dependencies). |
| `.dockerignore` | Keeps `.git`, `node_modules`, `shots`, `.playwright-mcp`, `.env*`, `content/`, `docs/`, `tests/`, `assets/`, `supabase/`, `scripts/` and editor/OS junk out of the image context. |
| `railway.json` | Railway config-as-code (`$schema: https://railway.com/railway.schema.json`): builder `DOCKERFILE`, `dockerfilePath: Dockerfile`, healthcheck `/api/health` (30 s), restart policy `ON_FAILURE` with max 3 retries. |
| `.env.example` | Documented runtime env vars; no secrets. |
| `src/server.js` / `src/config.js` | Production host/port defaults, security headers + CSP, gzip, cache policy, structured request logs, request timeouts, graceful shutdown, extended `/api/health`. |
| `scripts/smoke.js` | Zero-dependency live smoke test (`npm run smoke -- <baseUrl>`). |
| `.github/workflows/ci.yml` | Node 22 CI: `npm test` (includes `tests/production.test.js`) + strict question bank validation/rework checks. |

The app is a single Node 22 process serving `public/` plus SEO routes
(`/`, `?lang=es`, `/robots.txt`, `/sitemap.xml`) and APIs (`/api/health`,
`/api/config`, `/api/suggestions`, `/api/groups...`). Live groups are in-memory
per process (rooms reset on restart, no database); there is no build step and
no database.

## Railway deployment

Railway runs the `Dockerfile` from `railway.json` and injects `PORT` at runtime.
The server binds `HOST` (defaults to `0.0.0.0` when `NODE_ENV=production`) and
`PORT` (Railway-provided, or the Docker `ENV PORT=8080` fallback when running
the image locally). Do **not** set `PORT` manually on Railway.

### Option A — Railway dashboard (GitHub connect, recommended)

1. In Railway: **New Project → Deploy from GitHub repo** → pick
   `dbssman/saber` → production branch `main`.
2. Railway detects `railway.json` + `Dockerfile` (builder `DOCKERFILE`). Leave
   the build/start commands empty.
3. **Variables** (service → Variables):

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `SITE_URL` | `https://<railway-domain>` (set after generating the domain) |
   | `SUPABASE_URL` | optional — omit/empty until the Supabase project is unblocked |
   | `SUPABASE_ANON_KEY` | optional — public anon/publishable key only |
   | `LOG_LEVEL` | optional, default `info` (`silent` disables logs) |

   `HOST` and `PORT` stay unset (`HOST` defaults to `0.0.0.0` in production;
   `PORT` is injected by Railway).
4. **Settings → Networking → Generate Domain** to get
   `https://<service>.up.railway.app`. If you generated the domain after the
   first deploy, update `SITE_URL` to that origin and redeploy.
5. **Settings → Deployments**: healthcheck is read from `railway.json`
   (`/api/health`, timeout 30 s); restarts are `ON_FAILURE` up to 3 retries.
6. Confirm the deployment log shows
   `{"msg":"listening","url":"http://0.0.0.0:<port>",...}` and
   `GET /api/health` returns `200` with `ok:true, app:"saber", version`.

### Option B — Railway CLI

```bash
railway login
railway link                     # or: railway init (create a new project)
railway up                       # deploy the current checkout (Dockerfile)
railway variables --set "NODE_ENV=production" --set "SITE_URL=https://<domain>"
railway domain                   # or generate/attach the domain in the dashboard
railway logs                     # structured JSON request logs
```

If the CLI is already linked to a service with a GitHub source, pushing to
`main` triggers deploys automatically; `railway up` is for manual/uploads.

### Option C — Railway MCP / agent tooling

The orchestrator can create/link the project, set variables and deploy via the
Railway MCP/CLI. The repository already contains everything Railway needs
(`railway.json`, `Dockerfile`); no extra build configuration is required.

### Domain setup and custom domain

1. Railway service → **Settings → Networking → Custom Domain**, enter the
   domain and add the DNS record Railway shows (CNAME to the Railway target,
   plus the TXT/ownership record if prompted). TLS is issued automatically by
   Railway.
2. Update `SITE_URL=https://<custom-domain>` in the service variables and
   redeploy (or restart) so canonical/hreflang/Open Graph/Twitter/JSON-LD and
   generated `robots.txt` / `sitemap.xml` use the new origin.
3. If Supabase Auth is configured: update Supabase **Authentication → URL
   Configuration** (Site URL + redirect URLs `https://<custom-domain>/**`) and
   the Google OAuth client's authorized redirect URI (the Supabase callback
   `https://<ref>.supabase.co/auth/v1/callback` stays the same; add the new
   app origin to allowed redirect URLs). See [docs/SUPABASE.md](SUPABASE.md).
4. Re-run `npm run smoke -- https://<custom-domain>`.

### Static hosts

`public/` is a complete static app. For static hosting (no Node runtime):

```bash
SITE_URL=https://your.domain npm run seo:build   # regenerates public/robots.txt + public/sitemap.xml
```

Commit/deploy `public/` (the runtime `SITE_URL` head injection and `?lang=es`
server-side metadata only work behind `src/server.js`; the raw `index.html`
keeps the documented placeholder origin). Configure the host to serve
`manifest.webmanifest` as `application/manifest+json` and `sw.js` with
`Cache-Control: no-cache` (the Node server does both automatically).

## Environment variable matrix

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | production: `production` | `development` | `production` sets host default `0.0.0.0`, enables info logging and full security header set (HSTS only on HTTPS requests). `test` forces silent logs. |
| `PORT` | provided by Railway | `4173` (Docker image: `8080`) | Railway injects it; never hardcode on Railway. Non-numeric/out-of-range values fall back to `4173` instead of crashing. |
| `HOST` | optional | `127.0.0.1` dev · `0.0.0.0` production | Leave unset on Railway/Docker. Override for local production-like runs. |
| `SITE_URL` | production: `https://<domain>` | `http://localhost:<PORT>`; `https://$RAILWAY_PUBLIC_DOMAIN` in production if Railway sets it | Public origin for canonical, hreflang, OG/Twitter, JSON-LD, robots/sitemap. Update + redeploy after domain changes. |
| `SUPABASE_URL` | optional | empty | Paired with `SUPABASE_ANON_KEY`; empty disables auth/suggestions storage (local-only). When set, its origin (+ `wss://`) is automatically added to the CSP `connect-src`. |
| `SUPABASE_ANON_KEY` | optional | empty | **Public** anon/publishable key only (sent to browsers via `/api/config`). Never a service-role/secret key. |
| `LOG_LEVEL` | optional | `info` | `debug`, `info`, `warn`, `error` or `silent`. Silent is forced when `NODE_ENV=test`. Logs are single-line JSON on stdout. |
| `RAILWAY_PUBLIC_DOMAIN` | auto (Railway) | — | Used as `SITE_URL` fallback in production when `SITE_URL` is unset (no scheme). |

When `SUPABASE_URL` + `SUPABASE_ANON_KEY` are unconfigured (current blocker:
Supabase free-plan quota, see [docs/SUPABASE.md](SUPABASE.md)), the app stays
local-only, `/api/config` returns `authEnabled:false`, `/api/suggestions`
returns `202 local-only`, and the CSP has no Supabase origin.

## Healthcheck and runtime behaviour

`GET /api/health` (fast, `Cache-Control: no-store`, no upstream calls):

```json
{
  "ok": true,
  "app": "saber",
  "now": 1767225600000,
  "version": "1.5.0",
  "uptime": 42,
  "features": { "auth": false, "suggestions": true }
}
```

- `version` comes from `package.json`; `uptime` is process uptime in seconds;
  `features.auth` reflects whether Supabase is configured;
  `features.suggestions` reports that the suggestions API is available
  (202 local-only or stored when configured); `features.groups` is `true` and
  `groups` is the current in-memory room count.
- `railway.json` uses `/api/health` with `healthcheckTimeout: 30`.
- The Docker image also has a `HEALTHCHECK` using Node's built-in `fetch`.
- Request timeouts: 30 s request / 15 s headers. Graceful shutdown on
  `SIGTERM`/`SIGINT` stops accepting connections, closes idle keep-alive
  sockets, logs `shutdown`/`shutdown complete`, and force-closes remaining
  connections after ~10 s (exit 1 if forced).

### Security headers, compression and caching

- Every response (HTML, static, API, errors) carries:
  `Content-Security-Policy` (strict self-only policy; Supabase origin + websocket
  only when auth is configured), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`,
  `Cross-Origin-Opener-Policy: same-origin-allow-popups`, plus
  `Strict-Transport-Security: max-age=31536000; includeSubDomains` only on HTTPS
  requests (`req.socket.encrypted` or `X-Forwarded-Proto: https`).
  `X-Powered-By` is never sent.
- gzip for compressible responses > 1024 bytes (HTML/JS/CSS/JSON/SVG/XML/TXT/
  Webmanifest) when `Accept-Encoding` accepts gzip; `Vary: Accept-Encoding` is
  set on compressible responses; HEAD returns no body with the same headers
  (including compressed `Content-Length` when gzip applies). HTML injected with
  `SITE_URL` is compressed too.
- Cache policy: `no-cache` for HTML/JS/CSS/`sw.js`/manifest; 30-day public
  cache for fonts/icons/`og-image.png`; `no-store` for all `/api/*` JSON.
- CSP was verified in a real Chromium (Playwright) session: home renders,
  daily-mix estimate input + unit switch work, service worker registers,
  JSON-LD parses, zero console errors and zero `securitypolicyviolation`
  events.

### Logs

- One structured JSON line per request on stdout:
  `{"ts":"…","level":"info","msg":"request","method":"GET","path":"/","status":200,"durationMs":1.84,"requestId":"76368fbc1c75"}`.
  Only method, pathname (query strings/tokens/bodies/headers are never logged),
  status, durationMs and requestId. `X-Request-Id` is returned on the response.
- Startup logs `{"msg":"listening","url":"http://0.0.0.0:<port>","host":…,"port":…,"nodeEnv":"production","authEnabled":false}`
  plus a human-readable line for local operators.
- Disable request logs with `LOG_LEVEL=silent` (or `NODE_ENV=test`).

## CI/CD flow

1. **Pull requests** → GitHub Actions `.github/workflows/ci.yml` on Node 22:
   - `npm test` (syntax, logic, units, server, SEO, PWA, questions, auth,
     Supabase, production hardening/deploy tests)
   - `npm run questions:validate -- --strict`
   - `npm run questions:rework -- --check --strict`
2. **Merge to `main`** → Railway's GitHub integration auto-deploys the new
   commit (Dockerfile build + healthcheck `/api/health`). Merge only after CI is
   green.
3. **Railway PR environments (optional)**: enable PR deploys in Railway to get a
   temporary environment per PR (set `SITE_URL` to the PR domain; secrets
   stay in Railway variables, never in the repo). Useful for previewing UI/SEO
   changes before merge; solo app has no DB migrations to run.
4. **Post-deploy**: run `node scripts/smoke.js https://<domain>` (or
   `npm run smoke -- https://<domain>`). CI does not run the live smoke against
   production automatically; the orchestrator runs it after deploying.
5. **Secrets**: none in the repo. Supabase provisioning secrets live in
   `~/.config/saber/supabase.env` (mode 600) and Railway variables. Only the
   public anon key is exposed to the browser.

## Local Docker run and smoke test

```bash
# Build the production image (no npm install; zero dependencies)
docker build -t saber .

# Run it on port 8080 with SITE_URL matching the URL you will smoke
docker run --rm -p 8080:8080 \
  -e SITE_URL=http://localhost:8080 \
  saber

# In another terminal: health + full live smoke (10 checks)
curl -s http://localhost:8080/api/health
npm run smoke -- http://localhost:8080
```

Without Docker, production-mode local server:

```bash
NODE_ENV=production HOST=127.0.0.1 PORT=8080 SITE_URL=http://127.0.0.1:8080 \
  node src/server.js
node scripts/smoke.js http://127.0.0.1:8080
```

`scripts/smoke.js` checks: `/api/health` shape (`ok`, `app`, `version`,
`uptime`, `features`), `/` (doctype, meta description, canonical, JSON-LD
parses, manifest link, `pwa.js` service-worker registration), `/robots.txt`
(absolute sitemap with the base URL), `/sitemap.xml` (base URL + EN/ES URLs),
`/manifest.webmanifest` (icons), `/sw.js` (JS + `no-cache`),
`/og-image.png` (PNG 1200×630), `/api/config` (`authEnabled` boolean, no
service/secret keys), gzip (matches identity HTML + `Vary: Accept-Encoding`),
and security headers (CSP, nosniff, referrer-policy, permissions-policy, frame
protection). It prints one `ok`/`FAIL` line per check and exits `1` on any
failure.

## Rollback

- **Railway dashboard**: open the service → **Deployments** → select the last
  known-good deployment → **Redeploy** (the previous image/config is restored;
  environment variables stay as set, so also revert any bad variable change).
  Or disable auto-deploy / pause the service while investigating.
- **Git**: revert the offending PR/commit on `main` (`git revert <merge-commit>`,
  or **Revert** on the PR in GitHub). Merging the revert triggers a fresh
  Railway deploy from `main`.
- **Env-only incident** (e.g. wrong `SITE_URL`, broken Supabase config): fix the
  variable in Railway and redeploy/restart; no code rollback needed. Changing
  `SUPABASE_URL`/`SUPABASE_ANON_KEY` back to empty immediately returns the app
  to local-only mode.
- **Rollback verification**: run `npm run smoke -- https://<domain>` and confirm
  `/api/health` reports the expected `version` and `features`.

## Scaling notes

- One Railway replica is recommended for the solo app. Static content is
  served from memory/in-memory gzip cache per process; the server is otherwise
  stateless.
- **Rate limiting is in-memory per instance** (`POST /api/suggestions`: 30
  requests / 10 minutes per IP, keyed by `X-Forwarded-For` first hop or socket
  address). If you scale to multiple replicas, each replica has its own bucket,
  so effective limits multiply; move limiting to a shared store / Railway edge
  or configure `numReplicas: 1` while the limiter stays in-process.
- The SEO HTML cache and gzip file cache are small in-memory maps bounded per
  process (cleared/rebuilt on restart); no disk writes.
- Healthcheck `/api/health` never calls upstream services, so Railway
  healthchecks stay fast even if Supabase is unreachable.

## Related docs

- [docs/OPERATIONS.md](OPERATIONS.md) — runbook, env checklist, incident steps.
- [docs/SEO.md](SEO.md) — metadata, JSON-LD, sitemap/robots, static hosting.
- [docs/PWA.md](PWA.md) — manifest, service worker, cache/update flow.
- [docs/SUPABASE.md](SUPABASE.md) — project provisioning, Google OAuth, env.
