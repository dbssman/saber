# Saber — auth & progress sync architecture analysis

**Question:** in this AI era, does Supabase still make sense for Saber's Google
login and cross-device progress sync, or is it now reasonable to host our own
Postgres on Railway and build a small Rust backend (axum + sqlx + oauth2) for
auth and sync?

**Date:** 2026-12-30 · **Status:** analysis + recommendation (no code changed)

---

## Executive summary

**Recommendation: build the small Rust + Postgres backend on Railway now, behind
a flag, and retire the Supabase integration.** Do **not** pay for Supabase Pro
($25/mo minimum) or pause/delete another project just to free a Supabase Free
slot for Saber.

Reasons, in order of weight:

1. **The Supabase path is blocked and the blocker is structural.** The account
   already owns **2/2 active Free projects** (`app`, `production`), so Saber
   cannot be created on Free without touching another project. Supabase Free
   also **pauses projects after one week of inactivity**, has **no automatic
   backups**, and gives 500 MB DB / 50k MAU / 5 GB egress. Pro removes the pause
   and adds 7-day backups, but starts at **$25/mo** — a 5× jump over Saber's
   current Railway Hobby plan.
2. **Saber uses almost none of what Supabase bundles.** There is no
   email/password, magic link, MFA, SSO, storage, realtime, or edge-function
   requirement. The product needs **Google-only OIDC login**, a `users`/`profiles`
   row, a small JSON progress store, and the existing suggestion intake. With an
   API-only architecture, Postgres RLS/PostgREST are not even needed — the Rust
   service is the only DB client.
3. **A cookie-session Rust service is actually a security improvement for this
   PWA.** Today `public/auth.js` keeps Supabase access/refresh tokens in
   `localStorage` (`saber.auth.v1`) and talks directly to a third-party origin
   from the browser. A same-origin Rust API can keep the session in an
   **HttpOnly, Secure, SameSite=Lax** cookie, keep Google tokens server-side
   (never stored at all), and tighten CSP back to `'self'` with no Supabase
   origin or public anon key.
4. **One Postgres unlocks more than Supabase auth would.** The same database can
   later persist the currently in-memory group rooms (`src/groups.js`, 12 h TTL,
   lost on restart) and real daily answer distributions for Dive Log/crowd
   percentiles. The roadmap's big remaining items all want a real database;
   owning it avoids a second migration later.
5. **There is zero production auth data to migrate.** `docs/SUPABASE.md` confirms
   no project was created and no migration was applied; the live deployment has
   `authEnabled:false`. Switching now costs code cleanup only — switching after
   live users exist would cost a data migration.

**Where Supabase still wins:** zero auth operations, a mature GoTrue auth
service, and an already-written (mock-tested) client flow. If the only goal is
"Google login + suggestions this afternoon" and you can pause one of the other
Free projects, Supabase Free is a legitimate **stopgap** at $0/mo. It is a poor
foundation for progress sync and persistent groups because of the pause/quota
risk, missing backups, and $25/mo step-up. If Saber later needs multiple auth
methods (email/password, magic links, MFA, SSO), re-evaluate managed auth
(Supabase Pro, Auth0, Clerk).

**Effort:** a production-grade own backend (Google login + suggestions + progress
sync + client cutover + backups/ops) is roughly **6–9 focused engineer-days**
(§9). With AI coding agents the typing compresses to a few days, but live Google
OAuth verification, security tests, merge semantics, and backup-restore drills
remain human review work. The Supabase path was ~2–4 days from "live" *if* the
quota and Google credentials were resolved; the extra ~3–5 days buys ownership,
no $25/mo floor, and a database that also serves groups and crowd stats.

**Cost at Saber's scale:** stay on Railway Hobby (**$5/mo plan including $5 of
usage**). The workspace's current cycle has $2.48 usage so far / $3.62 projected
across all projects, so adding a small Rust service + Postgres will likely land
around **$5–10/month total** (and can stay at $5 if the static PWA moves to a
free Railway Static Website later). Supabase Pro alone would be **$25/month** on
top of Railway (~$30/month total), unless a different Free project is paused.

---

## 1. What exists today (verified 2026-12-30)

### 1.1 Live deployment and Railway state

| Item | Observed value |
|---|---|
| Live URL | `https://web-production-66af03c7.up.railway.app` |
| `GET /api/health` | `ok:true`, `app:"saber"`, `version:"1.5.0"`, `features.auth:false`, `features.suggestions:true`, `features.groups:true`, live `groups:5` |
| `GET /api/config` | `{"ok":true,"authEnabled":false,"supabaseUrl":"","supabaseAnonKey":""}` |
| Railway project / service | `saber` / one service `web` (Docker builder, `railway.json`, no volumes) |
| Railway workspace plan | `hobby` — $5/mo plan fee including $5 usage |
| Current billing cycle (2026-12-09 → 2027-01-09) | $2.48 usage so far, $3.62 projected, current bill $5 (workspace-wide; not Saber-only) |
| Previous invoices | $6.05 (Nov) and $7.65 (Oct) workspace-wide |
| Runtime env | `NODE_ENV=production`, `SITE_URL`, `LOG_LEVEL=info`; no Supabase vars |

The app is a zero-dependency Node 22 server (`src/server.js`) serving `public/`
plus `/api/health`, `/api/config`, `/api/suggestions`, and `/api/groups`. The
PWA, SEO head injection, service worker, and in-memory groups all live in that
one container. `Dockerfile` copies only `package.json`, `src/`, `public/`.

### 1.2 Current auth / sync code

| Area | State |
|---|---|
| Supabase project | **Not created**, migration **not applied** anywhere (`docs/SUPABASE.md`) |
| Blocker 1 | Supabase account owns **2/2 active Free projects** (`app` in `horsite`, `production` in `gatelit`); `POST /v1/projects` returns `entitlement_required` / `free_project_limit` |
| Blocker 2 | Google Cloud OAuth **client ID/secret not available yet** — live Google sign-in has never been exercised end-to-end |
| Code shipped in PR #11 | `supabase/migrations/20261230000001_saber_init.sql` (`profiles`, `question_suggestions`, RLS, grants, trigger), `supabase/config.toml`, `scripts/supabase/provision.js`, `/api/config`, `/api/suggestions` relay, `public/auth.js` (765 lines, PKCE against Supabase Auth REST), account UI in `public/app.js`, mock tests |
| Client session | Supabase access/refresh tokens in `localStorage` under `saber.auth.v1`; PKCE verifier in `sessionStorage`; browser calls `https://<ref>.supabase.co/auth/v1/*` directly |
| Progress | **Local-only** in `localStorage` key `saber.v1`: `lang`, `mix`, `lastDailyDate`, `streak`, `best`, `days`, `today` (full daily result), `adsToday`, `history` (last 80 compact runs), `metrics`. No sync code, no `runs` table |
| Suggestions | Stored locally first (`saber.suggestions.v1`), then best-effort `POST /api/suggestions`; server validates, rate-limits (30 req/10 min/IP, in-memory), verifies bearer via Supabase `/auth/v1/user`, relays to PostgREST |
| Live config | Unconfigured → app behaves as solo/local-only; sign-in pill opens "coming soon" modal with disabled Google button |

### 1.3 Existing plans / docs reviewed

- `docs/SUPABASE.md` — provisioning steps, Google OAuth setup, schema/RLS,
  API reference, client auth module, verification checklist, security notes,
  **Future work**: cross-device progress sync (`runs` / `feedback` tables) and
  explicit "merge local progress" flow; moderation tooling; rate limiter for
  multi-instance.
- `docs/PLAN.md` — Goals 5–7 (Supabase project, Google login, production
  hardening/Railway); records quota + Google credential blockers.
- `docs/DEPLOYMENT.md` / `docs/OPERATIONS.md` — Railway setup, env matrix,
  static-host notes, scaling notes (single replica; in-memory rate limiter),
  rollback, incident steps.
- `docs/ROADMAP.md` — Dive Log needs real counts ("tiny backend", Supabase or
  Cloudflare KV), groups need persistent storage (SQLite/Postgres) and
  accounts/device-independent identity; answer-suggestion review backend.
- `docs/WORKTREES.md`, `docs/REPORT.md`, `docs/PWA.md`, `docs/WEB_VS_NATIVE.md`
  — deployment history, PWA offline behaviour, web-first recommendation.
- Code inspected: `src/server.js`, `src/config.js`, `src/groups.js`,
  `public/auth.js`, `public/app.js`, `supabase/config.toml`, migration SQL,
  `.env.example`, `Dockerfile`, `railway.json`, `package.json`,
  `.github/workflows/ci.yml`.
- **No Rust/axum/sqlx/oauth2 or separate backend plan exists in the repo or
  issues/PRs.** The only "backend plan" is the Supabase Goals 5–6 work and the
  roadmap bullets above. This document is the first concrete backend proposal.

---

## 2. Requirements and workload profile

### 2.1 Functional requirements

- **Google-only sign-in** (no passwords, no email sending), EN/ES UI, PWA and
  mobile-first (390×844), graceful unconfigured/local-only mode, sign-out,
  account deletion/export eventually.
- **Progress sync** across devices without breaking offline solo play:
  streak/best/days, daily result (`today`, including answers/marks/items for the
  result and Dive Log view), compact run history (currently capped at 80),
  mix/language settings; an explicit first-sign-in "merge local progress" flow.
- **Question suggestions** (keep current API contract or equivalent; signed-in
  suggestions attach the user, guests allowed with `user_id = null`; moderation
  out-of-band).
- **Strict security headers/CSP**, no secrets or tokens in URLs/logs, zero
  runtime npm dependencies preserved on the Node side, no third-party requests
  required for solo play.
- **Resilience:** auth/sync outage must never break local play; offline writes
  queue and reconcile when online.

### 2.2 Scale / workload assumptions

Saber is an early indie PWA, not a large multi-tenant SaaS. Even an optimistic
launch is small for either option:

| Assumption | Estimate | Implication |
|---|---|---|
| MAU | 1k–10k early, 50k stretch | Both Supabase Free (50k MAU) and one small Rust service handle it; MAU is not the deciding limit |
| Daily sync writes | 1 `POST /api/sync` + a few record upserts per daily player; a few KB each | At 10k DAU: ~10k–100k small requests/day ≈ 1–2 req/s average, ~10–30 req/s peak |
| Read/write mix | Tiny reads/writes; no realtime requirement for auth/sync (groups poll every 1.5 s separately) | Single Postgres instance + 5–10 connection pool is ample |
| DB size | `daily_results`/`runs` ~0.2–1 KB/row; 10k DAU × 1 daily × 5 years ≈ 18M rows ≈ low single-digit GB before pruning; early stage < 100 MB | Supabase Free 500 MB holds early data; Railway Postgres volume 1–5 GB at $0.15/GB-mo is cheap |
| Payloads | Sync payload < 64 KB; suggestions ≤ 8 KB; OAuth redirects only | No streaming/object storage/CDN needs for API |
| Auth methods | Google OIDC only | `openid email profile` (non-sensitive Google scopes); no password hashing, email delivery, MFA, or SSO |

**Key insight:** neither option fails on raw scale at Saber's size. The real
differentiators are **quota/pause risk, cost floor, ownership, security model,
and what else the database unlocks**.

---

## 3. Options considered

| Option | What it means | Verdict |
|---|---|---|
| **A. Supabase Free** | Pause/delete one of the two other Free projects to free a slot; use existing PR #11 code; $0/mo | **Stopgap only.** Requires touching another project; pauses after 1 week inactivity; no automatic backups; 500 MB DB / 5 GB egress; no Pro-only session controls |
| **B. Supabase Pro** | Upgrade an org to $25/mo; create Saber there; use existing code | **Rejected for now.** $25/mo on top of Railway (~$30/mo total) for a 2-table feature; overkill bundle; lock-in remains |
| **C. Own Rust + Railway Postgres (recommended)** | Small axum + sqlx + oauth2/openidconnect service, Railway Postgres, same-origin cookie sessions, Node proxies `/api/auth/*` + `/api/sync` | **Recommended.** ≈ current Hobby cost, ownership, stronger browser token model, reusable Postgres for groups/crowd stats |
| **D. Self-hosted Supabase stack on Railway** | Run Postgres + GoTrue + PostgREST + Kong + Studio (+ Realtime/Storage) containers | **Reject.** 5+ services and much more RAM/ops than writing the ~4–6 endpoints Saber needs; worst of both worlds |
| **E. Managed auth SaaS (Auth0/Clerk/WorkOS) + Railway Postgres** | Offload auth to a specialist, own the data | **Not now.** Adds another vendor, cost, and still needs sync API; revisit only if Saber needs many auth methods/enterprise SSO |
| **F. SQLite on a Railway volume** | One Rust service + SQLite file | **Viable but not preferred.** Cheapest/simplest; harder multi-replica/concurrency story, weaker fit for persistent groups/crowd stats and backups/HA than Postgres |

Option C can be delivered incrementally:
- **MVP / phase 1:** Node `web` stays the public origin (static PWA, SEO,
  groups, health); add Rust `auth` service and `postgres` in the same Railway
  project; Node reverse-proxies auth/sync/suggestions to the private Rust
  service. No change to how the PWA is hosted or discovered.
- **Phase 2 (optional):** move static PWA to a Railway Static Website (free CDN)
  or let the Rust service serve static files; move suggestions and eventually
  groups into Rust/Postgres. Do not do this before auth/sync is stable — Railway
  Websites cannot proxy `/api/*` to an external service (`_redirects` explicitly
  does not support external 200 rewrites), and runtime SEO `SITE_URL` injection
  currently depends on Node.

---

## 4. Side-by-side comparison

### 4.1 Facts (from vendor docs/pricing/API as of 2026-12-30)

| Dimension | Supabase Cloud | Railway Hobby + own Rust/Postgres |
|---|---|---|
| Price | Free $0; **Pro from $25/mo** (includes $10 compute credit covering one Micro project; db-only Micro = $25/mo before overage); Team $599/mo | **$5/mo plan incl. $5 usage**; usage rates: RAM $10/GB-mo, CPU $20/vCPU-mo, volume $0.15/GB-mo, egress $0.05/GB |
| Free tier | **2 active projects limit** across orgs you own/admin; 500 MB DB; 50k MAU; 5 GB egress; 1 GB storage; 5 GB cached egress; shared CPU/500 MB RAM; **paused after 1 week inactivity**; **no automatic backups**; 1-day logs; community support | Railway Free: $0 with **$5 usage credit/mo**, 1 project, 3 services, each ≤1 vCPU/0.5 GB RAM, **1 replica**, 1 volume ≤0.5 GB, 1 bucket 10 GB, 3-day logs, **services & DB sleep after 5–10 min** without outbound traffic, 24 h image retention, no custom domains on containers; when credit runs out services stop. Static Websites are free with unmetered bandwidth on all plans |
| Auth capabilities | Supabase Auth (GoTrue): Google/OAuth providers, PKCE, JWT access + rotating refresh with reuse detection, admin dashboard, audit logs 24 h free / 7 d Pro; **session timeouts, single-session, leaked-password protection are Pro-only**; free 50k MAU / Pro 100k MAU then $0.00325/MAU | Build Google OIDC authorization-code + PKCE + state + nonce yourself with `oauth2`/`openidconnect`; issue opaque HttpOnly cookie sessions stored hashed in Postgres; no password/email/MFA surface; you own all auth security bugs/CVE patching |
| Database | Postgres 17 (config), 500 MB free / 8 GB disk Pro; direct IPv6 connection or Supavisor pooler (IPv4 session:5432 / transaction:6543; transaction mode no prepared statements); dedicated pooler and IPv4 add-on are Pro+; PITR **$100/mo** for 7 days; backups 7 days Pro | Postgres template (SSL image), single node default; private WireGuard networking (`postgres.railway.internal`) with no public TCP proxy needed; Railway patches image; **you** own schema, queries, migrations, major upgrades (one-click), backups, HA conversion (optional), PITR (optional, billed as bucket storage + egress); **no published uptime SLA**; backups not scheduled by default outside Pro; volume backups expire: daily 6 d, weekly 27 d, monthly 89 d; Hobby max volume 5 GB; Pro max 1 TB |
| Scaling limits | API requests unlimited; compute vertical (Micro $10 → Small $15 → Medium $60 → …); 60 direct / 200 pooler connections on Micro; HA/read replicas on paid; auth scales managed | Hobby: up to 6 replicas, 48 vCPU/48 GB max per service, 50 services/project, 3 members; **stateless Rust service scales horizontally** if rate limiter/sessions are shared (sessions already in Postgres); Postgres is the single-writer bottleneck and needs vertical sizing/HA only if traffic grows far beyond Saber's scale; Static Websites free CDN at 28 edge locations |
| Lock-in | Postgres data is exportable, but auth client REST endpoints (`/auth/v1/authorize`, `/token?grant_type=pkce`, `/user`, `/logout`), anon key config, RLS policies tied to `auth.uid()`, `auth.users` FK/trigger, and provisioning script are Supabase-specific; migrating live users requires exporting provider identities (`sub`) and rewriting auth | Postgres licence is permissive (BSD/MIT-like); schema/standard SQL portable; Google OIDC is standard; Docker binary + `pg_dump` can move to any container host/managed Postgres; small Railway config lock-in (`railway.json`, internal DNS, volumes) | 
| Current Saber fit | Existing code ready for login/suggestions; **blocked by quota + Google creds**; progress sync not built; free pause/no-backups risky for accounts | Needs new service + migrations + client rewrite (~6–9 dev-days); fits existing Docker/Railway workflow; reuses one database for sync, suggestions, and eventually groups/crowd stats |
| PWA fit | Browser connects cross-origin to Supabase; CSP must allow Supabase origin + WSS; tokens in `localStorage`; PWA works offline for solo, auth/sync network-only | Same-origin cookie API; CSP can stay `'self'` (plus Google avatar images); HttpOnly cookie not readable by JS; offline queue/merge keeps PWA local-first; auth/sync outage leaves solo play intact |

### 4.2 Scorecard (weighted for Saber)

| Criterion | Weight | Supabase Free | Supabase Pro | Own Rust + Railway PG |
|---|---:|---|---|---|
| Monthly cost at Saber scale | 15% | 5/5 (if slot freed) | 2/5 ($25+) | 4/5 ($5–10 total) |
| Free-tier viability today | 15% | 1/5 (blocked 2/2, pause, no backups) | 4/5 (no pause, backups) | 4/5 (needs Hobby + backup setup; Free plan sleeps) |
| Ownership / data control | 15% | 2/5 | 2/5 | 5/5 |
| Auth security for Google-only PWA | 20% | 4/5 (mature auth, but tokens in localStorage + third-party origin) | 4/5 (+ session controls) | 4/5 (HttpOnly same-origin cookies stronger; implementation risk is on us; needs disciplined review) |
| Maintenance / ops burden | 15% | 5/5 | 4.5/5 | 3/5 (service + DB backups/migrations/deps) |
| Lock-in / portability | 10% | 2/5 | 2/5 | 5/5 |
| Scaling / headroom | 10% | 4/5 | 5/5 | 4/5 (ample at Saber size; HA manual) |
| **Rough weighted result** | | **~3.1** | **~3.4** | **~4.1** |

The score is illustrative, not arithmetic truth — but it shows why the answer
flips once **quota/pause, ownership, and browser token handling** are weighted
alongside "time to ship".

---

## 5. Cost analysis

### 5.1 Actual numbers

- **Today:** Railway Hobby bill is **$5/month** (plan fee includes $5 usage).
  Current cycle usage is **$2.48** at ~69% elapsed → **$3.62 projected** across
  the workspace, so Saber's current deployment alone is comfortably inside the
  included credit.
- **Supabase Free:** $0, but blocked for this account unless another active Free
  project is paused/deleted. Risks: project pause after 7 days idle (login and
  sync break until manually restored), no automated backups, 500 MB DB, no
  advanced session controls, 5 GB egress.
- **Supabase Pro:** **$25/month minimum** (one Micro project covered by $10
  compute credit). Total with existing Railway ≈ **$30/month** plus overages if
  MAU > 100k, egress > 250 GB, disk > 8 GB. Spend caps are on by default. PITR
  is another ~$100/month; custom domain $10/month.
- **Own Rust + Railway Postgres (Hobby):** estimate added usage:
  - Postgres: ~0.15–0.30 GB RAM × $10/GB-mo ≈ **$1.50–3.00** + 1 GB volume
    $0.15 + tiny CPU ≈ **$1.7–3.2/mo**.
  - Rust service: ~20–50 MB RSS ≈ **$0.20–0.50** + negligible CPU (idle
    axum/sqlx) + tiny egress.
  - Existing Node `web` remains ~current usage.
  - **Expected total workspace bill: $5–10/month**; at the low end (or with the
    static PWA on a free Railway Static Website) it can stay at the **$5** Hobby
    fee. Even doubling current usage keeps it well below Supabase Pro's $25.
- **Railway Free plan:** $0 with $5 credit, but services and databases sleep
  after 5–10 minutes without outbound traffic, 0.5 GB volume max, 0.5 GB RAM per
  service, 1 replica. Cold-starting a login redirect through a sleeping container
  + sleeping Postgres is a poor auth experience and risks the 500 MB volume cap
  later; keep Hobby. (Static Websites are the exception: free, edge-served, no
  sleeping even on Free.)

### 5.2 Cost over time and the honest "time is money" caveat

| 3-year rough cash cost | Supabase + Railway | Own Rust + Railway |
|---|---|---|
| Supabase Free (slot freed, no pause incidents) | ~$180 (Railway only) | — |
| Supabase Pro | ~$1,080 ($25 + $5 monthly) | — |
| Own (Hobby, $5–10/mo) | — | ~$180–360 |

Cash savings of own vs Supabase Pro are roughly **$720–900 over 3 years** — not
enough by itself to justify extra engineering if you bill your own time at market
rates (3–5 extra dev-days cost more than that). The recommendation is therefore
**not purely cost-driven**: the stronger arguments are the **free-tier blocker
that requires touching other projects, the pause/no-backup risk, the better
cookie-session/CSP security posture, and reusing Postgres for persistent groups
and real crowd stats**. If you value zero-auth-ops above all and can pause a
Supabase Free project, staying on Supabase Free is rational in the short term.

---

## 6. Security of Google OAuth: Supabase vs own Rust

### 6.1 What Supabase gives you

- Battle-tested auth server (GoTrue) with maintained PKCE, token exchange,
  rotating refresh tokens, reuse detection, JWT signing/key rotation, provider
  quirks, and security advisories.
- Dashboard configuration for Google client ID/secret and redirect allow-list;
  Google redirects to `https://<ref>.supabase.co/auth/v1/callback`, not your app.
- Free plan lacks Pro-only hardening (session timeout, single session, leaked
  password protection — the last is irrelevant for Google-only), and audit logs
  are only 24 h free / 7 d Pro.

**Weaknesses in the current Supabase integration for Saber:**

- Browser stores long-lived access + refresh tokens in `localStorage`
  (`saber.auth.v1`); any XSS can exfiltrate them. `docs/SUPABASE.md` notes tokens
  are never logged/URLs, but `localStorage` is still JS-readable.
- Browser talks directly to Supabase (`connect-src` must include
  `https://<ref>.supabase.co` + `wss://`), adds a third-party origin to the
  app's trust boundary, and exposes the public anon key (by design) via
  `/api/config`.
- Authorization relies on RLS/grants on `profiles` and `question_suggestions`
  plus verified user JWT relay; more moving parts than a single API gate.
- If the Supabase project pauses on Free, login and remote suggestions stop;
  local play still works.

### 6.2 What own Rust auth must get right

The flow is small, well-specified, and libraries cover the hard crypto — but
**every item below is mandatory**:

1. **Authorization Code flow with PKCE (S256), `state`, and OIDC `nonce`.**
   Even though the server is confidential and uses `client_secret`, PKCE is
   recommended defense-in-depth (OAuth 2.1 / RFC 9700).
2. **Bind the login transaction to the browser** with a short-lived HttpOnly
   cookie pointing at a server-side `oauth_transactions` row (10 min expiry,
   single use, deleted on callback). Verify `state` matches the row *and* the
   browser cookie; reject missing/expired/replayed states.
3. **Server-side code exchange** directly with Google (`https://oauth2.googleapis.com/token`),
   using a `reqwest` client configured with **redirects disabled** (the `oauth2`
   crate docs explicitly warn this prevents SSRF) and an ~8 s timeout.
4. **Validate the Google ID token** via discovery/JWKS (`openidconnect` crate or
   equivalent verified JWT path): signature (RS256), `iss` is
   `https://accounts.google.com` or `accounts.google.com`, `aud` equals our
   client ID, `exp`/`iat` valid, `nonce` matches the stored hash/value, `sub`
   present. **Use `sub` as the stable unique user key — never `email`** (Google
   docs: email can change and is not unique as an identifier). Check
   `email_verified` if using email for display/notifications.
5. **Do not request or store Google refresh tokens.** Saber only needs identity;
   request `access_type=online` (default), scopes `openid email profile`, and
   discard/never persist Google access tokens after reading claims. This avoids
   Google token storage liability and the testing-mode refresh-token expiry
   issue.
6. **Issue our own opaque session token** (≥256 bits CSPRNG), store only
   `SHA-256(token)` in `sessions`, set cookie:
   `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=…` (30 days rolling is a
   reasonable default; `Secure` required in production). No JWT in JS, no token
   in `localStorage`/`sessionStorage`, rotate/replace session on login, delete
   row on logout (immediate revocation), clean expired sessions.
7. **CSRF / origin checks for cookie-authenticated writes**: `SameSite=Lax`
   blocks most cross-site POSTs; additionally require `Origin` (or `Referer`)
   equal to `PUBLIC_ORIGIN` on all `POST`/`DELETE` API routes, send JSON
   (`Content-Type: application/json`, which triggers CORS preflight for
   cross-origin callers and is rejected), do not enable permissive CORS.
8. **Open-redirect protection**: only allow relative `return_to` paths starting
   with a single `/` (reject `//`, `\`, control chars, absolute URLs); after
   login redirect to that path only.
9. **Input validation and limits**: bounded JSON bodies (sync ≤ 64 KB,
    suggestions ≤ 8 KB), serde schemas, array/field caps, max lengths, enums for
   mode/preset/lang/status; parameterized sqlx queries only; authorization is
   enforced by `WHERE user_id = $session_user` in every query (never trust a
   client-supplied user id).
10. **Abuse controls**: per-IP rate limit on `/api/auth/google/start`,
    `/callback`, `/api/suggestions`, and `/api/sync` (shared Postgres-backed or
    single replica initially); request timeouts; DB statement timeout; no
    account enumeration (Google-only helps).
11. **Secret & log hygiene**: Google client secret, DB URL, and env vars only in
    Railway env; never log auth codes, tokens, cookies, emails, headers, bodies;
    structured logs with request id/method/path/status/duration only; rotate
    Google secret if leaked; least-privilege DB role (no DDL) for the app,
    separate owner role for migrations.
12. **Privacy/GDPR basics** (EU/Spain users): minimal PII (Google `sub`, email,
    name, avatar; no Google tokens), privacy policy/terms links for Google
    OAuth branding, account export + delete endpoints, documented retention,
    pick an EU Railway region on Hobby if possible.
13. **Supply chain**: pin `Cargo.lock`, minimal crates, `cargo audit`/`cargo deny`
    in CI, rebuild base image for Rust/CVE patches, non-root runtime container,
    `rustls` TLS to Postgres/Google.

**Google Cloud setup still required either way:** a Google Cloud project, OAuth
consent screen (External; app name/support email; scopes `openid`, `email`,
`profile` — non-sensitive, so sensitive-scope verification is not mandatory;
brand verification is optional to show custom name/logo), Web application OAuth
client with authorized redirect URI **directly pointing at Saber**:
`https://<public-origin>/api/auth/google/callback` (+ localhost for dev), and
privacy/terms links for an External production app. This removes the extra
`https://<ref>.supabase.co/auth/v1/callback` hop and lets the consent screen name
Saber's own domain.

**Verdict on auth security:** Supabase Auth is safer only if you would otherwise
write OAuth/session code carelessly. For Saber's narrow Google-only scope, the
Rust flow above is ~300–500 lines of glue with mature OAuth/OIDC crates and a
simpler authorization model (API owns all DB access; no RLS/PostgREST/anon key),
and it materially improves browser token handling via HttpOnly cookies. Budget
real time for tests and a security-focused review.

---

## 7. Recommended architecture (own Rust + Railway Postgres)

### 7.1 Topology (MVP, minimal disruption)

```text
Browser (PWA in public/)
  │  same-origin HTTPS, HttpOnly cookie saber_session (no tokens in JS)
  ▼
Railway service `web` — existing Node 22 (src/server.js, public/)
  ├─ static PWA, SEO, service worker, /api/health, /api/groups (unchanged)
  ├─ GET  /api/config            → { ok, authEnabled, provider: "google", ... }
  ├─ proxy /api/auth/*           ─┐
  ├─ proxy /api/sync             ─┤ over Railway private network
  └─ proxy /api/suggestions      ─┘  (http://auth.railway.internal:3000)
                                        │
                                        ▼
Railway service `auth` — Rust axum 0.8 + sqlx 0.9
  ├─ GET  /auth/google/start
  ├─ GET  /auth/google/callback
  ├─ GET  /api/auth/me
  ├─ POST /api/auth/logout
  ├─ DELETE /api/auth/account
  ├─ GET  /api/sync
  ├─ POST /api/sync
  ├─ POST /api/suggestions
  └─ GET /health (liveness) · GET /ready (DB ping)
                                        │
                                        ▼
Railway service `postgres` — Postgres template + volume (private only)
  users · sessions · oauth_transactions · daily_results · runs ·
  user_settings · question_suggestions · _sqlx_migrations
```

Why keep Node as the public origin for now:

- Zero change to static hosting, SEO injection, service worker scope, groups
  polling, smoke tests, and custom domain/TLS.
- Cookies stay **same-origin** (`Path=/`), no CORS and no cross-subdomain
  `SameSite`/`Domain` complexity.
- A Rust rewrite of groups/static serving can happen later; nothing blocks it.
- Node proxy must stream/forward method, path, query, `Cookie`, `Origin`,
  `X-Forwarded-For`, `Content-Type`, body (with size cap), and return status,
  all `Set-Cookie` headers (array), and response body; never log cookies/auth
  headers. Add proxy timeout (~10 s) and tests with a mock auth service.
- When `AUTH_SERVICE_URL` is unset, keep current graceful local-only mode:
  `/api/config` returns `authEnabled:false`, sign-in modal explains coming soon,
  suggestions return `202 local-only`, solo PWA works offline.

### 7.2 Rust service details

Suggested layout (new top-level `auth/` or `services/auth/`):

```text
auth/
  Cargo.toml / Cargo.lock
  Dockerfile              # multi-stage Rust build → small non-root runtime image
  migrations/0001_init.sql
  src/main.rs             # config, tracing, pool, migrations, graceful shutdown
  src/config.rs           # DATABASE_URL, GOOGLE_CLIENT_ID/SECRET, PUBLIC_ORIGIN, COOKIE_SECURE
  src/routes/auth.rs      # start, callback, me, logout, delete
  src/routes/sync.rs      # GET/POST /api/sync
  src/routes/suggestions.rs
  src/auth/oauth.rs       # state+PKCE+nonce transaction, Google code exchange, ID-token verify
  src/auth/session.rs     # opaque token, SHA-256 hash, cookie set/clear, auth extractor
  src/db.rs               # queries / transactions / rate limit helpers
  tests/                  # unit + integration with mock OIDC server + test Postgres
```

Crate choices (versions observed on crates.io 2026-12-30 — pin in `Cargo.lock`):

| Crate | Current | Use |
|---|---|---|
| `axum` | 0.8.9 | Router, extractors, state, middleware |
| `tokio` | 1.x | Async runtime, graceful shutdown |
| `sqlx` | 0.9.1 (`runtime-tokio`, `tls-rustls`, `postgres`, `migrate`, `macros`, `uuid`, `chrono`, `json`) | Pool, compile-time checked queries (or runtime `query` to avoid build-time DB), embedded migrations |
| `oauth2` | 5.1.0 | OAuth2 client, PKCE, authorize URL, code exchange (redirects disabled) |
| `openidconnect` | 4.1.1 | Google OIDC discovery, nonce, JWKS/ID-token validation (built on `oauth2`; pick one stack, avoid duplicating) |
| `reqwest` | 0.12 (default for oauth2 5.1) | HTTPS to Google, `redirect::Policy::none()`, timeout, rustls |
| `tower-http` | 0.7.1 | Trace, timeout, body limit (and `ServeDir` later if Rust serves static) |
| `axum-extra` | 0.12.7 | Optional typed cookies; or set `Set-Cookie` manually for exact flags |
| `serde` / `serde_json` | current | API payloads, JSONB |
| `uuid`, `chrono`/`time`, `sha2`, `rand`, `tracing`, `thiserror` | current | IDs/timestamps/hashes/CSPRNG/logging/errors |

Operational details:

- Run with one replica initially; Hobby supports up to 6 replicas later. The
  service is stateless (sessions in Postgres); only the in-memory rate limiter is
  per-instance, so either keep 1 replica or move rate limiting to a Postgres
  table/Redis when scaling out.
- Run migrations via a separate owner role (`sqlx migrate run` as pre-deploy or
  explicit release step); app connects as a DML-only role (no DDL) with
  `sslmode` appropriate to Railway private networking (WireGuard-encrypted).
- Add Rust CI job: Postgres service container, `cargo fmt --check`,
  `cargo clippy -- -D warnings`, `cargo test`, optional `cargo audit`/`deny`.
- Health: `/health` liveness (no DB) and `/ready` DB ping with short timeout;
  keep Node `/api/health` fast and upstream-free (report `features.auth` from
  env/flag, not a network call).
- Enable Railway volume backup schedules (daily + weekly at minimum) or add a
  scheduled `pg_dump` offsite backup, and **test restoring into a new service**;
  consider Railway PITR once data matters (billed bucket storage + egress).

### 7.3 OAuth login flow

1. **`GET /api/auth/google/start?next=/`**
   - Validate `next` is a same-origin relative path (default `/`).
   - Generate `state` (32 random bytes), PKCE verifier/challenge (S256), OIDC
     `nonce` (32 random bytes). Insert `oauth_transactions` row (`id`, hashed
     state, verifier, hashed nonce, `return_to`, expiry +10 min).
   - Set short-lived HttpOnly cookie `saber_oauth=<transaction id>` (`Secure;
     SameSite=Lax; Path=/api/auth; Max-Age=600`).
   - 302 to Google authorization endpoint with `response_type=code`, `client_id`,
     `redirect_uri=${PUBLIC_ORIGIN}/api/auth/google/callback`, scope
     `openid email profile`, `state`, `nonce`, `code_challenge`/`S256`,
     `prompt=select_account` (and no `access_type=offline`).
2. **`GET /api/auth/google/callback?code&state`**
   - Read `saber_oauth`; load + delete transaction atomically (`FOR UPDATE` /
     `DELETE ... RETURNING`); verify not expired and `state` matches; handle
     Google `error=access_denied` by returning to app with an error marker and
     clearing cookies.
   - Exchange code + client secret + verifier at Google token endpoint with
     redirects disabled and timeout; validate ID token (`iss`, `aud`, `exp`,
     `nonce`, signature, `sub`).
   - Upsert user by `google_sub` (`on conflict (google_sub) do update` profile
     fields); never key on email.
   - Create session: random 32-byte token, store `SHA-256(token)`, expiry 30
     days; set `saber_session=<token>` (`HttpOnly; Secure; SameSite=Lax; Path=/;
     Max-Age=…`); clear `saber_oauth`; 303 to validated `return_to` (optionally
     with `?auth=callback`/`?auth=error` handled by client and cleaned via
     `history.replaceState`).
3. **`GET /api/auth/me`** — auth extractor looks up
   `sessions` by token hash (`revoked_at is null and expires_at > now()`), joins
   `users`, optionally slides expiry at most once/day; returns
   `{ authenticated: true, user: { id, displayName, avatarUrl, locale, email } }`
   or `{ authenticated: false, user: null }` (200, no console errors).
4. **`POST /api/auth/logout`** — origin check; delete session row by token hash;
   clear cookie; 204. Other devices stay signed in (future "sign out all").
5. **`DELETE /api/auth/account`** — origin check + confirmation field; delete
   user row (cascade sessions/daily_results/runs/user_settings; suggestions
   `on delete set null` to keep moderation history); clear cookie.
6. **`GET /api/auth/export`** (or `/api/sync/export`) — authenticated JSON dump
   of profile + progress + suggestions for data portability.

### 7.4 Data model (Postgres migrations)

Port the good parts of the existing migration, dropping `auth.users`/RLS since
the API is the only DB client:

```sql
create table users (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,          -- stable Google subject id
  email text,
  email_verified boolean not null default false,
  display_name text,
  avatar_url text,
  locale text check (locale in ('en','es')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash bytea not null unique,         -- sha256(opaque cookie token)
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_user_id_idx on sessions (user_id);
create index sessions_expires_at_idx on sessions (expires_at);

create table oauth_transactions (
  id uuid primary key,                      -- value of short-lived browser cookie
  state_hash bytea not null unique,
  pkce_verifier text not null,
  nonce_hash bytea not null,
  return_to text not null default '/',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table daily_results (
  user_id uuid not null references users(id) on delete cascade,
  date date not null,
  preset text not null check (preset in ('classic','naming')),
  score smallint not null check (score between 0 and 40),
  max_score smallint not null check (max_score between 0 and 40),
  marks jsonb not null,                     -- marks/items/answers sized/validated by API
  items jsonb not null,
  answers jsonb not null,
  fun boolean,
  repair jsonb,
  client_updated_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

create table runs (
  user_id uuid not null references users(id) on delete cascade,
  client_id uuid not null,                  -- generated on device; idempotency key
  date date not null,
  mode text not null check (mode in ('daily','practice','blitz','archive','challenge')),
  preset text not null check (preset in ('classic','naming')),
  score smallint not null,
  max_score smallint not null,
  fun boolean,
  client_updated_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
create index runs_user_date_idx on runs (user_id, date desc);

create table user_settings (
  user_id uuid primary key references users(id) on delete cascade,
  lang text check (lang in ('en','es')),
  mix text check (mix in ('classic','naming')),
  updated_at timestamptz not null default now()
);

create table question_suggestions (
  id bigint generated always as identity primary key,
  user_id uuid references users(id) on delete set null,
  prompt_id text not null check (char_length(prompt_id) between 1 and 40),
  suggestion text not null check (char_length(suggestion) between 1 and 200),
  lang text not null check (lang in ('en','es')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create index question_suggestions_user_id_idx on question_suggestions (user_id);
create index question_suggestions_created_at_idx on question_suggestions (created_at desc);
create index question_suggestions_status_idx on question_suggestions (status);
```

Future migrations (same database): `groups`/`group_players`/`group_sessions`
persisting rooms past restarts, `daily_answer_counts`/`crowd_stats` for real Dive
Log distributions, moderation audit fields on suggestions.

### 7.5 Progress sync API and merge rules

Keep the API small and local-first:

- **`GET /api/sync`** (authenticated): returns
  `{ user, settings, dailyResults: [...], runs: [...], syncedAt }`.
  `dailyResults` full daily records (bounded, e.g. last 400 days / 365 days),
  `runs` newest 80–400 compact runs, `settings` `{ lang, mix }`. Gzip by Node
  proxy as usual; tiny payload.
- **`POST /api/sync`** (authenticated, JSON ≤ 64 KB, bounded arrays):
  ```json
  {
    "settings": { "lang": "es", "mix": "classic", "clientUpdatedAt": "2026-12-30T12:00:00Z" },
    "dailyResults": [ { "date": "2026-12-30", "preset": "classic", "score": 32, "maxScore": 40,
      "marks": ["..."], "items": ["..."], "answers": ["..."], "fun": null,
      "repair": null, "clientUpdatedAt": "2026-12-30T12:00:00Z" } ],
    "runs": [ { "clientId": "uuid", "date": "2026-12-30", "mode": "daily",
      "preset": "classic", "score": 32, "maxScore": 40, "fun": null,
      "clientUpdatedAt": "2026-12-30T12:00:00Z" } ]
  }
  ```
  Server validates shapes/ranges, wraps in a transaction, locks per user
  (`pg_advisory_xact_lock` or `select ... for update` on user), upserts, and
  returns the merged canonical state. Error codes: `400 invalid_payload`,
  `401 unauthorized`, `413 payload_too_large`, `429 rate_limited`.

**Merge rules (deterministic, mirrored in client tests):**

| Record | Identity | Conflict rule |
|---|---|---|
| `runs` | `(user_id, client_id)` | Idempotent upsert; immutable except `fun` (latest non-null `client_updated_at` wins). Duplicate POST never creates a second row |
| `daily_results` | `(user_id, date)` | One daily per date: keep **higher score**; tie → latest `client_updated_at`; `fun` is latest non-null; `repair` preserved from winning record |
| `settings` | `user_id` | Last-writer-wins by `client_updated_at` for `lang`/`mix` |
| Derived `streak`, `best`, `days`, `history`, `today` | — | Recomputed client-side from merged `daily_results` + `runs` using the same rules as `finishRun`; `history` remains newest 80 compact entries; `today` is today's `daily_results` row |
| `metrics`, `adsToday` | — | Stay **device-local** for v1 (analytics counters/ad caps are not worth conflict complexity); document this |

**Offline / first sign-in:**

- Client keeps `saber.v1` as the source of truth for gameplay and adds a local
  outbox `saber.sync.v1` (pending runs/daily results/settings with client
  timestamps). Each `finishRun`/fun vote/settings change enqueues; sync fires on
  boot when signed in, after finishing a run, on `online`, and on account open;
  failures are silent with backoff and never block play.
- On first sign-in with existing local progress: show a simple **"Merge local
  progress"** prompt with counts (streak, days, runs); if accepted, POST local
  records and replace state with server-merged result while keeping a backup
  copy under `saber.v1.premerge`. No silent destruction of either side.
- Suggestions POST automatically includes the cookie; server derives `user_id`
  from the session (guests → null). Remove `Authorization: Bearer` token logic.

### 7.6 Client and Node changes

- `public/auth.js` shrinks dramatically: no PKCE hashing in JS, no Supabase
  URLs/anon key, no local token storage. Methods keep shape where possible:
  `loadConfig()` → `GET /api/config`; `signInWithGoogle(next)` builds
  `/api/auth/google/start?next=…`; `refresh()`/`getUser()` → `GET /api/auth/me`;
  `signOut()` → `POST /api/auth/logout`; in-memory listeners; offline failure
  leaves user signed-out/unknown without errors.
- `public/app.js`: account modal copy updates EN/ES (progress syncs when signed
  in; merge prompt), boot calls `AUTH.refresh()` before rendering avatar, sync
  outbox calls, suggestion POST no auth header; keep `?auth=callback` URL cleanup
  for old links/redirect marker.
- `src/config.js`/`src/server.js`: replace Supabase config with
  `AUTH_SERVICE_URL` (optional); `/api/config` returns
  `{ ok, authEnabled, provider: 'google' }`; CSP back to strict `'self'`
  `connect-src` (Google avatar images remain allowed in `img-src`); proxy routes;
  update `/api/health` `features.auth` from flag; remove Supabase relay.
- `.env.example`, `Dockerfile`, `railway.json`: document new env vars; add
  `auth/Dockerfile` and Railway service; `.dockerignore` for `auth/target`.
- Tests: rewrite `tests/auth.test.js` for mock auth service/proxy (cookie flow,
  me/logout, config disabled), replace Supabase-specific assertions in
  `tests/supabase.test.js` with sync/backend tests or `tests/backend.test.js`;
  add Rust tests (OIDC mock server, sessions, authorization isolation, merge
  idempotency, validation); update `production.test.js`/`smoke.js` for new
  `/api/config` shape and CSP.
- Retire Supabase artifacts once live: remove `scripts/supabase/provision.js`,
  `supabase/` (schema ported to Rust migrations), `npm run supabase:provision`;
  update `docs/SUPABASE.md` to "superseded", `README.md`, `docs/PLAN.md`/
  `docs/ROADMAP.md` links.

---

## 8. Why this fits the "AI era" question

AI coding agents make the **build side** much cheaper: an axum/sqlx OAuth service
plus sync API and migrations is a few well-understood files, and an agent can
generate most of it with tests in hours. That genuinely shifts the
build-vs-buy line toward building for small, well-scoped auth.

But AI does **not** eliminate:

- **Security ownership:** getting state/nonce/PKCE/cookie/CSRF/redirect/ID-token
  validation right and keeping up with CVEs; reviewing generated code is still
  required.
- **Operations:** backups, restore drills, Postgres major upgrades, monitoring,
  secret rotation, incident response, dependency updates.
- **Product semantics:** progress-merge conflicts, streak repair, offline
  outbox, privacy/account deletion — AI can draft tests, but the rules must be
  decided and verified against real mobile/PWA flows.
- **External setup:** Google Cloud OAuth client/consent screen, Railway
  services/env, live browser verification on 390×844.

So the fair AI-era conclusion is: **Supabase still makes sense when you want to
outsource auth operations and need a broad auth feature set; it makes less sense
for Saber's tiny Google-only slice where the free tier is blocked, the paid
tier costs 5× Railway, and owning Postgres unlocks the rest of the roadmap.**
With AI assistance, the Rust build is easy enough to be the better long-term
choice — provided you budget the 6–9 focused days including review and ops, not
just the generated code.

---

## 9. Implementation outline and effort estimate

Assumption: one developer with AI coding-agent support and a reviewer; existing
Node/PWA/Railway deployment stays live throughout; Supabase project was never
created, so there is **no data migration**.

| # | Work item | Estimate | Notes / deliverables |
|---|---|---:|---|
| 1 | Rust service scaffold + CI + Docker | 0.5–1 d | `auth/` crate, config, tracing, graceful shutdown, `/health`+`/ready`, multi-stage non-root image, GitHub Actions Rust job + Postgres service |
| 2 | Railway Postgres + migrations + roles + backups | 0.5 d | Add `postgres` service (private only), owner vs DML-only role, `0001_init.sql`, enable daily/weekly backups (Hobby default off), restore-into-new-service drill |
| 3 | Google Cloud OAuth client + env | 0.25–0.5 d | Consent screen External, scopes `openid email profile`, Web client redirect URI `${PUBLIC_ORIGIN}/api/auth/google/callback` + localhost; Railway vars `GOOGLE_CLIENT_ID/SECRET`, `PUBLIC_ORIGIN`, `DATABASE_URL` |
| 4 | Auth endpoints + session middleware + tests | 1.5–2.5 d | start/callback/me/logout/account delete/export; state+PKCE+nonce transaction; Google token exchange + ID-token/JWKS validation; HttpOnly cookie sessions; origin/CSRF checks; rate limit; mock-OIDC integration tests; negative security tests |
| 5 | Suggestions cutover to Rust/Postgres | 0.5–1 d | Port validation/8 KB limit/rate limit; cookie-derived `user_id`; guest null; moderation query notes; migrate PR #11 tests |
| 6 | Node proxy + config/CSP/unconfigured mode | 0.5–1 d | `/api/auth/*`, `/api/sync`, `/api/suggestions` proxy over private network; `/api/config` new shape; strict CSP; mock-proxy tests; preserve local-only fallback |
| 7 | Client auth switch + account UI + i18n + SW | 1–1.5 d | Rewrite `public/auth.js`; `app.js` boot/me/logout/account modal/copy; EN/ES strings; bump `sw.js`; update auth/production/smoke tests |
| 8 | Progress sync schema/API + outbox + merge | 1.5–2.5 d | `daily_results`/`runs`/`user_settings`; GET/POST sync; idempotent upserts, per-user lock, size/validation limits; client outbox + first-sign-in merge modal + projections; tests including offline/duplicate/concurrency |
| 9 | Hardening, live verification, cleanup, docs | 1–1.5 d | Real Google login on production + localhost; cookie flags/CSP/log redaction; 390×844 and offline→online sync; two-device sync; backup restore; remove Supabase code/docs; update README/DEPLOYMENT/OPERATIONS |
| | **Total (login + suggestions + progress sync + cutover)** | **~6–9 days** | Thin login-only MVP ~3–5 days; add progress sync ~1.5–2.5 d; hardening/cutover ~1–2 d. Calendar ~1.5–2 weeks solo incl. review/live checks |

**Effort comparison:** the Supabase path's remaining work is ~2–4 days (unblock
quota, Google creds, `supabase db push`, live verification, plus new progress
sync schema/RLS/client sync — progress sync is **not** built in either path) with
either a paused other Free project ($0, pause/backup risk) or $25/mo Pro. Own
backend adds roughly **3–5 dev-days** up front and saves the $25/mo floor/risk.

### 9.1 Cutover plan

1. **PR 1 — schema + Rust auth service + Google login** behind
   `AUTH_SERVICE_URL`; Node proxy + `/api/config` flag; mock tests. Existing
   deployment unchanged when flag unset.
2. **PR 2 — suggestions + progress sync** endpoints/migrations/client outbox/
   merge UI + tests.
3. **PR 3 — live enablement + cleanup:** provision Railway Postgres + auth
   service, configure Google OAuth client, set env vars, verify real login +
   two-device sync + offline sync + backup restore; remove Supabase provisioning/
   client/server code and `SUPABASE_URL`/`SUPABASE_ANON_KEY`; update docs/CI/
   smoke; run full smoke and mobile checks.

### 9.2 Acceptance checks (with expected numbers)

- [ ] OAuth: exact redirect URI; missing/expired/replayed `state`, mismatched
      `nonce`, bad `iss`/`aud`/`exp`/signature all rejected (tests); real Google
      sign-in succeeds on production and localhost.
- [ ] Sessions: cookie has `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`;
      no tokens in `localStorage`, `sessionStorage`, URLs, or logs; logout makes
      the next authenticated request return 401; user B cannot read/write user
      A records (0 rows, 401/404); body > 64 KB → 413; invalid JSON → 400;
      unauthenticated `/api/sync` → 401.
- [ ] Sync: finishing the daily on device A and signing in on device B shows
      identical streak/best/days/history/today; offline daily on B merges without
      loss; posting the same `client_id` twice leaves exactly 1 run row; same
      date on two devices keeps the higher score deterministically.
- [ ] Suggestions: guest insert has `user_id null`; signed-in insert has the
      session user id; anonymous cannot set someone else's id; rate limit 429
      with `Retry-After`.
- [ ] Ops: Railway volume backup restore into a new service works; Rust RSS
      < 64 MB, Postgres idle < 256 MB on 1 GB volume; `/api/health` stays fast
      without calling upstream; projected Railway bill documented; account
      delete/export work; unconfigured mode still shows local-only modal and
      returns 202 local-only suggestions with zero console errors.
- [ ] Quality: `npm test` (updated) + `cargo fmt --check` + `cargo clippy -D
      warnings` + `cargo test` green; strict question validation/rework still
      green; live smoke script updated and passing.

---

## 10. Risks and open questions

| Risk / question | Mitigation / recommendation |
|---|---|
| Google OAuth credentials still unavailable | Needed for both Supabase and own backend; create the Google Cloud OAuth client first; use test users while Testing, then publish; non-sensitive scopes avoid sensitive-scope verification, optional brand verification for name/logo |
| Auth implementation bug (session theft, CSRF, open redirect, token validation) | Use `openidconnect`/`oauth2` rather than hand-rolled crypto; follow the §6.2 checklist; negative integration tests; security-focused review; strict CSP/no third-party scripts |
| Railway single-node Postgres / no published SLA | Enable backups, test restores, consider PITR/HA later or move Postgres to a managed provider via `DATABASE_URL`; PWA solo play stays local-only if backend is down |
| Sync merge semantics are product decisions | Agree on table in §7.5 (higher daily score, idempotent runs, no silent overwrite, local-only metrics); mirror JS rules in Rust/client tests; show explicit merge preview |
| GDPR/privacy (EU/Spain users) | Minimal PII, no Google tokens stored, privacy/terms pages for Google OAuth, export/delete endpoints, EU region where available, documented retention |
| Rate limiting on multiple replicas | Single replica initially; move limiter to Postgres table/Redis or edge when scaling; don't pretend per-instance limits multiply safely |
| Static PWA split to Railway Website | Defer until auth/sync stable; external `/api` proxy via `_redirects` is not supported; options are keeping Node origin proxy or letting Rust serve static or using an `api.` subdomain with CORS/cookie care |
| Maintenance burden over time | Budget 1–3 h/month + dependency/CVE updates; keep service tiny; keep migration/backup runbook in `docs/OPERATIONS.md`; revisit managed auth if scope expands to passwords/MFA/SSO |

---

## 11. Decision

**Proceed with the own Rust + Railway Postgres backend (Option C), staged behind
an env flag, and remove Supabase once live.** This is the best fit for Saber's
actual requirements (Google-only login + small local-first sync + suggestions),
avoids touching the two unrelated Supabase projects, removes the $25/mo floor,
hardens browser token handling, and gives Saber a real Postgres for persistent
groups and genuine crowd percentiles.

**Revisit Supabase (or another managed auth) only if:** email/password, magic
links, MFA, SSO, or team-managed auth enter scope; or zero auth-maintenance time
becomes more important than ownership and you are willing to pay for Pro (or
pause another Free project as a short-term stopgap without building progress
sync on it).

---

## 12. Sources consulted (accessed 2026-12-30)

Repository:

- `docs/SUPABASE.md`, `docs/PLAN.md`, `docs/DEPLOYMENT.md`,
  `docs/OPERATIONS.md`, `docs/ROADMAP.md`, `docs/REPORT.md`, `docs/PWA.md`,
  `docs/WEB_VS_NATIVE.md`
- `src/server.js`, `src/config.js`, `src/groups.js`, `public/auth.js`,
  `public/app.js`, `supabase/migrations/20261230000001_saber_init.sql`,
  `supabase/config.toml`, `scripts/supabase/provision.js`, `.env.example`,
  `Dockerfile`, `railway.json`, `package.json`, `.github/workflows/ci.yml`
- Live checks: `GET https://web-production-66af03c7.up.railway.app/api/health`,
  `GET .../api/config`; Railway MCP `list-projects`, `get-status`, `get-bill`
  (workspace Hobby, current-cycle usage)

Vendor documentation / pricing:

- Supabase pricing: <https://supabase.com/pricing>
- Supabase billing / org plans: <https://supabase.com/docs/guides/platform/org-based-billing>
- Supabase backups: <https://supabase.com/docs/guides/platform/backups>
- Supabase sessions: <https://supabase.com/docs/guides/auth/sessions>
- Supabase Google login: <https://supabase.com/docs/guides/auth/social-login/auth-google>
- Supabase redirect URLs: <https://supabase.com/docs/guides/auth/redirect-urls>
- Supabase Postgres connections: <https://supabase.com/docs/guides/database/connecting-to-postgres>
- Supabase custom access token hook: <https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook>
- Railway pricing: <https://railway.com/pricing>
- Railway plans: <https://docs.railway.com/reference/pricing/plans>
- Railway Free plan: <https://docs.railway.com/pricing/free-plan>
- Railway Websites (static/dynamic, CDN, limits): <https://docs.railway.com/websites>
- Railway PostgreSQL: <https://docs.railway.com/guides/postgresql>
- Railway databases (what Railway manages): <https://docs.railway.com/databases>
- Railway backups: <https://docs.railway.com/volumes/backups>
- Railway PITR: <https://docs.railway.com/volumes/point-in-time-recovery>
- Railway private networking: <https://docs.railway.com/networking/private-networking>
- Railway acceptable use: <https://railway.com/legal/acceptable-use>

Google OAuth / OIDC:

- Google OpenID Connect: <https://developers.google.com/identity/openid-connect/openid-connect>
- Google OAuth 2.0 web server flow: <https://developers.google.com/identity/protocols/oauth2/web-server>
- Google OAuth app verification: <https://support.google.com/cloud/answer/9110914>
- Google OAuth app branding/audience: <https://support.google.com/cloud/answer/10311615>
- Google OAuth scopes: <https://developers.google.com/identity/protocols/oauth2/scopes>

Rust crates / docs:

- `axum` 0.8.9, `sqlx` 0.9.1, `oauth2` 5.1.0, `openidconnect` 4.1.1,
  `tower-http` 0.7.1, `axum-extra` 0.12.7, `jsonwebtoken` 12.0.0 — crates.io
  metadata as of 2026-12-30
- oauth2 crate docs (security warning: disable redirects): <https://docs.rs/oauth2/latest/oauth2/>
- sqlx crate docs (migrations, pool, transactions, TLS): <https://docs.rs/sqlx/latest/sqlx/>
- Axum docs/examples (state, middleware, graceful shutdown, oauth cookie flow):
  Context7 `/tokio-rs/axum`; sqlx Context7 `/transact-rs/sqlx`; oauth2 Context7
  `/ramosbugs/oauth2-rs`
- PostgreSQL licence: <https://www.postgresql.org/about/licence/>
