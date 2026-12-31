# Saber — launch-readiness investigation (summary and action plan)

Status: **investigation complete**, 2026-12-31. Documentation only: **no app
behaviour, content or infrastructure changed** by this work. This page is the
index and executive summary; detailed findings and plans live in:

| Area | Document |
|---|---|
| 1. Privacy policy, cookie policy, legal/consent pages, Spain/EU + app-store packaging | [`LEGAL_PRIVACY.md`](LEGAL_PRIVACY.md) |
| 2. Daily question rotation, bank sizing, repetition window, freshness, non-breaking additions | [`DAILY_ROTATION.md`](DAILY_ROTATION.md) |
| 3. Real crowd percentiles/answer distributions on PostgreSQL + privacy | [`CROWD_STATS.md`](CROWD_STATS.md) |
| 4. Question generation/seeding, human vetting, sources, difficulty, EN/ES parity, anti-repeat | [`QUESTION_BANK_EXPANSION.md`](QUESTION_BANK_EXPANSION.md) |
| 5. Other gaps: payments, name/domain, app packaging, analytics, ops/moderation/security | [`LAUNCH_GAPS.md`](LAUNCH_GAPS.md) |

Existing context used: `README.md`, `docs/REPORT.md`, `docs/BACKEND.md`,
`docs/DEPLOYMENT.md`, `docs/OPERATIONS.md`, `docs/QUESTIONS_PIPELINE.md`,
`docs/ADS_ASSESSMENT.md`, `docs/WEB_VS_NATIVE.md`, `docs/ROADMAP.md`, source
in `public/`, `src/`, `scripts/questions/` and `content/bank/`.

---

## Executive verdict

Saber has a solid technical core — dependency-free bilingual PWA, offline shell,
strict self-only CSP, PostgreSQL backend with Google OAuth/sync/groups/
suggestions, export/delete endpoints, strong test suite, honest simulated labels
in Dive Log/shop. **It is not launch-ready yet** for a public web launch, and
far from app-store-ready, mainly because the launch-critical **legal pages/
operator identity**, **content volume and daily-rotation integrity**, and
**operational hygiene (backups, live OAuth, moderation/retention)** are missing
or bypassed. Real crowd stats, analytics and payments are also absent or
simulated, but they can be sequenced after the P0 gates (or shipped explicitly
as their current honest simulations for a limited soft launch).

### Top findings that change the plan

1. **The daily mix is not repeat-safe and is retroactively mutable.**
   Simulation over 2026 with the shipped 122-item bank: `classic` has 1,282
   repeat pairs within 7 days; `naming` 1,665; any 7-day `classic` window holds
   only 36–49 distinct items out of 56 slots. Same-day daily mixes across the
   four presets overlap on 355/365 days (max 9 duplicate slots). Adding **one**
   mc item changes past daily mixes (verified for 2026-12-31 and 2026-01-15);
   retiring an item breaks challenge links containing it and rewrites archive
   days. Category-scoped dailies are as short as 4–6 prompts (then rescaled to
   /40). See `DAILY_ROTATION.md`.
2. **The bank is far below launch size per type, not just 122 total.**
   With a 14-day cooldown: Classic+Full needs **154** items (+32), all four
   daily presets need **224** (+102); a 28-day target needs **448** (+326).
   `multi` (+42) and `rarity` (+40) are the biggest safe-launch gaps; every
   category has several kinds at zero.
3. **Question pipeline can't scale to the missing kinds and has no audit
   trail.** Generator and promote only support `mc` and `magnitude` — the other
   four kinds can't be drafted or promoted through review; **0 of 122**
   published items record `reviewedBy`/`reviewedAt`; **120/122** cite a single
   English Wikipedia domain; sources aren't shown in-app; there's no
   `factKey`/`asOf`/`reviewAfter`/difficulty balance enforcement and CI rework
   targets default to current counts. See `QUESTION_BANK_EXPANSION.md`.
4. **No legal/consent pages or controller identity exist.** No privacy/cookie/
   terms/legal notice/account-deletion/support page; footer has only stats and
   demo shop. Current data map is small (only `saber_session`/`saber_oauth`
   essential cookies when auth enabled, local storage, Postgres tables, Google
   OAuth optional). No consent banner is needed today, but cookie/storage
   disclosures, retention, deletion of `question_suggestions`/`group_matches`
   handling and operator data are required before launch. See `LEGAL_PRIVACY.md`.
5. **Dive Log is simulated client-side** (1,500 fake players, fixed assumptions,
   seeded per date); no crowd API/tables exist. Existing `daily_results` are
   synced signed-in records with PII/free text and unsuitable. A privacy-safe
   aggregate-on-write design (new anonymous counter tables, no user/device/IP/
   free text, k-thresholds, `/api/crowd/daily`) is specified in `CROWD_STATS.md`.
6. **Operational blockers:** Postgres has no backup schedules/restore drill
   (`REPORT.md`); Google OAuth is not configured live; `group_matches` retains
   names/answers indefinitely; suggestion moderation is out-of-band and in-memory
   per-instance rate limiting; GitHub Actions were externally queued; canonical
   SEO placeholders use a different `saber.up.railway.app` host than live; no
   custom domain/contact email/trademark clearance; no analytics/error
   monitoring; PWA needs store packaging checklist only if going to stores.
7. **Monetisation is a demo:** shop offers (€4.99/€5.99/mo/€12.99) open a
   "Demo only" modal; rewarded ads are simulated; `?ads=` is layout-only. Good
   for PoC, but store review/legal pages cannot present these as real purchases.
   Recommendation: launch free web first; implement payments only after
   retention evidence, with MoR/PSP (web) or StoreKit/Play Billing (packaged).

---

## Priority matrix (P0 = launch blocker; P1 = launch quality; P2 = post-launch)

| Priority | Workstream | Why now | Concrete exit criterion | Doc |
|---|---|---|---|---|
| **P0** | Legal/privacy/cookies/terms/legal notice/support pages + operator identity + footer links EN/ES | Legal duty (GDPR/LSSI/AEPD), store prerequisite, Google OAuth consent screen | Pages live at stable URLs, linked everywhere, accurate cookie/storage inventory, counsel-reviewed; privacy request/deletion instructions | `LEGAL_PRIVACY.md` |
| **P0** | Retention/deletion cleanup (`group_matches`, suggestions, backups) + Google OAuth live test | GDPR/consumer rights; Play account deletion | Cleanup jobs + `/delete-account` web page; live login/sync/export/delete E2E; backup schedule + restore drill passed | `LEGAL_PRIVACY.md` §4, `LAUNCH_GAPS.md` §5 |
| **P0** | Content launch gate + human review metadata + source links | Daily feels repetitive after days; unreviewed facts undermine trust | `QUESTION_BANK_EXPANSION.md` Gate A or B met, 100% reviewed metadata, ≥8 source domains, source visible in app, CI targets enforced | `QUESTION_BANK_EXPANSION.md` |
| **P0** | Immutable daily schedule + cooldown | Adding/retiring content currently rewrites archive/challenges and repeats are systemic | Frozen schedule manifest (60–90 d horizon) + 14-day cooldown per preset, same-day cross-preset exclusion, legacy challenge links retained, CI schedule validation | `DAILY_ROTATION.md` |
| **P0** | Pipeline support for all 6 kinds | Can't author/promote 42 multi + 40 rarity + numeric/sizing gaps | Generator/promote/REVIEW support all kinds deterministically with tests; existing 122 re-reviewed with metadata | `QUESTION_BANK_EXPANSION.md` §3 |
| **P0** | Demo shop/ads honesty on production | Store review/consumer law; avoid misleading paid UI | Free launch: demo clearly labelled/hidden, no purchase claims; or full payments stack implemented/tested | `LAUNCH_GAPS.md` §1 |
| **P1** | Real crowd stats (`/api/crowd/daily`) | Roadmap/retention differentiator; replaces simulated Dive Log | Migration + API + thresholds + anonymous tests + client live/simulated states; privacy pages updated; ship with immutable schedule | `CROWD_STATS.md` |
| **P1** | Name/domain/email/brand clearance | Store/legal identity, OAuth redirects, canonical SEO, email aliases | Cleared name memo; custom domain live with HTTPS; `SITE_URL`/OAuth/SEO/OG/sitemap aligned; SPF/DKIM/DMARC | `LAUNCH_GAPS.md` §2 |
| **P1** | Privacy-first analytics baseline + error visibility | Can't judge launch/retention or content/monetisation without data | First-party aggregate event counters + cookieless EU analytics/uptime/error reporting chosen & disclosed; KPI dashboard live; store/privacy forms updated | `LAUNCH_GAPS.md` §4 |
| **P1** | Moderation/support/rate-limit/UGC hygiene | Suggestions/groups are UGC; in-memory limiter; no support contact | Moderation queue + retention; name filter/report contact; shared limiter or documented single replica; support/abuse/security emails | `LAUNCH_GAPS.md` §5 |
| **P1** | Accessibility audit + statement | EAA scope check; quality/retention | axe/Lighthouse/keyboard/screen-reader fixes; `/accessibility` page; EAA scope note | `LAUNCH_GAPS.md` §5 |
| **P2** | Real payments (MoR/PSP or IAP) | Only after retention evidence; store IAP requires packaging | Entitlement schema, provider/key flows, consumer terms/VAT/refunds, restore/refund tests | `LAUNCH_GAPS.md` §1 |
| **P2** | App-store packaging (Capacitor) | Discoverability/ads/IAP benefit; not needed for web launch | Capacitor shell + deep links + native auth/alternate login + privacy manifest/data safety/trader/age rating/UGC + review passes | `LAUNCH_GAPS.md` §3, `LEGAL_PRIVACY.md` §6 |
| **P2** | Ads (rewarded/banner) | Low revenue at low DAU; needs CMP/ATT/store/SDK overhead | Only after consent stack, kill criteria, privacy updates | `ADS_ASSESSMENT.md`, `LAUNCH_GAPS.md` §1 |

---

## Recommended sequence (web-first launch)

**Phase 0 — decisions (2–3 days):** choose legal operator identity/contact,
retention numbers (`group_matches`, suggestions, inactive accounts), name/domain
and brand clearance, launch-gate choice (Gate A minimum vs Gate B safe launch),
whether Dive Log stays simulated at launch or waits for live crowd stats, and
whether launch is free-web only (recommended).

**Phase 1 — legal + ops foundation (1–2 weeks, parallel with content):**
implement retention/deletion cleanup + web deletion page; configure backups +
restore drill; execute `LEGAL_PRIVACY.md` pages EN/ES and footer links; move to
custom domain + email + `SITE_URL` updates; enable/test Google OAuth or remove
its live promise cleanly; add support/moderation contacts; write processing
record/subprocessor list.

**Phase 2 — content + rotation (3–7 weeks depending on gate):**
extend question generator/promoter for all kinds; backfill review metadata and
re-review the 122 existing items; author/fact-check/translate to **Gate B
(+102)** if possible, minimum Gate A (+32) with `general`/`naming` demoted to
practice; build and freeze `schedule-v1` with 14/28-day cooldown and legacy
challenge map; wire CI schedule/content gates; publish source links and About/
editorial disclosure.

**Phase 3 — measurement + crowd stats (1–2 weeks):**
add first-party aggregate analytics events + cookieless EU page analytics/
uptime/error monitor (update privacy/cookie pages); implement `CROWD_STATS`
migration/service/API/tests and client live states with `K_min=20` thresholds
(depends on immutable schedule); ship privacy copy and tests.

**Phase 4 — QA + soft launch (1 week):** full test suite + real Postgres CI +
Playwright E2E (solo daily, challenge/archive, mock/live login, groups, offline/
PWA, legal routes); accessibility audit; load/rate-limit check; smoke on custom
domain; private soft launch; review KPIs; then public web launch.

**Phase 5 — after retention proof (optional):** monetisation (Fair Play one-time
+ Club), Capacitor + App Store/Play packaging with billing/consent/ATT, ads per
`ADS_ASSESSMENT.md` kill criteria.

Suggested rough effort (one developer + part-time bilingual editor/fact-checker,
plus legal review): **6–9 weeks to a safe web launch** if Gate B content is
authored at ~15/week; ~4–5 weeks if Gate A only + wider content sprint later.
Store packaging adds ~2–4 weeks + review. These are planning estimates, not
commitments.

---

## Launch-readiness scorecard (current → target)

| Area | Current state | Ready? | Target |
|---|---|---|---|
| Core gameplay/PWA/offline | Working, tested, bilingual, strong CSP | Yes (web) | Keep |
| Accounts/sync/groups/suggestions | Code complete, mock-tested; OAuth not live; limiter per instance; retention gaps | Partial | Live OAuth E2E, cleanup jobs, shared limiter or single-replica note |
| Legal/privacy/cookies/terms/support | None published; no operator identity/contact | **No** | Pages live EN/ES + cookie/storage inventory + deletion page + counsel review |
| Daily rotation/repetition/immutability | **Implemented 2026-12-31:** frozen manifest (`public/schedule.json/js`), 14-day per-preset cooldown on item/factKey/variant, same-day cross-preset exclusion, append-only past, legacy map, release calendar 82/28-day buffer, schedule CI validation | **Yes** (schedule integrity) | Keep regenerating horizon weekly; crowd calibration later |
| Question bank/pipeline | **254 items** (Gate B met: 62/57/22/35/22/56), all kinds generator/promote, review metadata on all items, source policy + audit + parity lint + in-app source links shipped; legacy backlog still has partial sourceTitle/factKey coverage and Wikipedia share >50% in mc/magnitude (reported by `questions:sources`) | **Partial** | Backfill sourceTitle/factKey, diversify mc/magnitude sources, launch gate via `questions:sources --strict` |
| Crowd stats | Simulated client-side (honestly labelled) | Partial (simulated) | Anonymous aggregate API, k-thresholds, live/simulated states |
| Analytics/error monitoring | None | **No** | Aggregate event baseline + cookieless analytics/uptime/error monitoring, disclosed |
| Payments/ads | Demo only, clearly labelled | N/A for free launch | Keep free launch / hide demo shop or implement full stack |
| Domain/brand/identity | Railway URL + placeholder mismatch; no email/trademark check | **No** | Cleared name, custom domain, email/DNS auth, SEO/OAuth aligned |
| Ops/backups/CI | No backups/restore drill; CI pg-mem only; Actions queued; no E2E | **No** | Backups + restore drill, Postgres CI, E2E, monitoring |
| Accessibility/EAA | Basics only, no audit/statement | Partial | Audit + fixes + statement + EAA scope check |
| App stores | Not packaged; no labels/trader/mods | **No** | Only after web launch + §6/§3 checklists if pursued |

---

## Key numbers quick reference

- Published bank: **122** = mc 50 · multi 14 · numeric 10 · magnitude 24 ·
  sizing 8 · rarity 16 (bilingual EN/ES; 0 retired).
- Review/source audit: **0/122** with `reviewedBy`; **120/122** source domain
  `en.wikipedia.org` (plus `ine.es` 1, `un.org` 1); 0 source links shown in app.
- Daily demand: Classic 4 mc + 2 mag + 2 rarity; Full 2 mc + 1 each multi/
  numeric/mag/sizing + 2 rarity; General 4 mc + 4 multi; Naming 2 mc + 2 mag +
  4 rarity.
- Minimum bank for **14-day cooldown**: 154 (Classic+Full, +32 items) or **224**
  (all four presets, +102); **28-day**: 308 / **448** (+326).
- Repeat stats (2026 simulation, current code): classic 1,282 repeat pairs <7 d;
  naming 1,665; general 1,863; full 1,186; classic 7-day distinct 36–49/56;
  cross-preset same-day overlap 355/365 days; classic repeated category 339/365
  days; category dailies as short as 4 (Time), 5 (Landmark), 6 (World/
  Everyday), 7 (Music).
- Cookies: 2 essential (`saber_session` 30 d, `saber_oauth` 10 min) only when
  Google auth enabled; no analytics/ad cookies; localStorage keys documented in
  `LEGAL_PRIVACY.md` §1.1.
- Postgres tables today: 11 application tables (+ `schema_migrations`);
  `group_matches` retains names/answers indefinitely; `question_suggestions`
  text survives account deletion (`user_id` nulled).
- Shop prices in demo copy: €4.99 remove ads / €5.99 month Club / €12.99 Fair
  Play; all simulated (`Demo only` modal).
- Existing docs with pending items to carry forward: live Google OAuth
  credentials, Postgres backups/restore drill, GitHub Actions queue, suggestion
  moderation UI/out-of-band, in-memory rate limiter, Dive Log simulation labelled,
  facts verified before production (`REPORT.md`, `README.md`, `OPERATIONS.md`).
