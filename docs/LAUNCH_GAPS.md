# Saber — other launch gaps: payments, name/domain, app packaging, analytics and ops

Status: **investigation + recommendations**, 2026-12-31. No app changes made.
This covers the cross-cutting launch items not owned by the four focused plans:
[`LEGAL_PRIVACY.md`](LEGAL_PRIVACY.md), [`DAILY_ROTATION.md`](DAILY_ROTATION.md),
[`CROWD_STATS.md`](CROWD_STATS.md), [`QUESTION_BANK_EXPANSION.md`](QUESTION_BANK_EXPANSION.md).
Summary/index: [`LAUNCH_READINESS.md`](LAUNCH_READINESS.md).

---

## 1. Payments and monetisation

### Current state (verified)

- **No real payments or ads.** The result screen shows a shop with three
  offers (`public/i18n.js`): Remove ads one-time €4.99, Saber Club monthly
  €5.99/mo, Fair Play bundle one-time €12.99. Tapping any offer opens a modal
  literally titled "Demo only" explaining no payment is made (`onBuy` in
  `public/app.js`). Rewarded hint/streak-repair flows are simulated countdown
  modals; `adsToday` is local only. `?ads=1|banner|native` renders labelled
  placeholder boxes with **no network requests**; default is ad-free.
- No payment provider, billing SDK, purchase/entitlement table, receipt
  validation, invoices, tax handling or consumer terms exist.
- No real ad network/CMP; `docs/ADS_ASSESSMENT.md` recommends no ads until
  retention is proven, and one rewarded + result banner at most.
- `docs/WEB_VS_NATIVE.md` recommends staying web/PWA first; Capacitor only if
  store discovery, rewarded ads or IAP justify it.

### Recommendation

**Launch free web/PWA with the shop and rewarded-ad demo clearly disabled or
kept explicitly labelled "demo" (better: hide the demo shop on production or
keep the existing modal and copy — a store reviewer must never see a
non-functional IAP). Defer real payments until retention/D1-D7 data exists**
(see analytics §4). When monetisation starts, pick a deliberate channel:

| Channel | Best for | Trade-offs / requirements |
|---|---|---|
| **Web payments via Merchant of Record (Paddle / Lemon Squeezy) or Stripe** | PWA/web launch, one-time Fair Play + Club, global tax | MoR handles VAT/OSS/sales tax and invoices; Stripe needs Stripe Tax/OSS/VAT registration yourself; requires web checkout, customer portal, refunds, SCA/3DS, consumer withdrawal flow, terms/privacy/cookie updates; no store fee (except PSP ~3–5%+fixed) vs Apple/Google 15–30% |
| **Apple In-App Purchase (StoreKit 2) + Google Play Billing** | Capacitor/App Store/Play builds, rewarded ads, subscription Club | Must use store billing for digital unlocks in-app (subject to regional external-link/alternative-billing rules); 15% small-developer rate (Apple Small Business Program / Google reduced service fee) or 30%; 99 USD/yr + 25 USD Play fees; server-side receipt validation/notifications; restore purchases; store review; subscriptions need renewal/cancellation/refund handling; store handles EU VAT on IAP |
| **Direct-sold sponsored questions/native cards** | Editorial/brand revenue without trackers | Requires sales/contracting, clear "Patrocinado" labelling, keep scored daily editorially independent (`ADS_ASSESSMENT.md`) |
| **Ads (AdMob/AdSense)** | Only after traffic + consent stack | CMP/TCF, ATT on iOS, privacy/data-safety updates, fill/eCPM weak at low DAU, hurt completion/D7 — see `ADS_ASSESSMENT.md` rollout/kill criteria |

### Concrete payment implementation plan (when green-lit)

1. **Product/pricing decision:** one-time "Fair Play" bundle (ad-free +
   hint pack + archive) as the anchor (review evidence rejects subscription-only
   — `ROADMAP.md`), optional Club subscription later; keep daily free, no
   pay-to-repair, no locked daily. Define entitlement matrix:
   `ad_free` (bool), `archive_days`/full archive, `hint_pack`/daily hints,
   `club` (expiry). Do not sell anything the app cannot actually enforce yet
   (today archive/ads/hints are partly local/simulated).
2. **Backend schema** (`003_payments.sql`): `purchases` (id, provider,
   provider_transaction_id unique, user_id nullable? better require signed-in
   account or link via anonymous restore token, product_id, platform, amount,
   currency, status `active|refunded|revoked|chargeback`, purchased_at,
   expires_at nullable, raw_receipt_hash, created_at/updated_at) and
   `entitlements` view/table keyed by user_id; webhooks idempotent; restore
   purchases by account; signed-in required to sync entitlements across devices;
   localStorage cache for offline; guest web purchase restore via email/receipt
   link or require account before purchase (recommended: require Google sign-in
   to buy so entitlement is account-bound and exportable/deletable).
3. **Store flows:** StoreKit 2 transaction listener + App Store Server API/
   server notifications; Google Play Billing Library + Real-time Developer
   Notifications + `purchases.products`/subscriptions verify; handle
   pending, cancelled, refunded, revoked, grace period, upgrade/downgrade;
   never trust client entitlements; test with sandbox accounts.
4. **Web flow:** PSP checkout (hosted), webhook to Postgres, customer portal,
   receipt email, VAT/tax invoices; confirm Merchant of Record vs merchant
   responsibilities with accountant/counsel (Spanish IVA/OSS, Verifactu
   invoicing obligations if applicable, 4–6 year record retention; EU consumer
   pre-contract info, 14-day withdrawal exception for immediate digital access
   with express consent + acknowledgement, refund policy; Terms/purchase terms
   in EN/ES). Check PSD2/SCA handled by PSP.
5. **Product copy/UI:** real prices incl. tax, renewal terms, "Restore
   purchases", "Manage subscription" deep links, purchase confirmation,
   refunds/support contact; remove "Demo only" only when real flow ships.
6. **Tests/acceptance:** webhook signature/replay tests; entitlement merge across
   devices; refund revokes access on next check; offline grace; account deletion
   retains only legally required invoice records (segregated, disclosed);
   payment pages/links in footer/privacy/terms; no card data touches Saber
   servers (SAQ-A/PSP hosted); fraud/chargeback runbook.
7. **Ads (if later):** only after CMP/TCF + consent/att/Data-safety updates,
   kill criteria (completion/share/D7 drop, CLS >0.1), ad-free path for
   decliners; `ads.txt` for web; AdMob rewarded + banner for Capacitor.

Acceptance for launch: either **(a) free launch** — shop/rewarded demo not
misleading and no payment claims in store/legal pages, or **(b) paid launch** —
all items 1–6 implemented, legal pages include purchase/withdrawal/refund
terms, store/store billing/PSP configured and tested. Option (a) is recommended.

---

## 2. Name, domain, brand and identity

### Current state (verified)

- Live URL is `https://web-production-66af03c7.up.railway.app` (Railway
  service URL, `docs/REPORT.md`, `docs/DEPLOYMENT.md`). No custom domain.
- `public/index.html` static fallback and default `robots.txt`/`sitemap.xml`
  hard-code placeholder origin `https://saber.up.railway.app`; `SITE_URL` runtime
  injection fixes served HTML/robots/sitemap only when deployed through
  `src/server.js` with `SITE_URL` set (currently set to the Railway service
  URL). OG image build uses placeholder too; `public/manifest.webmanifest` has
  `id`/`scope` `/` and relative asset URLs (portable).
- No contact email, support alias, privacy email, developer/operator identity,
  social handles or app-store developer account is referenced in the repo.
- Name "Saber": generic Spanish verb ("to know") and widely used in gaming
  (Saber Interactive studio; lightsaber associations) — **trademark/brand
  clearance has not been done**.

### Plan

1. **Legal/brand clearance before spending on brand or stores:**
   - Search trademark registries (EUIPO/OEPM eSearch, USPTO TESS, WIPO Global
     Brand Database) for "Saber", "Saber Daily", "Saber trivia", "Juega Saber"
     in Nice classes 9 (software/game), 41 (entertainment/education), 42
     (SaaS) for ES/EU/US; check company registers and app stores (App Store,
     Google Play, Steam) for conflicts/confusion; consult an IP attorney if
     monetising or filing. "Saber" alone may be weak/descriptive in Spanish and
     crowded in games — consider a distinctive lockup/compound (e.g. "Saber
     Daily", "Saber — Daily Mix", distinctive logo) and verify before printing
     merch/marketing. Also check the logo "S" spark mark against existing
     marks.
   - Decide operator legal identity (autónomo vs SL) and get NIF/CIF, fiscal
     address, contact email; needed for LSSI legal notice, app store seller
     accounts, payments/tax, privacy policy.
2. **Domain & email:**
   - Choose a short memorable domain matching the cleared name (e.g.
     `saberdaily.com`/`.es`/`.app`/`.games` — availability/price to verify at
     registrar; `.app` enforces HTTPS/HSTS which fits PWA; avoid domains
     confusing with Saber Interactive).
   - Register with WHOIS privacy, enable registrar lock, 2FA; configure DNS
     (A/CNAME to Railway per its Custom Domain instructions), automatic TLS.
   - Set up email on the domain: `hola@`/`support@`/`privacy@`/`security@`
     aliases (forwarding via Fastmail/Proton/Google Workspace), SPF/DKIM/DMARC
     (`p=quarantine/reject`), MX; use in legal pages, Google OAuth consent
     screen, store listings, security.txt. Budget email provider subprocessor
     in privacy policy if mailboxes process user emails.
3. **Cutover checklist:**
   - Update Railway `SITE_URL=https://<domain>`, redeploy; update Google OAuth
     authorized redirect URI `<domain>/api/auth/google/callback`; regenerate
     static SEO assets with `SITE_URL=https://<domain> npm run seo:build` and
     `npm run og:build` if OG text/domain changes; verify `robots.txt`,
     `sitemap.xml`, canonical/hreflang, OG/Twitter/JSON-LD (test URLs), 301
     from Railway default domain if desired (canonical at least), `npm run
     smoke -- https://<domain>`; update README/docs/`.env.example` examples.
   - Set manifest `id`/`start_url`/`scope` to domain-relative `/` (already
     relative) and ensure service worker cache version bump; add universal/
     app links metadata later if packaged.
   - Choose bundle IDs (reverse-DNS on owned domain, e.g.
     `com.<name>.saber`), app store seller name, support URLs before creating
     store listings; register social handles matching the name.
   - Add `public/.well-known/security.txt` (contact, policy, expiry) and a
     vulnerability disclosure email; no need to expose personal phone/address
     beyond LSSI-required legal notice.

Acceptance: brand clearance memo/decision recorded; custom domain live with
HTTPS + email + legal pages at stable URLs; `SITE_URL`/OAuth/SEO/OG all match;
no placeholder `saber.up.railway.app` left in served pages.

---

## 3. App packaging (Capacitor / stores)

### Recommendation

Stay **web/PWA first** for launch (`docs/WEB_VS_NATIVE.md`): no store fees/
review, instant updates, share/challenge links work everywhere, no native
runtime. Package only when store discovery, rewarded ads or IAP justify it.
Existing PWA is solid: manifest, icons, maskable icons, offline shell/SW,
install/update UI, shortcuts, offline pill; `tests/pwa.test.js` covers it.

### PWA gaps to close even without stores

- iOS Safari has no install prompt: current install pill + Share hint exists;
  verify on iOS 18+/Safari (standalone safe-area, status bar, storage
  eviction/7-day ITP concerns for localStorage — PWA standalone storage usually
  persists, but sign-in/sync mitigates).
- Offline: solo play/shell cached; live groups/auth/crowd stats need network
  and show offline pill/fallbacks; PWA update flow requires user tap (fine).
- Web push notifications not implemented (streak reminders would need VAPID/
  service-worker push or native wrapper; decide if needed — adds permission
  prompt/privacy disclosure).
- Share sheet: Web Share API where available; challenge links include item
  ids — make sure new rotation/legacy map keeps old links working.
- Accessibility/PWA audit (Lighthouse, axe), ES `lang` update, manifest
  `lang` (currently `en` even in ES UI; can set dynamically or leave).

### If packaging with Capacitor (same web code, `capacitor/` shell)

1. **Architecture:** Capacitor 7+ wrapper loading bundled `public/` assets
   (offline-first) and calling production HTTPS `SITE_URL` APIs for auth/sync/
   groups/suggestions/crowd; disable service worker inside native WebView or
   ensure it doesn't conflict with bundled assets; configure `server.url` only
   for dev, `allowNavigation` restricted; Android cleartext off, iOS ATS no
   arbitrary loads; handle status bar/safe areas/keyboard/back button/external
   links (system browser for legal/Google OAuth); test both languages.
2. **Auth:** do not embed Google login in a plain WebView (Google blocks
   embedded user-agents; Apple guideline risk). Use system browser /
   `ASWebAuthenticationSession` / Chrome Custom Tabs via a Capacitor browser
   plugin, deep-link callback to app, or native Google Sign-In SDK **plus**
   Sign in with Apple / alternate login per Apple 4.8 (`LEGAL_PRIVACY.md` §6);
   cookies/session persistence must work in WebView; test logout/delete.
   Alternative: ship v1 store app guest-only (no login) to avoid account/
   deletion/alternate-login complexity? But sync/groups without login still
   work for groups; evaluate.
3. **Deep links/universal links:** `?ch=…`, `?chdate/chmix/chitems/chn`,
   `?group=CODE`, `?start=daily|practice`, `?lang=es`: configure iOS Universal
   Links (apple-app-site-association) + Android App Links (assetlinks.json) on
   custom domain; fallback to web URL when app not installed; handle warm/cold
   start; privacy: challenge name in URL; ensure app links don't leak query to
   external sites.
4. **Store requirements:** per `LEGAL_PRIVACY.md` §6 — App Privacy/Data safety,
   privacy policy + support URL, account deletion web link, privacy manifest
   (`PrivacyInfo.xcprivacy`) + third-party SDK manifests/signatures, remove
   demo shop / real IAP, CMP + ATT only if ads/tracking, UGC controls (names,
   suggestions) per Apple 1.2, age ratings, DSA trader status, test accounts/
   review notes, Play closed testing requirement, bundle IDs/signing/CI
   (fastlane/GitHub Actions or local Xcode/Android Studio), store assets EN/ES
   (screenshots, description, keywords, icon, feature graphic), version/tag
   release process and rollback.
5. **Native niceties (phase 2):** native share sheet, haptics, push
   notifications (streak/group invites; permission just-in-time + privacy), IAP
   via RevenueCat/StoreKit/Play Billing, AdMob rewarded/banner after consent.
6. **Effort/cost:** Capacitor shell + deep links + auth + store assets ~1–2
   weeks; store review 1–2+ weeks; Apple Developer 99 USD/year, Google Play 25
   USD one-time; ongoing two release channels and WebView QA. Keep PWA live
   alongside.

Acceptance for store submission: all `LEGAL_PRIVACY.md` §6 boxes checked;
production custom domain/HTTPS; demo/simulated features clearly handled per
store rules; live OAuth tested in native flow (or guest-only design); deep
links tested; crash/smoke on real iOS + Android devices; privacy labels match
actual network traffic (verify with proxy).

---

## 4. Analytics, measurement and crash/error visibility

### Current state (verified)

- **No analytics/tracking.** No third-party scripts, no cookies beyond auth,
  CSP `connect-src 'self'`; `localStorage` `metrics`/`history` are local only
  and never aggregated unless the user signs in and syncs (`daily_results`,
  `runs`, `fun` votes) — biased to signed-in users and not real analytics.
- No server-side error reporting (errors go to stdout JSON logs only), no
  uptime monitoring, no funnel/KPI dashboard.
- Existing signals usable without new tracking: `/api/health` (uptime),
  suggestion counts, groups rooms/matches, Google sign-in users (tiny), crowd
  stats once built (completions, scores, answer accuracy, by date/preset),
  Railway metrics/logs (request counts/status/duration, no bodies), local
  metrics inaccessible centrally.

### What to measure (launch KPIs)

- **Acquisition/retention:** daily players/completions, 7/28-day unique-ish
  activity (see privacy caveat), D1/D7/D30 return rate, new vs returning,
  language split EN/ES, preset/category mix.
- **Engagement:** daily completion rate, time per round, fun up/down,
  share/challenge creation (needs event), challenge acceptance, practice/
  Blitz/game-mode usage, archive usage, group rooms created/joined/finished,
  suggestion submissions, account sign-in conversion.
- **Content quality:** average score by daily, per-question accuracy/difficulty
  from crowd stats, skip rates, streak distribution (if consented analytics).
- **Reliability:** JS errors/crash-free sessions, API 5xx/latency, offline
  install/update success, PWA install rate (if measured), web vitals.
- **Monetisation (later):** paywall conversion, ARPPU, refund rate, ad
  opt-in/fill — only needed after payments/ads ship.

### Measurement options & recommendation

| Option | Data/privacy | Consent need (Spain/EU) | Fit |
|---|---|---|---|
| **A. Aggregate-only server counters (first-party)** — count completions, presets, languages? Add tiny `/api/events` or derive from crowd stats/group tables/auth; store per-day counters only, no identifier/cookie/IP persisted | Anonymous counters; no terminal storage access if client sends nothing? (needs POST; transient IP for rate limit) | Likely no cookie banner under anonymity + legitimate interest; disclose in privacy policy; confirm audience-measurement exemption/legitimate interest with counsel | Best for launch baseline: completion, preset mix, language if sent, groups, suggestions; **cannot measure D1/D7/unique users** reliably |
| **B. Self-hosted cookieless analytics (Plausible/Umami/Fathom/Matomo)** | Pageviews/events; no cookies; typically short-lived IP processing/hash then discard; server in EU; still personal data (IP) under GDPR though ePrivacy storage may not apply | If no cookie/localStorage and IP discarded, often run without consent under legitimate interest; but AEPD audience-measurement guidance conditions must be checked; safest add to privacy notice and document DPIA/LIA; if tool sets any storage → consent required | Best balance for pageviews/sources/referrers/funnels without surveillance; needs CSP update (`script-src`/`connect-src`), privacy/subprocessor + cookie policy update, self-host in EU or EU vendor |
| **C. Product analytics (PostHog self-hosted/EU cloud, GA4, Firebase, Mixpanel, Amplitude)** | Cookies/localStorage/device IDs, event streams, session replay (avoid), cross-device | Consent required for analytics storage/access (CMP); PostHog EU/self-host can reduce transfers; GA4 needs CMP/Consent Mode + DPA; heavy privacy/store data-safety impact | Use only if product experimentation needs per-user funnels/retention; defer until paid growth; avoid GA4 if privacy promise matters |
| **D. Local-only metrics (current)** | Nothing leaves device | None | Useless centrally; keep local stats for players only |

**Recommendation for launch:** implement **A + B** in that spirit:
- Add a small **first-party event endpoint** (`POST /api/metrics/event`) that
  accepts only a fixed event type enum (`daily_start`, `daily_complete`,
  `practice_start`, `share`, `challenge_create`, `group_create`, `signin_complete`,
  `suggestion_submit`, `install_prompt`, etc.) + optional preset/kind (no
  user/device IDs, no free text, no IP storage; body ≤512 bytes; rate limit in
  memory; increments a daily counter row `analytics_daily(day, event, dim,
  count)` in Postgres). Client batches/sends best-effort, offline ignored; no
  cookies/localStorage needed beyond existing state. Disclose in privacy
  policy. Gives completion/preset/share proxy counts; **don't call these
  "users"** (they are events).
- For **unique visitors/retention/sources and error visibility**, self-host a
  cookieless analytics tool (Plausible/Umami) in the EU or use its EU-hosted
  plan with DPA, configure no cookies, IP anonymisation/discard, and add its
  script/domain to CSP; or add a consent-gated PostHog/GA4 only if D1/D7
  per-user cohort analysis is truly needed (requires consent banner + cookie
  policy + store forms). Do not add Google Analytics/Ads before legal/CMP work.
- **Crash/error visibility:** start with server structured logs + health
  checks/uptime monitor (e.g. UptimeRobot/Better Stack) and client
  `window.onerror`/`unhandledrejection` counters posted to the event endpoint
  (aggregate error codes only, no stack/user data) or Sentry/GlitchTip with
  `sendDefaultPii:false`, IP scrubbing, EU region, DPA (declared in privacy).
- **Event taxonomy v1** (names fixed, EN keys, no free text):
  `app_open` (once/session if tool allows), `daily_start`, `daily_complete`
  (dim: preset, category, lang), `daily_abandon` (if possible), `practice_start/
  complete`, `blitz_start/complete`, `mode_start` (turn/golden/grid),
  `challenge_create`, `challenge_open` (server page? query not logged today;
  event from client), `share_click`, `group_create`, `group_join`,
  `group_finish`, `signin_start/callback/complete` (server OAuth events,
  no PII), `account_delete`, `suggestion_submit`, `install_prompt_shown/
  accepted`, `dive_log_open`, `error` (code only), `fun_vote` (signed-in or
  event). Define dashboards: daily completions by preset, fun ratio, share
  rate, group funnel, auth funnel, error rate.
- **Consent/store impact:** any analytics tool/CDN must be added to CSP,
  privacy policy subprocessor list, cookie policy inventory, and (if packaged)
  App Privacy/Data safety forms. Do not leak challenge names/group codes/emails
  into analytics URLs—disable query-string collection/redact.
- **Acceptance:** baseline dashboard live before launch; server event table
  contains no PII columns; privacy/cookie pages updated; tests cover event
  validation/rate limit/no body logging; documented how D1/D7 will be measured
  (consented analytics or accepted limitation).

---

## 5. Operations, reliability, moderation and launch hygiene

| Gap | Current finding | Concrete action |
|---|---|---|
| **Backups / restore** | Railway Postgres has no backup schedules (`docs/REPORT.md`); no restore drill | Enable Railway volume backups or scheduled `pg_dump` to object storage with encryption; retention 7 daily/4 weekly/3 monthly; test restore into a scratch DB and document RTO/RPO in `OPERATIONS.md`; monitor failures |
| **Live Google OAuth** | Code complete and mock-tested; production `authEnabled:false` without `GOOGLE_CLIENT_ID/SECRET` | Create Google Cloud project/OAuth Web client, consent screen with homepage/privacy/terms URLs, redirect URI `<SITE_URL>/api/auth/google/callback`, set secrets in Railway, E2E test login/sync/export/delete; add Google OAuth verification if branding requires |
| **Domain/SEO drift** | placeholder `saber.up.railway.app` in static/OG while live is service URL | See §2: custom domain + `SITE_URL` + `seo:build`/`og:build`, update tests placeholders? tests expect documented placeholder; verify served pages; add legal/contact pages to sitemap |
| **Suggestions moderation** | Out-of-band status only; no admin UI; rate limiter in-memory per instance; `user_id` set NULL on account deletion while text stays | Add minimal moderation workflow (CLI/SQL export or admin page with auth): list pending, approve→add answer to bank via PR/seeds, reject, delete; retention job; shared rate limit (Postgres token bucket or keep single replica documented); profanity/URL filtering; disclose retention |
| **Groups/UGC moderation** | Private rooms by 6-char code, display names (≤24 chars), no report/block/chat; `group_matches` names retained forever; room tokens stored in localStorage; share/join code brute-force possible? 6 chars from 32 alphabet = ~1B codes, poll rate not limited globally | Add display-name/profanity filter + "Report room/name" link (mailto/form) + Terms acceptable use; retention/pseudonymisation for `group_matches`; rate-limit group create/join per IP; cap rooms; review ability to enumerate codes; document groups in privacy policy; confirm `groups` cleanup TTL works in production |
| **Rate limiting/abuse** | In-memory per instance (suggestions; groups/auth loops no global limit); single replica note in docs | Add shared limiter or keep 1 replica; cap `/api/auth/*`, `/api/groups/*`, `/api/crowd/*`; body caps exist (64KB sync/groups, 8KB suggestions); monitor 429/5xx; consider WAF/Railway rate limits |
| **Sessions/account security** | HttpOnly/SameSite/Secure cookies, hashed tokens, 30-day sessions; no 2FA on Google/Railway/GitHub accounts | Enable 2FA on Google Cloud/Railway/GitHub/registrar; rotate secrets if exposed; least-privilege Railway/Postgres; document session revocation/incident runbook; `security.txt` + vulnerability disclosure |
| **Security headers/CSP** | Strong self-only CSP, nosniff, HSTS on HTTPS, frame deny, permissions policy; CSP allows inline styles (`unsafe-inline` style only) and Google avatar hosts; no external scripts | Keep CSP tight when adding analytics (nonce/hash if inline; explicit domains); run `npm audit` (only `pg` runtime; dev pg-mem); review `pg` updates; add CSP report-only staging; dependency lock integrity; secret scanning in CI |
| **Testing gaps** | 12 Node test suites via pg-mem; no real Postgres integration in CI? (pg-mem only), no browser E2E, live OAuth/groups untested; GitHub Actions runners were externally queued (`REPORT.md`) | Add CI Postgres service container job (schema/migrations/crowd/payments) alongside pg-mem; add Playwright smoke E2E for daily play/sign-in mock/group flow/offline/PWA/legal routes; run Lighthouse/axe; restore CI runners or use alternative; keep `npm test` green |
| **Accessibility/EAA** | Big targets, focus-visible, reduced-motion, aria-live root, localized labels; no formal audit/statement; EAA scope may apply if monetised | Run axe/Lighthouse + keyboard/screen-reader audit; fix contrast/focus/labels; add `/accessibility` statement + feedback contact; check EAA/consumer scope with counsel; test sizing slider keyboard + modals focus trap |
| **Support & incident response** | No support contact/status page; no GDPR breach/erasure runbook in-product; no privacy request email | Publish `/support` + email aliases; define SLA/response templates; GDPR request log/process (Art. 12, 1 month), breach 72h runbook (`LEGAL_PRIVACY.md` §4); status/uptime monitor; incident comms template |
| **Legal/store dependencies** | No legal pages or store accounts; demo shop/ads must not be misrepresented | Execute `LEGAL_PRIVACY.md`; launch free web first; decide store packaging per §3 after brand/domain/legal/ops gates |
| **Content freshness/QA** | Bank unreviewed metadata; archive mutable; simulated Dive Log clearly labelled | Execute `QUESTION_BANK_EXPANSION.md` + `DAILY_ROTATION.md` + `CROWD_STATS.md`; publish About/editorial & errata page |

### Suggested go/no-go gate for public web launch

Before a public launch announcement (can soft-launch privately earlier):

- Legal pages live in EN/ES with real operator identity, linked in footer and
  auth modal; cookie policy matches actual storage; account deletion web page
  and retention cleanup implemented (groups/suggestions/backups).
- Backups configured + restore drill passed; live Google OAuth tested (or
  explicitly omitted and auth hidden gracefully); custom domain + email +
  HTTPS + SEO/OG/OAuth URLs consistent.
- Question bank at least Gate A/B per `QUESTION_BANK_EXPANSION.md`, 100%
  reviewed metadata, source links shown, immutable schedule for ≥30 days with
  14-day cooldown, CI gates passing; existing 122 items re-reviewed.
- Crowd stats either shipped per `CROWD_STATS.md` with thresholds/privacy or
  clearly labelled simulated (acceptable for launch if roadmap accepts it);
  analytics baseline events/dashboard live with privacy notice updated.
- Payments: free launch with demo shop not misleading, or full paid stack
  tested. App stores: only after §3 + legal §6 checklists.
- Ops: shared rate limit or single replica, moderation/support email live,
  accessibility pass, smoke + E2E + Postgres CI green.
