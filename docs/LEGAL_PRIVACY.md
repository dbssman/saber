# Saber — legal, privacy, cookie and consent plan (Spain/EU + app stores)

Status: **investigation + implementation plan**, 2026-12-31. Implementation
status: the six legal pages (EN/ES) are now server-rendered in `src/legal.js`
with configurable `LEGAL_*` operator placeholders, linked from the app footer
and sign-in modal, listed in sitemap/robots, covered by `tests/legal.test.js`;
the consent manager (`public/consent.js`, no banner while `ANALYTICS_ENABLED`/
`ADS_ENABLED` are false) and retention cleanup (`src/retention.js`,
`002_retention.sql`, account deletion deleting linked suggestions) are
implemented. This document remains a product/compliance plan, **not legal
advice**: have Spanish counsel review the final pages, controller identity,
retention schedule and any store declarations before publishing. Law and store
policies change; re-verify the linked official sources at publication time.

Sources checked for this plan:

- GDPR Regulation (EU) 2016/679 — <https://eur-lex.europa.eu/eli/reg/2016/679/oj>
- LOPDGDD (Spain, LO 3/2018) — <https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673>
  (Art. 7: digital consent age in Spain is **14**)
- LSSI-CE (Spain, Ley 34/2002) — <https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758>
  (Art. 10 information duties; Art. 21 commercial communications; Art. 22.2
  cookies/terminal-equipment storage)
- ePrivacy Directive 2002/58/EC, Art. 5(3) — <https://eur-lex.europa.eu/eli/dir/2002/58/oj>
- AEPD cookie guidance — <https://www.aepd.es/guias/guia-cookies.pdf>
- Apple App privacy details — <https://developer.apple.com/app-store/app-privacy-details/>
  and App Review Guidelines — <https://developer.apple.com/app-store/review/guidelines/>
- Google Play Data safety — <https://support.google.com/googleplay/android-developer/answer/10787469>
  and account deletion requirement — <https://support.google.com/googleplay/android-developer/answer/13327111>

---

## 1. Current-state data inventory (verified in code)

Saber is unusually privacy-light today: no analytics script, no ad SDK, no
third-party font/CDN request, strict self-only CSP (`connect-src 'self'`), and
all solo play works locally. The legal work is therefore mostly **disclosure,
controller identity, retention and account/UGC hygiene**, not retrofitting a
tracker.

### 1.1 What stays on the device (no server receipt)

| Storage key / cache | Written by | Contents | Personal data? | Purpose | Exemption view (LSSI 22.2) |
|---|---|---|---|---|---|
| `localStorage['saber.v1']` | `public/app.js` | Language, mix/category, custom presets, tournaments, streak/best/days, `today`, `dailyResults` (scores, `marks`, `items`, and `answers` including typed rarity answers and guesses), last 80 `history` runs, local `metrics`, `adsToday`, `deleted*` tombstones | Yes, on device (free-text answers, game history) | Core game state and offline play | Strictly necessary to provide the requested game; no server transfer unless the user signs in (sync) or performs an action below |
| `localStorage['saber.v1.premerge']` | `public/app.js` | One-time backup of local state before first sync merge | Same as above | Safety backup during sync | Strictly necessary / short-lived local copy |
| `localStorage['saber.suggestions.v1']` | `public/app.js` | Locally saved name-one suggestions (prompt id, text, date) | Yes (free text) | Keep local copy when offline | Necessary for the suggestion feature |
| `localStorage['saber.groups.v1']` | `public/groups.js` | Recent rooms: **`pid` bearer token**, display name, group name, code, timestamp | Yes (name + secret room token) | Reconnect to a room after reload | Necessary for live groups; token is a credential (see §7) |
| `localStorage['saber.pwa.installDismissed']`, `saber.pwa.updateSnoozedUntil` | `public/pwa.js` | UI preference flags/timestamp | No | Install/update UX | Necessary UI preference |
| Service worker caches (`saber-shell-*`) | `public/sw.js` | App shell, fonts, icons, questions; **not** user data or API responses | No | Offline app shell | Necessary for offline PWA |
| URL query params (`?ch=`, `?group=`, `?date=`, `?lang=`, `?reset=1`, `?ads=`) | App | Challenge score/date/name (max 24 chars) and item ids + optional `chn` name; group code; language; dev helpers | Yes (challenge name in URL / browser history) | Sharing/challenges, groups, i18n | Feature-necessary; challenge URL is user-initiated sharing |

### 1.2 Cookies set by the server

| Cookie | Where | Attributes | Lifetime | Purpose | Personal data / necessity |
|---|---|---|---|---|---|
| `saber_session` | `src/auth.js` (Google OAuth callback) | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` on HTTPS; opaque 256-bit token; only SHA-256 hash stored in `sessions.token_hash` | 30 days (`SESSION_MAX_AGE_SEC`), revoked on logout/account deletion | Keep the optional Google account signed in | Strictly necessary for the login/sync feature; exempt from consent but must be disclosed |
| `saber_oauth` | `src/auth.js` (Google OAuth start) | `HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, `Secure` on HTTPS; single-use transaction id | 10 minutes | Bind OAuth `state`/PKCE/nonce transaction to this browser | Strictly necessary for secure login; exempt from consent but must be disclosed |

No other cookies are set today. There is no consent banner because no
non-essential cookie or storage is used today; see §5 for the required
informational notice and the future CMP spec.

### 1.3 Server/PostgreSQL data (`src/migrations/001_init.sql`)

| Table | Personal data | Source | Retention today | Notes / gap |
|---|---|---|---|---|
| `users` | `google_sub` (stable Google id), `email`, `email_verified`, `display_name`, `avatar_url`, `locale`, timestamps | Google OAuth (`openid email profile`) | Until account deletion | Cascade on `DELETE /api/auth/account`; Google profile data is also processed by Google under its own terms |
| `sessions` | `token_hash`, `user_id`, created/last-seen/expiry/revoked | Session creation | 30 days; expired rows cleaned on auth start/callback | No server-side IP stored |
| `oauth_transactions` | `state_hash`, `pkce_verifier`, `nonce_hash`, `return_to`, timestamps | Login start | 10 minutes; expired rows cleaned on auth start/callback | `pkce_verifier` is a short-lived secret; protect DB |
| `daily_results` | `user_id`, `date`, `preset`, `score`, `max_score`, `marks_json`, `items_json`, **`answers_json`** (includes typed rarity text and estimate guesses), `fun`, `repair_json`, timestamps | Signed-in sync | Until account deletion; no inactivity purge | Only signed-in users who sync; not a crowd-stat data source as-is |
| `runs` | `user_id`, compact run metadata/scores/fun | Signed-in sync | Until account deletion | No per-answer data |
| `user_settings` | `lang`, `mix` | Signed-in sync | Until account deletion | |
| `user_presets`, `tournaments` | User-created names/configs | Signed-in sync | Until account deletion | |
| `question_suggestions` | `prompt_id`, **free-text `suggestion`**, `lang`, `status`, `created_at`, nullable `user_id` (`ON DELETE SET NULL`) | `POST /api/suggestions` (guest or signed-in) | Indefinite; **ownership is nulled, text retained on account deletion** | Free text may contain personal data; no moderation UI/retention job |
| `groups` | Room name, player display names (≤24 chars), secret `playerId`s, public ids, answers (incl. rarity typed text), scores, host state | Live groups | 12 h inactivity TTL (swept every 30 min/on poll) | Accessible by 6-char code to anyone with the code; no account required |
| `group_matches` | `code`, session id, **player display names**, per-question results (incl. answers), totals, winner ids | Completed group session | **Retained indefinitely** (no TTL/delete) | Persistent personal data with no erasure path today; must be addressed |
| `schema_migrations` | migration names | db startup | Indefinite | Not personal |

### 1.4 Transient network processing, logs and third parties

- **IP address:** only processed in memory for the `/api/suggestions` rate
  limiter (30 requests / 10 min per IP, per server instance; no IP persisted by
  app code). Any reverse proxy/host (Railway edge, build/runtime platform) may
  process IPs, timestamps and request metadata under its own logs/DPA.
- **App logs (`src/server.js`):** one JSON line per request with `method`,
  `pathname` (no query string), `status`, `durationMs`, `requestId`, timestamp
  and level. No headers, cookies, bodies, tokens or IP are logged.
- **Google:** only when auth is enabled: browser redirects to Google OAuth,
  server exchanges code with Google and verifies ID token via Google JWKS;
  `avatar_url` points at `googleusercontent.com` and the browser may load it
  (CSP explicitly allows Google avatar hosts), exposing the user's IP to Google.
  Google acts under its own privacy policy/terms for the sign-in interaction.
- **Hosting/DB:** Railway (web service + PostgreSQL). Subprocessor list, DPA
  and region/international-transfer safeguards must be confirmed and listed in
  the privacy policy.
- **Not present:** no analytics, crash reporting, ad network, push service,
  email provider, payment processor or social SDK. The `?ads=` layout mock makes
  no network request; the shop is a clearly labelled demo.

### 1.5 User-facing gaps found

1. No privacy policy, cookie policy, legal notice, terms, account-deletion web
   page or support/contact page; the home footer only links to stats and the
   demo shop (`public/app.js`, `public/i18n.js`).
2. No operator identity/contact details anywhere in the repo or live site.
3. `public/index.html` still contains placeholder domain `https://saber.up.railway.app`
   for static fallbacks while the live URL is the Railway service URL.
4. Account deletion leaves `question_suggestions.text` in place and does not
   touch `group_matches` (no account link, but display names/answers persist).
5. No documented retention for `daily_results`, `runs`, `question_suggestions`,
   `group_matches`; no backup/restore drill (see `docs/REPORT.md` /
   `docs/OPERATIONS.md`).
6. Google OAuth is not configured live yet, so no live Google consent screen
   has been reviewed for privacy/terms links.
7. There is no age statement; Spain's digital consent age is 14 (LOPDGDD art. 7),
   and `groups`/`suggestions` accept user-entered text without an age gate.

---

## 2. Legal framework and what it obliges Saber to do

| Regime | Applies because | Concrete obligations for Saber |
|---|---|---|
| **GDPR** (EU 2016/679) | Account, sync, groups, suggestions, server logs/security and any future analytics/payments process personal data of users in the EU; Saber offers EN/ES to Spain | Controller identity (Art. 13), purposes + legal bases (Art. 6), recipients/transfers (Art. 13(1)(e)-(f)), retention (Art. 13(2)(a)), data-subject rights (Arts. 15–22, response within 1 month — Art. 12(3)), security (Art. 32), breach notification to AEPD within 72 h where required (Arts. 33–34), records of processing/DPIA screening (Arts. 30, 35), privacy by design (Art. 25), valid consent where relied on (Arts. 7, 8) |
| **LOPDGDD** (Spain) | Spanish users; implementing GDPR | Age of digital consent **14** (Art. 7); Spanish-language rights/notice expectations; AEPD is the supervisory authority; Spanish counsel review |
| **LSSI-CE** (Spain) | Information-society service offered in Spain, including a free ad-supported/demo service | **Art. 10 legal notice**: operator legal name, NIF/CIF, registered address, email (and other contact data required in the notice), activity, registry data if applicable, hosting info, IP/copyright policy, applicable law; **Art. 21** prior opt-in for commercial email/SMS (none planned); **Art. 22.2** information + prior consent for non-essential cookies/terminal storage, and information on how to reject/withdraw |
| **ePrivacy Directive / AEPD cookie guide** | Cookies and `localStorage`/service-worker cache access terminal equipment | Consent required for non-essential storage/access (analytics, ads, preferences beyond strict necessity); essential cookies/storage exempt but must be described; consent must be prior, granular, informed, active, as easy to reject as accept, no pre-ticked boxes/cookie walls; withdrawal as easy as giving; consent proof/versioning; technical cookie audit |
| **Consumer law (TRLGDCU / Directive 2011/83/EU)** | Only if/when paid features launch (shop is demo today) | Pre-contract info (identity, price with taxes, duration, cancellation, withdrawal, complaints), express consent + acknowledgement for immediate digital access and loss of 14-day withdrawal right, confirmation email/invoice, terms fair and transparent, customer support/ADR info |
| **DSA** (EU 2022/2065) | App-store distribution in EU and UGC/ hosting aspects; micro/small-enterprise carve-outs may apply | App store seller/trader status where required (Apple/Google ask for EU trader status); notice-and-action/contact for illegal content if hosting UGC at scale; keep Terms + moderation route. Confirm exact micro/small-enterprise exemptions with counsel |
| **European Accessibility Act** (Directive 2019/882, applicable from 28 Jun 2025) | Consumer-facing e-commerce/service if monetised; micro-enterprise services may be exempt | Check scope with counsel; at minimum keep accessibility statement/basics and WCAG AA target (see `LAUNCH_GAPS.md`) |
| **Apple / Google store policies** | Only if packaged for App Store/Google Play | Privacy policy URL, App Privacy / Data safety forms, in-app + web account deletion, UGC moderation/reporting (Guideline 1.2 if UGC), alternate login if using Google sign-in (Guideline 4.8), privacy manifests, age rating, payments rules, trader status (details in §6) |

---

## 3. Legal pages to publish (content spec and URLs)

Publish **static, crawlable, bilingual EN/ES pages** under stable paths with
matching language alternates, linked from a persistent footer on every game
screen and from store metadata. Suggested canonical URLs (trailing slash; serve
both `/privacy` and `/es/privacidad` or one URL per locale with `?lang=es`-style
hreflang equivalents — pick one scheme and use it everywhere):

| # | Page | Suggested URL (EN / ES) | Legal basis | Must contain (concrete outline) |
|---|---|---|---|---|
| 1 | **Privacy Policy** | `/privacy` · `/es/privacidad` | GDPR Arts. 12–14; LOPDGDD; LSSI | §3.1 below |
| 2 | **Cookie Policy** | `/cookies` · `/es/cookies` | LSSI Art. 22.2; AEPD guide | §3.2 below |
| 3 | **Legal Notice (Aviso legal)** | `/legal` · `/es/aviso-legal` | LSSI Art. 10 | Operator full legal name, NIF/CIF, registered address, contact email, activity, hosting provider, registry/authorisation data if any, intellectual-property notice, link policy, applicable law/jurisdiction, last-updated date |
| 4 | **Terms of Use** | `/terms` · `/es/terminos` | Consumer law (if paid), contract, UGC | §3.3 below |
| 5 | **Account deletion** | `/delete-account` · `/es/eliminar-cuenta` | GDPR Art. 17; Google Play account-deletion requirement; Apple 5.1.1(v) | Public web resource explaining how to delete an account **without installing the app** (email/form/URL), what is deleted vs retained (including `group_matches`/suggestions policy), expected timing (e.g. within 30 days; confirm backups expiry), link to in-app deletion (`Account → Delete account`), contact for problems; reference app/developer name as on store listing |
| 6 | **Support / Contact & moderation** | `/support` · `/es/soporte` | LSSI Art. 10; Apple 1.5; DSA contact point; Google Play store listing | Support email/form, response expectations, report-abuse/moderation contact (group display names, suggestions), security/vulnerability disclosure address, accessibility contact |
| 7 | **About / editorial & credits** (recommended) | `/about` · `/es/acerca` | Transparency / AI disclosure / trust | Who edits questions, human fact-check workflow, source links, AI-assisted drafting disclosure, data/method notes, link to sources, version/credits, not affiliated with third parties |
| 8 | **Accessibility statement** (recommended) | `/accessibility` · `/es/accesibilidad` | EAA check; store accessibility | Conformance target (WCAG 2.2 AA), known limitations, feedback contact |
| 9 | **Cookie settings** (future) | `/cookie-settings` or CMP modal | LSSI 22.2 / GDPR 7(3) | Only needed when non-essential cookies/analytics/ads are added: reopen consent, granular toggles, withdraw/reject as easily as accept, consent version/time |

### 3.1 Privacy Policy — required sections

1. **Who we are** — legal controller name, NIF, address, contact email,
   DPO name/email if appointed (not mandatory for a small app, but name a
   privacy contact), EU representative only if not established in the EU (if
   the developer is established in Spain/EU, not needed).
2. **Summary in plain language (EN/ES)** — "No sign-up needed to play; no ads
   or trackers today; solo progress stays on your device; signing in is
   optional; groups/suggestions are user content; anonymised crowd stats may be
   counted."
3. **Data we process, purposes and legal bases** — replicate the tables in §1
   as user-readable rows:
   - Local gameplay/settings on device — provide the game/offline mode —
     contract/requested service; not sent unless a feature is used.
   - Optional Google account (`sub`, email, name, avatar, locale) and sync of
     scores/runs/answers/presets/tournaments — provide cross-device sync —
     Art. 6(1)(b) contract (login is optional; guest play remains).
   - Google OAuth sign-in — contract; note Google processes the sign-in under
     its own policy; link Google privacy policy.
   - Live groups (display names, answers, scores, room state; 12 h TTL; match
     snapshots with retention you will set) — provide multiplayer —
     contract/legitimate interest (abuse prevention).
   - Name-one suggestions (free text, language, prompt, optional account link)
     — improve/curate answer lists and moderate abuse — consent at submit or
     legitimate interest for moderation; specify clearly.
   - Security, rate limiting and logs (transient IP for rate limiting; request
     metadata without IP/query/body) — legitimate interest in secuity/abuse
     prevention; retention.
   - Crowd stats (only after implementation; see `CROWD_STATS.md`) — aggregate
     gameplay answers/scores with no account/device/IP/free-text stored —
     legitimate interest/contract for service analytics; explain k-anonymity
     and that aggregates are not used to identify individuals.
   - Payments (if/when enabled) — contract, legal/tax obligations — name the
     PSP/Merchant of Record and store billing provider separately when added.
   - Analytics (if/when enabled) — consent where required; update this policy
     and the cookie policy before launch of the tool.
4. **Recipients / subprocessors** — table with provider, role, location/region,
   safeguard (adequacy/SCC/DPF or EU region), data categories, DPA reference:
   Railway (hosting/Postgres), Google (OAuth/profile if enabled), future
   payment PSP, future email provider, future analytics. State that data is not
   sold and no advertising/tracking occurs today.
5. **International transfers** — where Railway/Google/payment data is stored or
   accessed outside the EEA; safeguards (EU region where available, SCCs,
   supplementary measures); link to request a copy.
6. **Retention** — table aligned with the retention plan (§4) with concrete
   periods (not "as long as necessary" alone): account data until deletion;
   sessions 30 days; OAuth transactions 10 minutes; groups 12 h; group matches
   (recommended 30/90 days — decide before publication); suggestions (e.g. 12
   months or until reviewed + deletion); daily results/runs while account
   active + 12/24-month inactivity purge; server logs 30 days; backups 30–90
   days; anonymised crowd aggregates no fixed limit (irreversible).
7. **Your rights** — access, rectification, erasure, restriction, objection,
   portability, withdraw consent, no solely automated decisions/profiling;
   how to exercise (email + in-app export/delete), identity verification (only
   what is necessary), response within 1 month (extendable 2 months), right to
   complain to AEPD (`www.aepd.es`) or other EU authority.
8. **Account deletion & export** — exact paths: app Account modal → Delete
   account (with confirmation), web `/delete-account`; what is deleted /
   anonymised / retained and why; backup delay; JSON export endpoint
   `GET /api/auth/export`; local data clearing via browser site data (note
   `?reset=1` is a dev helper that only clears `saber.v1`, so do **not** present
   it as the general erasure control).
9. **Children/minors** — service not directed to under-14s; Spain digital
   consent age 14; if a user under 14 wants an account, parental authorisation
   route/contact or refuse; no age data collected; store age rating consistent.
10. **Cookies** — short summary + link to cookie policy.
11. **Security** — HTTPS, HttpOnly/SameSite/Secure cookies, hashed session
    tokens, strict CSP, access controls, backup/restore; no system is 100%
    secure.
12. **Changes/contact** — effective date, version, material-change notice
    (in-app banner/email where appropriate), contact details.

### 3.2 Cookie Policy — required sections

1. Plain-language explanation of cookies vs `localStorage` and that LSSI
   art. 22.2 covers both.
2. **Strictly necessary cookies table** with exact names, provider (Saber),
   purpose, type, duration, HttpOnly/Secure/SameSite and why exempt.
3. **Terminal storage table** for every key in §1.1 (name, contents, purpose,
   local-only vs sent on action, duration/clearing).
4. "**No analytics, advertising or tracking cookies today**; no third-party
   requests except Google OAuth/Google avatar when you choose to sign in."
5. **How to accept/manage/delete** — browser settings, clear site data;
   explain that blocking essential storage disables login/offline state, but
   solo play otherwise works; when CMP exists, link to Cookie settings.
6. **Consent statement** — because only strictly necessary storage is used,
   no consent request is shown; an informational notice/footer link suffices.
7. **Change log/versioning** — update this table in the same PR as any new
   cookie/storage/script; add a CI check or test that fails if a new
   `localStorage` key/cookie appears without a table entry.

### 3.3 Terms of Use — required sections

- Service description (daily trivia/estimate/name-one game, optional accounts,
  sync, live groups, suggestions, practice modes; beta/launch version).
- Eligibility: 14+ (or parental consent under 14), capacity to contract;
  minors' use supervised.
- Optional account via Google; accurate info; one account per person;
  credentials/session security; termination for abuse.
- **Acceptable use & user-generated content**: display names, group room
  names, suggestions, challenge names; no illegal, hateful, sexual, harassing,
  doxxing or personal data of others; licence granted to host/moderate/display
  UGC; moderation/report/removal; no chat is offered today; server-side name
  filtering or reporting channel to be added for store compliance.
- Gameplay/editorial: questions are for entertainment/learning; sources and
  explanations provided with reasonable care but may contain errors; report
  corrections; no gambling/prizes; scores/percentiles informational; simulated
  Dive Log labelled as simulated until live stats ship.
- Intellectual property: Saber name/logo, app code/content; third-party
  sources/attributions (e.g. Wikipedia CC BY-SA attribution where text is
  derived); feedback/suggestion licence.
- Availability & changes: no uptime guarantee for free web service, maintenance,
  feature changes, data loss limitations subject to mandatory consumer law.
- **Paid features (when enabled)** — prices incl. taxes, billing via store/PSP,
  auto-renewal/cancellation, restore purchases, refunds, EU 14-day withdrawal
  and immediate-access exception with express consent/acknowledgement,
  invoices, customer support/ADR.
- Liability: disclaimers to extent permitted; nothing limits mandatory consumer
  rights or liability for gross negligence/willful misconduct.
- Termination, governing law (Spanish law) and consumer jurisdiction (user's
  domicile for consumers); language versions equally authentic (state which
  prevails if inconsistent, usually Spanish for Spain); changes/version/date;
  contact.

### 3.4 Google OAuth consent-screen requirements

When enabling Google sign-in live, complete Google Cloud OAuth consent screen
branding/verification requirements: app name (matches store/app), support
email, app logo, **homepage URL, privacy policy URL, terms URL** pointing at
the published pages; authorized redirect URIs
`<SITE_URL>/api/auth/google/callback`; requested scopes stay `openid email
profile` (non-sensitive, but branding links are still required for a public
app). Add the privacy/terms links in the sign-in modal before redirecting to
Google ("By continuing you agree to…"). Confirm the app is not asking for
sensitive/restricted scopes.

---

## 4. Retention and deletion plan (concrete)

Recommended schedule to put in the privacy policy and implement via scheduled
cleanup jobs (`src/db.js`/cron or a maintenance route):

| Data | Retention | Deletion mechanism | Notes |
|---|---|---|---|
| Local device state | Until user clears site data / uninstalls | Browser site data; add an in-app "Clear local data" control later (with confirmation) | Do not call `?reset=1` a legal erasure tool |
| `users`, `sessions`, `oauth_transactions` | Account lifetime; sessions 30 d; OAuth 10 min; expired rows cleaned | `DELETE /api/auth/account` cascades users→sessions/daily_results/runs/settings/presets/tournaments; auth cleanup deletes expired sessions/txns | Confirm Google `sub`/email deletion completes; keep no shadow copy |
| `daily_results`, `runs` | Active account + **24 months inactivity** (recommended; pick a period) | Account deletion cascade + monthly inactivity purge | Disclose in policy; backups expire within backup retention |
| `user_settings`, `user_presets`, `tournaments` | Active account | Cascade on deletion | |
| `question_suggestions` | **12 months after last review** or 24 months if unreviewed? Choose and document; approved answers become curated content | Moderation workflow + cleanup job; on account deletion **delete** the user's suggestions or anonymise immediately and state it | Today `ON DELETE SET NULL` keeps free text; at minimum disclose it, better delete unless moderation/audit needs it; ensure suggestion text itself isn't personal data stored indefinitely |
| `groups` | 12 h inactivity TTL | Existing sweep + startup cleanup | Already implemented; verify polling/abuse can't extend forever |
| `group_matches` | Recommended **30 days** (or 90 days) then delete; or strip display names immediately after session and keep aggregate scores longer | Add `DELETE FROM group_matches WHERE created_at < cutoff` scheduled job; no endpoint needed | If keeping names, add a web deletion request path for participants; simplest launch-safe option: pseudonymise names (`Player 1…`) at snapshot time, or delete snapshots after 30 days. Update privacy policy + store declarations accordingly |
| Server logs | 30 days (unless host retains longer; configure Railway log retention) | Host log rotation/retention | App logs contain no IP/query/body; host proxy logs may contain IP — state in policy/subprocessor table |
| Crowd aggregates (new) | Indefinite while anonymous (or 24 months hot + archive) | Not personal data if aggregation/k-anonymity rules hold; no user link | No deletion needed; document irreversibility |
| Backups | 30–90 days rolling | Configure backup retention; restore drill; deleted rows age out with backups | Explain backup delay in deletion page |
| Payment/tax records (future) | Statutory accounting/tax periods (confirm with accountant; typically 4–6 years) | Retained by law, segregated | Disclose if paid features launch |

**Deletion runbook (user request):** verify identity (logged-in session or
email verification) → delete account via endpoint/SQL transaction → confirm
cascade counts → handle suggestions/group_matches per policy → confirm local
device data instructions → respond within GDPR deadline (1 month) → log request
internally without storing unnecessary ID copies. **Breach runbook:** detect →
contain → assess risk → notify AEPD within 72 h if required → notify users if
high risk → post-mortem; contacts and Railway/Google incident channels ready.

---

## 5. Cookie/consent UX plan

### Phase 0 — launch with no analytics/ads (current architecture)

- **No blocking banner** is legally required if only strictly necessary
  cookies/local storage are used; avoid dark patterns and banner fatigue.
- **Do show** a low-key first-visit informational notice or persistent footer
  links: "We use only essential cookies/local storage. No ads or tracking.
  Privacy · Cookies" with an "OK" acknowledgment (store acknowledgment? If you
  store it, that's another key → document it; simplest: dismissible inline
  notice without storage, footer always present).
- Footer links on every view: Privacy · Cookies · Terms · Legal notice ·
  Contact/Support; store language-appropriate URLs in both EN and ES.
- Cookie policy tables must match code exactly; add an automated check (scan
  `Set-Cookie`, `document.cookie`, `localStorage.setItem`) and test snapshots.

### Phase 1 — when analytics/ads/payments are added

- **Consent Management Platform (CMP)** required before any non-essential
  cookie/storage/script loads: granular purposes (analytics vs advertising vs
  personalisation), "Accept all" and "Reject all" equally prominent, no
  pre-ticked boxes, no consent by scrolling, consent before scripts,
  withdraw/re-open via persistent "Cookie settings", store consent
  proof/version/timestamp, reject path does not degrade core game; no cookie
  walls. If personalised ads in EEA/UK: Google-certified CMP + TCF v2.2 and
  Google Consent Mode; iOS ATT prompt only if tracking across apps/sites (not
  otherwise). See `ADS_ASSESSMENT.md`.
- Update cookie policy table, privacy policy, App Privacy/Data safety forms,
  and CSP (`connect-src`/`script-src`) before merge. Do not add ad SDKs before
  consent code is verified in a staging environment.
- If only self-hosted cookieless audience measurement is used (no cookies/
  localStorage, no cross-site IDs, short-lived hashed IP discarded), confirm
  with counsel whether it falls under an AEPD audience-measurement exemption or
  requires consent; in either case disclose it. See `LAUNCH_GAPS.md` §4.

---

## 6. App-store packaging privacy/legal checklist (only if packaged)

The recommended path is web-first/PWA (`docs/WEB_VS_NATIVE.md`). If Saber ships
via Capacitor to the App Store / Google Play, add these before submission.

### Both stores (privacy labels worksheet)

Current expected declaration (before analytics/ads/payments; re-do it after
any of those ship):

| Data type (Apple / Google Play wording) | Collected? | Linked to user? | Purpose | Shared? | Notes |
|---|---|---|---|---|---|
| Email address | Yes, only if user chooses Google sign-in | Yes (account) | App functionality (auth/sync) | Google is the auth provider; no sale | Optional — guest play works |
| Name (display name) / User ID / Device ID? | Yes: Google display name + `google_sub`/internal user id when signed in; **no device/advertising ID** | Yes | App functionality | No | Google ID token profile data |
| Gameplay content / Other user content / Other actions | Yes: scores, per-prompt answers incl. free-text rarity guesses, presets/tournaments, group answers; crowd aggregate answers | Linked for sync/account data; crowd aggregates must be truly anonymous and declared as not linked if design holds | App functionality; analytics if used to improve app | No (groups visible to room participants by design; not "sharing" with third parties) | Apple explicitly says game saves/multiplayer/gameplay logic = Gameplay Content |
| User content / Other user content: suggestions, display names, group names | Yes | Suggestions linked if signed in; groups unauthenticated display names visible to room | App functionality; moderation | No | Add report/block/moderation controls if UGC remains |
| Purchase history / Financial info | No today; Yes if paid features via StoreKit/Play Billing | Yes if account-linked entitlements | App functionality | Apple/Google process payment; developer does not receive card data | Store payments: declare purchase history/account data as applicable; web PSP changes declarations |
| Usage data / Diagnostics | No today; Yes if analytics/crash SDK added | Depends on tool; prefer aggregate/unlinked or obtain consent | Analytics/App functionality | Depends | Update after choosing a tool |
| IP address | Processed transiently for security/rate limiting and by host; **not stored by app**; may be in host logs | No app-side persistence | App functionality/security | Host subprocessor | Apple: if retained (or host logs retained), declare diagnostics/identifiers accordingly; check host retention |
| Location, contacts, health, photos, advertising data, tracking | No | — | — | — | No ATT prompt needed while no tracking |

- **Encryption in transit:** Yes (HTTPS/HSTS); declare on both stores.
- **Account deletion:** In-app path exists (`Account → Delete account`) and
  must have a **public web link** (`/delete-account`) for Google Play; Apple
  Guideline 5.1.1(v) requires in-app account deletion if account creation is
  offered. Make sure deletion also handles suggestions/group data per §4.
- **Privacy policy URL required** in App Store Connect and Play Console; also
  add "Privacy Choices" URL (account deletion/data export page) where useful.
- **Age rating & minors:** complete Apple age-rating questionnaire and Google
  IARC content rating honestly (likely 12+/Teen or lower for trivia/estimates;
  no gambling, no ads, no user chat); do **not** opt into Kids Category/Families
  unless you implement children's requirements; target audience 14+/18+ rather
  than children; state 14+ in Terms.

### Apple App Store specifics

- **App Privacy details** in App Store Connect must be accurate for app + all
  third-party SDKs (including Capacitor plugins, AdMob, analytics, billing);
  update whenever practices change (no app update needed for label edits).
- **Privacy manifest** `PrivacyInfo.xcprivacy`: declare required-reason APIs
  and tracking domains (own + third-party SDK manifests/signatures); Apple
  requires third-party SDK privacy manifests/signatures for listed SDKs. A
  Capacitor WebView app that only uses system APIs may have a small manifest —
  verify during build.
- **Guideline 4.8 (Login Services):** if Google sign-in is offered inside the
  iOS app, Apple requires an equivalent login option that limits data
  collection to name/email (typically **Sign in with Apple**) or an exception
  applies; Google-only login through a WebView is also risky UX/review-wise.
  Plan: native Google + Sign in with Apple, or email magic-link, or ship the
  iOS build without account login initially (guest-only) if acceptable.
- **Guideline 1.2 (User-Generated Content):** if display names/suggestions/
  room names are user-generated, implement filtering, report mechanism,
  blocking where applicable, published contact info; group rooms are private
  invite-only, but reviewers still check. No chat exists.
- **Guideline 5.1.1/5.1.2:** purpose strings only for permissions actually
  used (avoid adding notifications/location unless needed); data minimisation;
  account deletion; privacy policy link; no mandatory login for guest features.
- **Guideline 3.1.1 / 3.1.2:** digital features sold in-app must use In-App
  Purchase; external purchase links only via permitted entitlements per
  storefront (rules vary by region and change — verify at submission). If
  monetising later, use StoreKit 2, restore purchases, server notifications.
- **DSA trader status:** App Store Connect requires trader/non-trader
  declaration for EU distribution (and displays contact information for
  traders); complete before EU release; verify current Apple DSA process.
- **Developer program:** 99 USD/year; business entity needed for paid apps
  (individual seller name may be shown); tax/banking agreements; EU VAT/tax
  handled by Apple for store sales.
- **App review notes:** demo account or guest demo path, how groups work
  (room code), explain simulated vs live features (remove/disable demo shop
  before submission so reviewers don't flag non-functional purchases per 2.1).
- **Technical:** production HTTPS origin for API/groups; universal links for
  `?ch=`/`?group=` with web fallback; WKWebView cookies/localStorage behave
  differently (ITP) — test Google OAuth flow in ASWebAuthenticationSession/
  system browser rather than embedded webview; status bar/safe areas/back
  button; offline assets bundled rather than relying on service worker; splash
  screen; app icon; EN/ES screenshots; privacy-only age rating; ensure no
  `NSAllowsArbitraryLoads`.

### Google Play specifics

- **Data safety form** must be completed even if collecting nothing; declare
  collected/shared data as above, purposes (App functionality, Analytics only
  if used, Account management), encryption in transit, deletion mechanism;
  ephemeral processing rules apply (IP used only in memory may be handled per
  policy, but verify because host logs/analytics may change the answer);
  pseudo/anon data rules: crowd aggregates must be truly anonymous to be
  declared as anonymous; otherwise declare.
- **Account deletion:** in-app path **and** web URL in Play Console Data
  deletion section; deletion must be doable without reinstalling; disclose
  retained data (legal/security) and timeline; make `/delete-account` prominently
  accessible and reference "Saber" as on the store listing.
- **Privacy policy link** in store listing/Data safety; **support URL/contact**.
- **Payments:** if selling digital features, use Google Play Billing (or
  eligible regional user-choice/external-offers programs — verify current
  rules); 15%/30% service fee depending on program; handle restore, pending
  purchases, refunds via Play; if web-only free launch, no billing.
- **Testing/tracks:** new personal developer accounts must run closed testing
  with required testers/duration before production (verify current Play
  Console requirements); use internal/closed tracks + pre-launch report.
- **DSA trader status:** Google Play requires EU trader/non-trader declaration
  and verification for EU distribution; non-trader accounts face EU
  restrictions; complete before launch.
- **Target audience/content rating:** complete IARC questionnaire; not for
  children; no ads declaration; content is educational trivia.
- **Developer verification:** Google Play developer account verification and
  identity/address checks; keep D-U-N-S/business info ready if registering as
  an organisation; $25 one-time fee.
- **AD_ID permission:** remove/omit `com.google.android.gms.permission.AD_ID`
  if no advertising/analytics ID SDK; declare accordingly.
- **SDK Index:** any added Capacitor plugin/ad/billing/analytics SDK must be
  checked in Google Play SDK Index for data-safety guidance; include only
  needed.

### Packaging decision gate

Do **not** start store packaging until: privacy/legal pages live; retention
cleanup implemented; account deletion web page tested; UGC moderation/contact
ready; naming/trademark cleared; demo shop removed or real billing implemented;
pricing/business model decided (free vs IAP). Then budget 1–2 weeks Capacitor
work + 1–2 weeks store review; keep PWA web launch first.

---

## 7. Security/privacy hygiene items to pair with this plan

1. **Groups bearer token in `localStorage`:** `saber.groups.v1` stores `pid`
   (room credential). Keep it, but document in cookie policy; ensure CSP stays
   strict (no inline scripts/third-party scripts); expire/remove stale recent
   rooms client-side after 12 h/30 days; never log it; consider
   `sessionStorage` for active room token or short-lived rejoin token; add a
   "Leave/forget room" action. This is a credential, not a tracker.
2. **Google avatar hotlink:** either keep and disclose Google image fetch or
   proxy/cache initials-only avatars to avoid extra third-party request.
3. **Suggestion free text & group names:** enforce length caps already present;
   strip control chars; add server-side profanity/URL filter or report
   mechanism before scale; never render unsafely (app escapes HTML today).
4. **No data in URLs beyond needed:** challenge name `chn` is in shared URL
   (user-chosen, optional) — document that share links contain the name/score
   and may be indexed if posted publicly; group codes in URLs; no tokens/emails
   in URLs.
5. **Account export completeness:** include `fun`, `repair`, `settings`, all
   requested tables; note export excludes `groups`/`group_matches` because
   rooms are unauthenticated; document that in privacy policy.
6. **DPIA screening:** run a short DPIA screening for groups UGC + crowd stats
   + future analytics/ads; if large-scale/innovative/high-risk processing is
   found, complete a DPIA and consult counsel. Keep Art. 30 processing record
   even if the <250-employee exemption arguably applies (recommended).
7. **Vendor paperwork:** DPA + subprocessor list with Railway and Google (and
   future PSP/analytics/email); record data region; confirm backup/test
   guarantees; configure Railway Postgres backups/restore drill (currently
   missing per `docs/REPORT.md`).
8. **Dark patterns:** keep "sign in" clearly optional; no pre-ticked marketing
   consent; account deletion not buried; reject cookies as easy as accept;
   clear demo labels for simulated shop/ads must remain until real features
   ship.

---

## 8. Execution checklist (what to write/code, in order)

- [ ] Decide operator identity: legal name, NIF, address, contact email,
      hosting/DB region, DPO/privacy contact, retention periods for
      `group_matches` and suggestions.
- [ ] Confirm Railway DPA/region/subprocessors and Google OAuth/Google DPA;
      create processing record + subprocessor table.
- [ ] Implement cleanup jobs: `group_matches` retention/pseudonymisation,
      suggestions retention, inactive account purge, expired sessions/txns
      (partially exists), backups + restore test.
- [ ] Draft EN + ES pages: Privacy, Cookies, Legal Notice, Terms, Account
      deletion, Support/Contact, About/Editorial, Accessibility statement.
      Publish at stable URLs with `lang`/hreflang; link from footer on all
      screens and in sign-in modal; add to sitemap/robots and CSP-safe static
      routing (server-rendered or static HTML, indexed).
- [ ] Add cookie/storage inventory automated test (scan code vs cookie-policy
      table); add privacy/legal pages to smoke test; no app gameplay changes.
- [ ] Update account deletion behavior for suggestions/group data per §4;
      add web deletion page and in-app links to Privacy/Terms/Cookies/Support.
- [ ] Google Cloud OAuth consent screen fields (homepage/privacy/terms) and
      live credentials; test full login/logout/export/delete flow.
- [ ] If packaging: fill App Privacy, Data safety, age ratings, account
      deletion URL, DSA trader status, privacy manifests, alternate login,
      UGC controls, remove demo shop or implement billing.
- [ ] Before adding analytics/ads/payments: legal + CMP/ATT review, update
      every table and store form, add consent tests.
