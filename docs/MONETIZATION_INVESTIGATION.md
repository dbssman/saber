# Saber — monetization investigation (2026, Spain/EU)

**Status:** investigation only, 2026-12-31. **No app behaviour, copy, pricing, ad code, payment code or infrastructure was changed by this report.** Figures are estimates from public 2025–2026 data and explicit assumptions; they are not guarantees and should be replaced with Saber's own dashboard data once traffic exists. Sources are listed at the end and cited inline as `[n]`.

**Scope:** what one small banner at the bottom of the result screen could earn per 1,000 users in 2026 Spain mobile web (AdSense / Ad Manager), with low/medium/high DAU scenarios and realistic fill/impression rates; how that compares with (a) paying to remove ads, (b) paying to unlock the archive, (c) a one-time Fair Play bundle and (d) a Club subscription, including estimated conversion, revenue, UX and brand risk against Saber's anti-ad positioning; and what Google AdMob in a packaged app changes. Relevant internal context: `README.md`, `docs/ADS_ASSESSMENT.md`, `docs/WEB_VS_NATIVE.md`, `docs/LAUNCH_GAPS.md`, `docs/LEGAL_PRIVACY.md`, `docs/ROADMAP.md`, `public/i18n.js`, `public/app.js` `[1][2][3][4][5][6]`.

---

## 1. Executive verdict

**Do not make the result-screen banner the first monetization path.** It is technically simple and low-friction if placed below the fold, but in Spain mobile web in 2026 it earns fractions of a cent per result screen, is exposed to AdSense/Ad Manager policy and EEA consent friction, and directly contradicts Saber's strongest brand promise: the app currently says **"no ads" / "sin anuncios"** and the roadmap explicitly bets on respectful, no-ad-spam monetization `[2][3][4]`.

**Recommended first path: a one-time Fair Play bundle (€12.99) on the web, anchored on the full archive + hint pack (+ an explicit "no ads, ever" supporter promise), with a €3.99 full-archive unlock as the entry SKU.** Keep the daily mix, 7-day archive and core practice modes free; keep the app ad-free; ship real payments/entitlements and consumer terms before charging anything. If engineering capacity only allows one small SKU first, ship the archive unlock as the MVP, then add Fair Play within 1–2 sprints.

**Why:** at a 10,000-DAU base case (30,000 MAU at 3× DAU/MAU), the report's base estimates are:

| Path | Base monthly gross at 10k DAU | Range (conservative–upside) | Illustrative net (paid: after ~25% web VAT/PSP; ads: eCPM already publisher-net) | Notes |
|---|---:|---:|---:|---|
| Result-screen banner (web) | **≈ €220** | €40–€628 | ≈ €220 (AdSense eCPM is already publisher-net) | Needs ads, CMP, policy approval; brand cost |
| Remove ads, €4.99 one-time | ≈ €225 | €75–€524 | ≈ €168 | Requires ads to exist; weak motivation |
| Archive unlock, €3.99 one-time | ≈ €359 | €120–€778 | ≈ €269 | Lowest risk; additive to free daily |
| **Fair Play bundle, €12.99 one-time** | **≈ €857** | €312–€1,949 | **≈ €643** | Best fit with one-time buyer preference |
| Club, €5.99/month | ≈ €863 MRR | €144–€3,235 | ≈ €647 | Subscription fatigue, content/ops burden |
| Packaged AdMob banner only | ≈ €121 | €54–€242 | ≈ €121 | Not worth packaging by itself |
| Packaged AdMob banner + rewarded video | ≈ €463 | €115–€1,154 | ≈ €463 | Rewarded is the real packaging upside |

**Key unit economics:** for one banner at the bottom of the result screen, a 1,000-DAU audience earning the base case generates **about €0.66 per 1,000 result-screen views**, **€0.72/day**, **€22/month** (range **€4–€63/month**). At 10,000 DAU that is **≈ €220/month** (range **€40–€628/month**); at 50,000 DAU **≈ €1,100/month** (range **€200–€3,141/month**). A normal daily user generates only **≈ €0.26/year** of banner revenue in the base case, so a €4.99 "remove ads" purchase equals roughly **19 years** of that user's banner value — paying to remove one unobtrusive banner is a weak standalone offer.

**Google AdMob in a packaged app** does **not** magically make a bottom banner valuable. Published 2026 Tier-2 planning benchmarks put AdMob banner eCPM around **€0.21–€0.33** (AppAdRevenue's Android $0.28 ≈ €0.26; RevenueLab's adaptive Tier-2 $0.22–$0.35) before iOS/adaptive uplift, i.e. often *lower* than a decent web display eCPM; the packaging gain is higher fill/impression rate, no web ad-blockers, reliable opt-in **rewarded video** (Tier 2 ≈ $8 / €7.6 eCPM) and store billing. On our base assumptions, packaged AdMob **banner only** earns ≈ €12/month per 1,000 DAU (less than web banner base), while adding one opt-in rewarded view for 15% of DAU adds ≈ €34/month per 1,000 DAU (combined ≈ €46/month per 1,000 DAU). Packaging only pays back its fixed cost (2–4 weeks build/review, store fees, privacy/store paperwork) at meaningful scale: roughly **18,000 DAU for a year** to recover a €10,000 fixed cost at the base combined rate (≈ 9k DAU in a €5k scenario; ≈ 72k DAU in the conservative case).

**Defer:** the standalone banner, standalone remove-ads, and Club. Revisit Club only after one-time paid conversion and content cadence are proven; revisit packaged AdMob only if rewarded opt-in ads and store IAP can earn back packaging costs and store/privacy obligations.

---

## 2. Current state (verified in the repo)

Saber is a small, dependency-free bilingual PWA (≈ 180 KB solo app + self-hosted fonts) with a daily 8-prompt mix, practice, Blitz, 7-day archive, live groups and optional Google sync. The default experience is **ad-free**; `?ads=1|banner|native` is a layout-only mock with no network requests, and the shop is a clearly labelled demo `[1][2][4]`.

| Offer / surface | Current copy & price | Actual state (Dec 2026) |
|---|---|---|
| Result-screen banner mock | `?ads=banner` placeholder, reserved 320×100 / 468×60, labelled "Ad slot · demo" | Layout only; no AdSense/Ad Manager/AdMob SDK, no requests; off by default `[1][4]` |
| Hero messaging | `heroSub`: "…no ads" / "…sin anuncios" | Ad-free is an explicit user-facing promise `[2]` |
| Remove ads | `€4.99` one-time, "Pay once and remove ads for good. No subscription." | Demo modal only; no payment `[1][2]` |
| Club | `€5.99/mo`, "Extra hints, streak freezes and extra packs." | Demo modal only; features not implemented `[1][2]` |
| Fair Play bundle | `€12.99` one-time, "Ad-free for good, plus 10 hints and the full archive." | Demo modal only; archive is currently only last 7 days, hints simulated `[1][2]` |
| Archive | Free last 7 days | Works; paid full archive not implemented `[1][2]` |
| Rewarded hint / streak repair | Simulated countdown modal; `adsToday` local only | Simulated; no ad network `[1][2]` |

There are also known launch-gating gaps before real money can be taken: no payment provider, entitlement table, receipt validation, invoicing/tax handling or consumer terms; no live privacy/cookie/terms/legal pages or operator identity; Google OAuth is not configured live; retention/deletion cleanup and moderation are pending `[5][6]`. Any monetization work below must be sequenced after those foundations (or be an explicitly labelled pre-launch test that does not claim real purchases).

---

## 3. Spain/EU 2026 context and ad benchmarks

### 3.1 Market context

- **Spain is a mature, mobile-first market:** 46.1 million internet users (96.4% of the population) and 56.1 million cellular mobile connections (117% of population) in late 2025 `[8]`.
- **Spain's digital ad market is growing, but display is soft:** IAB Spain/PwC forecast total 2026 digital investment at **€6,597–€6,801 million** (+6.2% to +9.5% YoY). Search is 32% and social 29.7%; automated models (programmatic + search + social) are 71.8%. **Display is forecast at −1.2% to +2.5%**, with native advertising down **−12.7% to −7.4%** `[7]`. That is not a market where a tiny new publisher's bottom banner gets premium demand.
- **Seasonality is material:** Q1 is typically 20–30% below the yearly average for AdSense, Q4 20–50% above `[13]`. Model annual averages, not December.
- **FX used in this report:** ECB reference rate on 2026-12-31 was **1 EUR = 1.0585 USD**; $1 ≈ €0.945 `[9]`. USD benchmarks are rounded to EUR where shown.

### 3.2 Google AdSense / Ad Manager economics and policy

- **Revenue share:** AdSense for Content pays publishers **80% of revenue after the advertiser-side platform fee**; when the demand is Google Ads display, publishers keep about **68% of what advertisers spend**. Percentages do not vary by country `[10]`. AdSense reports publisher revenue through eCPM/RPM; **RPM is earnings per 1,000 pageviews/impressions** and eCPM is earnings per 1,000 ad impressions `[11]`. The eCPM figures used below are **publisher-net** (after Google's share) to avoid double-counting.
- **A counting change is coming:** on **17 February 2027**, Google AdSense/Ad Manager move web banner impressions (including ads inside app webviews) from count-on-download to **begin-to-render** (`support.google.com/admanager/answer/16896667`, summarised in `[14]`). Reported impressions will likely fall and eCPM appear to rise; total earnings effect is unconfirmed. 2026 reports will not be directly comparable with 2027 reports.
- **Policy risk on a thin-content result screen:** Google's AdSense Program policies (last updated 2026-08-04) say ads may not be placed on **non-content-based pages** and may not be integrated into a software application (the app-integration restriction explicitly does not apply to AdMob). WebView/app frames require the WebView API for Ads plus the Google Mobile Ads SDK, or supported frames `[22]`.
- **H5 games have their own program, but not for anchored banners:** AdSense H5 Games Ads exists for HTML5 games and supports **interstitial and rewarded** formats only (display and TrueView/Bumper creatives inside full-screen placements); approval is by application and **not guaranteed**; an approved AdSense account is required `[23][24]`. Its Ad Placement API is built around break/pause/reward placements, not a persistent bottom strip `[24]`. This means a small always-present result-screen banner on the web is **not clearly covered by the game-specific product** and may be treated as a thin/non-content page by AdSense/Ad Manager review. That policy uncertainty is itself a reason not to build a business case on it.
- **EEA/UK consent is mandatory for personalized ads:** since **16 January 2024** in the EEA/UK (and **31 July 2024** in Switzerland), publishers using AdSense, Ad Manager or AdMob must use a **Google-certified CMP integrated with IAB TCF** to serve personalized ads; otherwise personalized ads are not eligible `[27]`. The existing legal plan already flags the required AEPD/LSSI-compliant consent UX, cookie policy updates and no-ad-SDK-before-consent rule `[6]`.
- **Ad blocking is material:** GWI (Q2 2025) puts global ad-blocker use at **29.5%** of internet users (1.77 billion), with desktop use higher than mobile; top reasons are too many ads (63.5%), obstructive ads (53.5%) and privacy (42.4%) `[41]`. For a tech-leaning PWA audience, assume a meaningful share of requests never become impressions.

### 3.3 What eCPM should we assume for Spain mobile web?

Google does not publish country-level eCPMs; all figures below are third-party estimates or ranges. We triangulate:

- **Spain AdSense display CPM ranges (advertiser-side, 2026):** general/lifestyle **$1–4**, technology **$2–6**, travel **$2–5**, finance/insurance **$4–12**, health **$3–9**; the article notes AdSense pays publishers about 68% of that `[12]`. Converting at $1 ≈ €0.945 and applying 68% gives a publisher-net display eCPM of roughly **€0.64–€2.57** for general/lifestyle, lower at the bottom of that range for a thin-content game screen.
- **Western Europe vs US:** US gaming/entertainment display eCPM is estimated at **$2–5** (page RPM $5–12); France, Spain and Italy are estimated at **50–70% of US/Canada**; mobile eCPM is **1.5–2× lower than desktop** for the same content/country `[13]`. That points to roughly **€0.7–€2.4** for Spanish mobile display before bottom-placement/viewability discounts.
- **RPM vs eCPM caveat:** Spanish-language publisher guides reviewed during this research quote wide RPM ranges (roughly €0.50–€10 per 1,000 visits depending on traffic and niche), but those are page-level, secondary figures and include every ad unit on the page. With only **one** bottom banner and fill below 100%, eCPM is not comparable to a multi-unit page RPM; the triangulated eCPM range above is the relevant input here.
- **Baseline used here:** **€0.40 (conservative) / €1.20 (base) / €2.50 (upside)** publisher-net eCPM, annual average, for one small bottom mobile-web banner. This sits inside the triangulated Spain range, is consistent with Saber's own earlier planning anchor of roughly **€1–3 eCPM in Spain** `[4]`, and the low case reflects Q1, non-personalized/no-consent demand, weak fill and a low-viewability bottom slot.

### 3.4 Fill, render/viewability and request survival

Fill rate and impression rate are not the same thing. We model **effective impression rate per result screen** as:

`effective impression rate = fill rate × rendered/viewable rate × request survival (no ad-block/consent/load loss)`

Inputs and sources:

- **Fill:** RevenueRx reports average publisher fill of **75–85% desktop and 65–75% mobile**, with the best publishers at **90%+** using header bidding/dynamic floors; average viewability ≈ **50–55%**, top publishers 65–75% `[20]`. Playwire gives AdMob fill expectations of **85–95%** for heavy Tier-1 traffic, **70–85%** for mixed global traffic and **50–70%** for emerging-market-heavy traffic; it also advises planning for 70–80% of calculator estimates `[21]`. AppAdRevenue describes AdMob as filling nearly every request in an established app `[17]`.
- **New/low-DAU apps:** Google notes new apps or ad units can see lower demand/match rates for up to a week while traffic quality is evaluated; blocking controls, high floors, restricted ad types and child-directed treatment also reduce match `[26]`. Low-DAU web inventory is also less attractive to demand than an established app.
- **Consent/ad-block/load loss:** apply a request-survival factor. In the conservative case 32% of otherwise eligible requests are lost (ad blockers, consent/decline, slow load/early exit); in the base case 13%; in the upside case 7%. This is a modeling assumption, not a measured Saber statistic; global ad-blocker use is ≈ 29.5% across all devices, with mobile lower than desktop `[41]`.
- **Result screens per DAU/day:** **1.1** in all scenarios (one completed daily run, plus some practice/Blitz/archive/group play). Sensitivity is linear: 1.0 gives −9%, 1.3 gives +18%.

### 3.5 AdMob / packaged-app benchmarks (Spain = Tier 2)

- **Banner:** AppAdRevenue's 2026 planning tables put Google AdMob Android **Tier 2 banner eCPM at $0.28** (≈ €0.26), with iOS about 30% higher; this is for an established, well-run casual app and a new app starts below it `[15][16][17]`. RevenueLab's illustrative (not verified-average) 2026 table gives Tier-2 adaptive anchored banner **$0.22–0.35** and fixed 320×50 **$0.18–0.25** `[18]`. We use **€0.25 / €0.45 / €0.80** publisher-net for a packaged AdMob banner, allowing for iOS +30%, adaptive format and some mediation upside; pure AdMob-network Android may sit at the low end. Fill/impression rate is higher (below).
- **Rewarded video:** the same 2026 tables put AdMob **Tier 2 rewarded at $8.00** (≈ €7.56) Android, with iOS around +30%; Tier-2 interstitial ≈ **$3.50** (≈ €3.31) `[15][16]`. RevenueLab's illustrative ranges are Tier-2 rewarded $8–10 and interstitial $5–7 `[18]`; Education apps are scaled at ~0.85× in AppAdRevenue's category multipliers `[16]`. We use **€4 / €7.50 / €10** rewarded eCPM (conservative/base/upside), net to publisher.
- **Rewarded engagement:** not every DAU opts in. Unity data (via Moonetix) shows word games had the highest share of DAU watching rewarded ads at **38.4%** (2023 data), with "resource ran out" placements reaching 38.1% `[39]`. Saber's hints/streak repair are optional and the product is anti-ad, so we model much lower: **0.05 / 0.15 / 0.30 rewarded views per DAU/day** (i.e. 5% / 15% / 30% of DAU watch one video per day). This is an assumption to test.
- **iOS ATT:** global iOS ATT opt-in reached **38% in Q1 2026**, with **gaming at 39%** (Adjust, via Mobile Marketing Reads, Feb 2026) `[40]`. ATT affects personalized advertising on iOS; UMP/CMP still applies in the EEA/UK `[27]`. Android (likely the bulk of Spanish users) does not have ATT but still needs the EEA CMP/UMP flow.
- **AdMob is one demand source, not the whole market:** AdMob works with its own network and third-party networks `[28]`. Tenjin/CAS's Q3 2026 dataset shows network revenue share is platform-dependent (AppLovin 53% iOS / 29% Android; AdMob 4% iOS / 22% Android) `[19]`; mediation can add demand, but treat vendor mediation-uplift claims as something to test on Saber's own inventory rather than a guaranteed multiplier.

---

## 4. Result-screen banner: scenarios and math

### 4.1 Formula

For one banner requested once per completed result screen:

- **Impressions per day** = `DAU × result screens per DAU per day × effective impression rate`
- **Revenue per day** = `impressions per day ÷ 1,000 × eCPM`
- **Revenue per month** = `daily revenue × 30.4` (365/12)

Equivalently, per 1,000 DAU:

`monthly revenue per 1,000 DAU = 1,000 × 1.1 × effective impression rate × (eCPM / 1,000) × 30.4`

### 4.2 Assumptions

| Input | Conservative | Base | Upside | Rationale |
|---|---:|---:|---:|---|
| Publisher-net eCPM (Spain mobile web, one bottom banner) | **€0.40** | **€1.20** | **€2.50** | Triangulated from `[4][12][13]`; annual average, publisher-net after AdSense share `[10]` |
| Fill rate | 55% | 70% | 85% | Mobile publisher fill average 65–75%; new/low-DAU web at low end `[20][21][26]` |
| Rendered/viewable factor | 80% | 90% | 95% | Bottom-of-result placement; average viewability 50–55%, top 65–75%; treat as render factor not CPM discount `[20]` |
| Request survival (no ad-block/consent/load loss) | 68% | 87% | 93% | Ad blockers ≈ 29.5% globally (mobile lower); EEA consent friction and early exits `[41][27]` |
| **Effective impression rate per result screen** | **30%** | **55%** | **75%** | Product of the three factors |
| Result screens per DAU/day | 1.1 | 1.1 | 1.1 | Daily mix once, plus some practice; linear sensitivity 1.0–1.3 |
| Days per month | 30.4 | 30.4 | 30.4 | 365/12 |

Assumptions: one ad request per result screen; no ads on home/play/question screens; no ad-free purchasers yet (ad-free share would reduce impressions slightly); no invalid traffic; eCPM includes Google's revenue share; taxes on business income excluded.

### 4.3 Per-thousand-user and DAU scenario results

| Metric | Conservative | Base | Upside |
|---|---:|---:|---:|
| Per 1,000 result-screen views | **€0.12** | **€0.66** | **€1.88** |
| Per 1,000 DAU / day | €0.13 | **€0.72** | €2.07 |
| **Per 1,000 DAU / month** | **€4.01** | **€22.01** | **€62.82** |
| Per 1,000 DAU / year | €48 | €264 | €754 |
| Per 1,000 MAU / month (assuming MAU = 3 × DAU) | €1.34 | €7.34 | €20.94 |
| **1,000 DAU: monthly / annual** | €4 / €48 | **€22 / €264** | €63 / €754 |
| **10,000 DAU: monthly / annual** | €40 / €481 | **€220 / €2,641** | €628 / €7,538 |
| **50,000 DAU: monthly / annual** | €200 / €2,402 | **€1,100 / €13,203** | €3,141 / €37,690 |

**Reading the numbers:** at 1,000 DAU the banner pays roughly **€4–€63 per month** (base €22); at 10,000 DAU **€40–€628** (base €220); at 50,000 DAU **€200–€3,141** (base €1,100). Even the upside case is not life-changing until DAU is large. At 1,000 DAU the conservative case takes **≈ 17 months** to reach AdSense's **€70 EUR payment threshold**; even the base case takes ~3.2 months `[42]`. AdMob's payout minimum is around **$100** `[17]`. The admin/tax/CMP/legal work is largely fixed, so very low DAU makes ads net-negative on effort.

**Seasonality:** a Q4-heavy month can look 20–50% better than the annual base, and Q1 20–30% worse `[13]`; do not extrapolate December to the year. **2027 counting change:** compare earnings and page-level metrics, not impressions/eCPM, after 17 February 2027 `[14]`.

**Expected value vs Saber's earlier anchor:** `docs/ADS_ASSESSMENT.md` previously estimated €0.001–€0.003 per daily run at €1–3 eCPM `[4]`. Our base model gives **€0.00066 per result screen** (€0.66 per 1,000 screens), lower because it explicitly applies fill/render/consent/blocker losses; the upside gives **€0.00188 per result screen**, consistent with the earlier range.

---

## 5. Alternatives: conversion and revenue estimates

### 5.1 What the 2026 benchmarks say

- **Subscription app conversion (RevenueCat, State of Subscription Apps 2026 — 115,000+ apps, $16B+ revenue):**
  - Median **D35 download-to-paid** is **2.1% for freemium** vs **10.7% for hard paywalls**; **Western Europe median is 2.0%**; North America top quartile >5.6% `[36]`.
  - **55% of 3-day trial cancellations happen on Day 0**; the first session is decisive `[36]`.
  - Gaming is a low-early-RPI category: **D14 RPI $0.08**, **D60 RPI $0.14**; Education is $0.30 D14/$0.40 D60; Western Europe median D14 RPI $0.25, D60 $0.33; Western Europe Y1 realized LTV per payer $26.64 (global $23) `[36][37]`.
  - **One in four apps offer a lifetime plan**; Gaming is the most hybrid category (40.5% subscriptions-only, 27.5% consumables, 9.6% all three) `[36]`.
- **More subscription benchmarks (Adapty, State of In-App Subscriptions 2026 — 16,000 apps, $3B revenue, 105,000 paywalls):** global average install-to-trial **10.9%**, trial-to-paid **25.6%**; Entertainment trial-to-paid **19.1%**; 89.4% of trial starts happen Day 0; weekly plans with trials have highest 12-month LTV; median app earns **$492/month** and 59.3% of subscription apps make **<$1,000 total**; top 10% capture 94.5% of revenue `[38]`. Spain's average weekly subscription price is listed at **$11.62** `[38]`.
- **Mobile game payer conversion (Unity 2024 data, compiled by Moonetix, updated Nov 2026):** lifetime IAP conversion **1.83%** of 2023 installers; median daily payers **0.5% of DAU** in 2023; **77%** of first purchases happen within two weeks; **28.81%** of purchasers buy again; 26.47% of repeat purchases happen within 30 days `[39]`. Unity ad ARPDAU was $0.038 in 2023 (all formats, games) `[39]`.
- **One-time vs subscription:** the 2026 RevenueCat/Adapty data still shows subscriptions as the default monetization for most categories, with **one-time purchases only ~10.3% of subscription-app revenue in 2025** (up from 6.4% in 2023) `[38]`. But Saber's own review evidence is different: word-trivia reviews reject subscriptions ("If it were a one time purchase, I'd have bought premium…"), and Saber's roadmap explicitly notes subscription/pay mentions are heavily negative (word-trivia 168 negative vs 32 positive; Farout 23 vs 12; NYT Games 73 vs 22) `[3]`.

**What this implies for Saber:** app-store subscription benchmarks (≈2% D35 conversion) are an upper bound for a young web/PWA with optional sign-in, a demo shop and no entitlement infrastructure. Saber's free tier is generous and its paid value would be modest (archive/hints/cosmetic Club perks), so conversion is likely below app benchmarks. The estimates below are therefore deliberately **low single-digit tenths of a percent of MAU per month**, with wide ranges, and are the weakest-confidence part of this report.

### 5.2 Assumptions used

- **MAU = 3 × DAU** (DAU/MAU ≈ 33%), appropriate for a daily-habit app; sensitivity 2×–4× shown below. All paid revenue scales linearly with MAU/DAU; banner revenue does not.
- **Conversion base = monthly active users (MAU)**, not DAU. "Monthly buyer rate" is the share of MAU who buy that month in steady state (new purchases; for one-time SKUs, early months may be higher and later months lower as the willing pool is exhausted).
- **Prices include Spanish standard IVA (21%)** as consumer-facing prices must; net take-home illustration below uses 21% VAT plus payment fees.
- **Archive unlock price:** no standalone price exists in current copy; we use **€3.99 one-time** as a hypothesis (test €2.99–€4.99). Fair Play is **€12.99** and Club **€5.99/mo** per existing demo copy `[2]`. Remove ads is **€4.99** `[2]`.
- **Club:** `new subscriber rate (% of MAU/month) × average paid months` gives steady-state active subscriber share of MAU. Conservative 0.04% × 2 months = 0.08% active; base 0.12% × 4 = 0.48%; upside 0.30% × 6 = 1.80%. This is monthly recurring revenue once the base has had time to build, not month-1 cash.

### 5.3 Conversion assumptions (hypotheses to validate)

| Option | Price (gross) | Conversion metric (share of MAU) | Conservative | Base | Upside | Rationale / caveat |
|---|---:|---|---:|---:|---:|---|
| **Remove ads** | €4.99 one-time | monthly buyers | 0.05% | **0.15%** | 0.35% | Requires ads; only removes one bottom banner whose per-user ad value is ≈ €0.26/year base; weak motivation, likely lower if ads are unobtrusive |
| **Archive unlock** | €3.99 one-time | monthly buyers | 0.10% | **0.30%** | 0.65% | Direct content value for engaged players; additive to free 7-day archive; depends on archive depth and immutable daily schedule |
| **Fair Play bundle** | €12.99 one-time | monthly buyers | 0.08% | **0.22%** | 0.50% | Best value anchor (archive + 10 hints + ad-free promise); one-time preference in reviews; price is 3.25× archive entry, so conversion lower than archive |
| **Club** | €5.99/month | new subs % of MAU/month × avg months | 0.04% × 2 mo | **0.12% × 4 mo** | 0.30% × 6 mo | Steady-state active share 0.08% / 0.48% / 1.80%; high churn, subscription fatigue, needs ongoing content and billing/ops |

**Reality check against benchmarks:** at 10,000 DAU (30,000 MAU), base Fair Play is 66 buyers/month = **0.22% of MAU/month**; if roughly 35–50% of MAU are new/churned users each month, that is roughly **0.4–0.6% of new users** buying a €12.99 bundle — well below RevenueCat's freemium median 2.1% of installs by Day 35 `[36]`. Archive base is 90 buyers/month = 0.30% of MAU/month ≈ 0.6–0.9% of new users on €3.99; Club base is 36 new subscribers/month ≈ 0.24–0.34% of new users starting a subscription, with 144 active subs at steady state. These are plausible but unproven; treat them as test hypotheses, not forecasts.

### 5.4 Monthly gross revenue by option and DAU

Base value with conservative–upside range in parentheses, **gross** consumer prices including VAT:

| Option | 1,000 DAU (3,000 MAU) | 10,000 DAU (30,000 MAU) | 50,000 DAU (150,000 MAU) | Base multiple vs web banner base |
|---|---:|---:|---:|---:|
| **Web result-screen banner** | €22 (€4–€63) | **€220 (€40–€628)** | €1,100 (€200–€3,141) | 1.0× |
| **Remove ads** (€4.99) | €22 (€7–€52) | **€225 (€75–€524)** | €1,123 (€374–€2,620) | 1.0× |
| **Archive unlock** (€3.99) | €36 (€12–€78) | **€359 (€120–€778)** | €1,796 (€599–€3,890) | 1.6× |
| **Fair Play bundle** (€12.99) | €86 (€31–€195) | **€857 (€312–€1,949)** | €4,287 (€1,559–€9,743) | 3.9× |
| **Club** (€5.99/mo) | €86 (€14–€323) | **€863 (€144–€3,235)** | €4,313 (€719–€16,173) | 3.9× |
| **Packaged AdMob banner** | €12 (€5–€24) | €121 (€54–€242) | €605 (€271–€1,209) | 0.6× |
| **Packaged AdMob banner + rewarded** | €46 (€12–€115) | €463 (€115–€1,154) | €2,316 (€575–€5,771) | 2.1× |

Concrete base-case volumes at 10,000 DAU: Remove ads 45 buyers/month; Archive 90 buyers/month; Fair Play 66 buyers/month; Club 36 new subscribers/month → ~144 active subscribers at 4-month average life. Web banner base: 10,000 DAU × 1.1 × 30.4 ≈ 334,400 result views/month → ≈ 184,000 served impressions at 55% effective rate → ≈ €221 at €1.20 eCPM. The comparisons are gross; net below.

### 5.5 Fees, VAT and net take-home illustration

Prices in Saber's copy are consumer-facing and must include Spanish VAT. Illustrative net per sale (not tax advice; verify with accountant/counsel):

| Gross price | Web: 21% VAT + Stripe EEA card 1.5% + €0.25 `[34]` | Store IAP: 21% VAT + 15% commission (small developer) | Notes |
|---|---:|---:|---|
| €4.99 one-time | €3.80 (76%) | €3.51 (70%) | Web retains more if you handle VAT; Paddle MoR fee is 5% + $0.50 and handles tax/compliance `[35]` |
| €3.99 one-time | €2.99 (75%) | €2.80 (70%) | |
| €12.99 one-time | €10.29 (79%) | €9.13 (70%); ≈ €7.94 (61%) under Apple EU standard 26% `[31]` | Apple EU small-business IAP is 15%; standard 26% from 1 Oct 2026 `[31][33]` |
| €5.99/month | €4.61 (77%) (Stripe Billing adds 0.7%, ≈ €4.57) | €4.21 (70%) | Store handles tax/refunds/customer billing; web needs VAT/OSS/invoice/withdrawal flow unless using a MoR |

**Illustrative net base at 10,000 DAU (using ~75% of gross for web; banner already publisher-net):** Fair Play ≈ **€643/mo**; Club ≈ **€647/mo**; Archive ≈ **€269/mo**; Remove ads ≈ **€168/mo**; banner ≈ **€220/mo** (before income tax and small payout/FX costs). So after fees/VAT, **Remove ads base actually falls below the banner base**, Archive modestly beats it, and Fair Play/Club beat it by roughly **3×**. To *beat* the banner base net at 10,000 DAU, the required monthly rates are approximately: Fair Play **0.07% of MAU/month**, Archive **0.25%**, Remove ads **0.19%**, or Club **0.16% active share of MAU**. These are useful kill/continue thresholds for a test.

Payment provider facts: Stripe Spain charges **1.5% + €0.25** per standard EEA card (2.8% + €0.25 premium), **0.7%** of subscription volume for Billing, and **3.5%** for Managed Payments (MoR) `[34]`. Paddle charges **5% + $0.50** per checkout as Merchant of Record with tax/compliance included `[35]`. Existing launch planning recommends **Paddle/Lemon Squeezy or Stripe** for web and warns that entitlements must be account-bound or restorable, with refunds/consumer withdrawal/VAT handled `[5][6]`.

### 5.6 Sensitivity

| Sensitivity | Effect on base Fair Play / Club at 10,000 DAU |
|---|---|
| MAU = 2× DAU instead of 3× | Fair Play €572/mo; Club €575/mo MRR (−33%) |
| MAU = 4× DAU instead of 3× | Fair Play €1,143/mo; Club €1,150/mo MRR (+33%) |
| Conversion 50% below base | Fair Play €429/mo; Archive €180/mo; Remove ads €112/mo |
| Conversion 2× base | Fair Play €1,715/mo; Archive €718/mo; Remove ads €449/mo |
| Club average life 2 months vs 6 months (base 0.12% new/mo) | MRR €431 → €1,294 at 10,000 DAU |
| Banner eCPM/fill 50% lower / 2× higher (base) | Banner €110 / €440 per month at 10,000 DAU |

The ranking of paid options is driven much more by price × buyer rate than by DAU (all scale linearly with DAU); Club's ranking is especially sensitive to retention months, which is the least known input. Banner revenue is more predictable per impression but has a much lower ceiling per MAU.

---

## 6. UX, brand, legal and policy risk

### 6.1 Saber's anti-ad positioning is a real asset and a real constraint

- The app tells users **"no ads" / "sin anuncios"** on the home screen `[2]`; the README describes "without lives, duels or ad spam" `[1]`; the roadmap's review mining of 3,000 word-trivia reviews found ads in **48.1%** of reviews with **1,061 negative vs 184 positive** mentions, and Saber explicitly bet on respectful monetization `[3]`.
- Saber is currently self-contained and privacy-light: strict self-only CSP, no third-party requests, no analytics/ad cookies, ~180 KB solo app `[1][4][6]`. A real web ad adds third-party JS/network requests, cookies/local storage, a consent banner/CMP, `ads.txt`, privacy/cookie policy changes, and CSP relaxation `[4][6]`. Typical ad SDK/consent overhead is hundreds of KB and several requests `[4]`; that undermines the fast, private, installable-PWA story.
- The result screen is the **growth loop** (Share, Challenge a friend, Play again). An ad there must never sit between the player and sharing or add layout shift; Saber's own guardrails say result-screen banner only at the very bottom after Share/Play again or between breakdown/fun vote and footer, height reserved, CLS = 0 `[4]`. Even then, a persistent ad changes the emotional tone of the "how rare was my answer" / share moment.
- **AdMob/AdSense policy:** AdMob banner guidance warns that close proximity of banners to interactive buttons is a leading cause of accidental clicks and recommends banners not be placed next to buttons, menu bars or on gameplay screens; violations risk invalid activity and ad serving being disabled `[25]`. Saber's result screen is dense with Share/Challenge/Play again buttons; a bottom banner needs clear separation and generous spacing, and must not crowd the primary CTA. On web, AdSense's non-content-page rule and H5 Games Ads' interstitial/rewarded-only scope add approval uncertainty `[22][23][24]`.

### 6.2 Option-by-option risk

| Option | Revenue at 10k DAU (base) | UX risk | Brand / anti-ad risk | Legal, policy & ops burden | What it depends on | Verdict |
|---|---:|---|---|---|---|---|
| **Small web result banner** | €220/mo | **Medium** — result screen is growth loop; bottom ad may reduce sharing/return; layout shift if not reserved | **High** — directly contradicts "no ads"/"sin anuncios"; ads are the most negatively reviewed mechanic in Saber's own research `[3]` | **High** — CMP/TCF, privacy/cookie pages, ad policy (non-content/thin page, H5 program limits), CSP, ad-blocker loss, payout threshold; 2027 counting change | Ad network approval, CMP, policy compliance | **Not first.** Only a later experiment with kill criteria if retention and legal stack are ready |
| **Remove ads €4.99** | €225/mo gross; ≈ €168 net | Low if optional, but paradox: you must ship ads to sell their removal | **Medium–high** — implies free experience is degraded; conflicts with minimal-ad promise; "remove ads" before ads exist is meaningless/misleading | Payment + entitlement + consumer terms; low price recovery | Ads must exist first | **Do not sell standalone.** If ads ever ship, fold ad-free into Fair Play/Club |
| **Archive unlock €3.99** | €359/mo gross; ≈ €269 net | **Low** — free daily and 7-day archive stay; paid unlocks older archive; engaged players opt in | **Low** — additive content value, no ads, no subscription; still need clear "7 days free forever" promise | Payments + entitlements + terms; archive requires immutable daily schedule/content retention (see `DAILY_ROTATION.md`) | Payment stack; archive depth/rotation | **Good entry SKU / quickest MVP** |
| **Fair Play bundle €12.99** | €857/mo gross; ≈ €643 net | **Low–medium** — one-time, no recurring bill; clearly a supporter bundle; must not lock the daily or streak | **Low** if framed as "keep Saber ad-free forever + archive + hints"; avoid selling "ad-free" as removal of something that does not exist; "for good" is a long-term commitment | Payments + entitlements; consumer withdrawal/immediate access, refunds, VAT/invoices; demo shop must be replaced with real flow or hidden | Payment stack; archive + hint value; legal pages | **Recommended first flagship** |
| **Club €5.99/mo** | €863/mo gross; ≈ €647 net | **Medium** — subscriptions add billing anxiety, cancellation/renewal UX; must be trivially cancellable | **Medium–high** — Saber's own review evidence shows strong subscription rejection (e.g. word-trivia 168 negative vs 32 positive) `[3]`; risks feeling like pay-to-play if hints/streak freezes touch the daily ritual | Recurring billing, refunds/cancellation, VAT, dunning, customer support; ongoing content packs to justify renewal | Payment stack + continuous content cadence | **Defer.** Revisit after one-time success, annual/lifetime option, and content pipeline proven |
| **Packaged AdMob banner** | €121/mo | Medium (native banner, no web blockers; still on result screen) | Medium–high (same anti-ad tension; plus store review/privacy/ATT) | Higher fixed: Apple $99/yr + Play $25, review, Data safety/App Privacy, ATT/UMP, UGC/account-deletion requirements `[5][6][31][33]` | Packaging + store approval | Only as part of a broader packaged strategy |
| **Packaged AdMob rewarded (hints/repair)** | +€342/mo at 10k DAU base | **Low–medium** — opt-in value exchange, matches existing demo flow; never required; cap ~2–3/day | **Lower than forced ads** — user chooses; still needs honest labels/reward delivery | AdMob SDK + UMP/CMP + iOS ATT + store privacy declarations; rewarded policy compliance | Packaging; reliable rewarded fill | Best ad format if packaged, but still secondary to one-time bundle |

### 6.3 Specific regulatory/consent points for Spain/EU

- Any personalized advertising in EEA/UK requires a **Google-certified CMP with IAB TCF**; no ad SDK should load before consent, and declining must leave the game playable and ad-free `[6][27]`.
- Spain's **LSSI art. 22.2** and AEPD cookie guidance cover cookies and local storage; update cookie policy tables, grant consent proof/withdrawal, and keep "Reject all" as prominent as "Accept all" `[6]`.
- **Digital consent age in Spain is 14** (LOPDGDD art. 7); Saber is not directed at children, but ads/analytics and UGC require age-rating/store declarations and no Kids/Families opt-in `[6]`.
- Paid features bring **consumer law**: pre-contract information, price incl. taxes, renewal/cancellation, EU 14-day withdrawal and the immediate-access exception with express consent/acknowledgement, invoices, support contact, refund policy `[6]`.
- If packaged: Apple/Google **trader status**, privacy manifests/Data safety, ATT prompt (iOS), account deletion, and Google-only login caveat (Apple Guideline 4.8 requires an equivalent privacy-limited login such as Sign in with Apple if Google sign-in is offered) `[6]`.

---

## 7. What Google AdMob in a packaged app changes

### 7.1 Web vs packaged at a glance

| Dimension | Web / PWA (current architecture) | Packaged app (Capacitor shell + AdMob) |
|---|---|---|
| Ad product | AdSense/Ad Manager display; H5 Games Ads only interstitial/rewarded (not anchored banner) `[22][23][24]`; AdSense non-content page risk; ad blockers reduce requests | AdMob SDK with native banner, rewarded, interstitial; AdMob fills nearly every request in established apps `[17]`; no browser ad blockers |
| Spain banner eCPM (publisher-net) | Modeled **€0.40–€2.50**, base €1.20 (see §4) | Tier-2 benchmarks **$0.22–$0.28 Android ⇒ ≈ €0.21–€0.26**; modeled **€0.25–€0.80** with iOS/adaptive/mediation upside, base €0.45 `[15][16][18]` |
| Banner effective impression rate | 30–75%; base 55% | 65–90%; base 80% (higher fill, adaptive banner, no web blockers; still consent/ATT) |
| Banner per 1,000 DAU/month | €4–€63; **base €22** | €5–€24; **base €12** |
| Rewarded video | Patchy on mobile web/PWA; H5 Games Ads by application; iOS/autoplay restrictions; not a core web strength `[4][23]` | Reliable AdMob rewarded; Tier-2 eCPM ≈ **$8 / €7.6** `[15][16]`; base 0.15 views/DAU/day = **≈ €34/mo per 1,000 DAU** |
| Interstitial | Possible but poor UX for a 3-minute habit; H5 format exists but violates Saber's no-forced-ads guardrail `[4][23]` | Native interstitial if ever needed; same brand downside; not recommended |
| Consent/privacy | Google-certified CMP + TCF for EEA/UK personalized ads; no ATT; no app-store data-safety forms `[6][27]` | UMP/CMP + ATT on iOS (38% overall / 39% gaming opt-in Q1 2026) `[40]`; Play Data safety + App Privacy labels + privacy manifests `[5][6]` |
| Payments | Stripe/Paddle/web checkout; no store commission; must handle VAT/OSS/consumer law (or use MoR); keeps ~75–79% gross incl. 21% VAT `[34][35]` | Play Billing / StoreKit; Google Play EEA new fee structure from 30 Jun 2026: first $1M annual earnings tier **10% + 5% billing fee (15%)**; standard other transactions 20%+5% on new installs / 25%+5% on existing; Games Level Up 15% on new installs `[29][30]`. Apple EU from 1 Oct 2026: **26%** standard App Store IAP, **15%** Small Business Program; **20%/10%** alternative payment in-app; **15%/10%** link-out; **5%** Core Technology Commission for apps outside App Store `[31][32][33]`. Keeps ~70% gross under 15% + 21% VAT (≈61% under 26%) |
| Distribution & fixed cost | One URL, instant updates, share/challenge links work everywhere, no store fees/review | Store discovery/install trust; Apple $99/yr + Google Play $25 one-time; 1–2 weeks Capacitor + 1–2 weeks review (existing estimate 2–4 weeks); UGC moderation/account deletion/trader/age-rating/privacy work `[5][6]` |
| Ad policy | AdSense non-content risk; WebView API for Ads + Mobile Ads SDK required if web content ads in app `[22]` | AdMob banner guidance: avoid proximity to interactive buttons/gameplay screens `[25]`; use native AdMob SDK, not AdSense in a bare WebView |

### 7.2 Packaged banner + rewarded model

**AdMob banner assumptions:** eCPM **€0.25 / €0.45 / €0.80**; fill 80% / 90% / 95%; rendered 90% / 95% / 98%; request survival 90% / 94% / 97% → effective impression rate **65% / 80% / 90%**; 1.1 result screens/DAU/day.

| Metric | Conservative | Base | Upside |
|---|---:|---:|---:|
| AdMob banner per 1,000 DAU/month | €5.42 | **€12.10** | €24.17 |
| 10,000 DAU / month | €54 | **€121** | €242 |
| 50,000 DAU / month | €271 | **€605** | €1,209 |
| Rewarded views/DAU/day | 0.05 | **0.15** | 0.30 |
| Rewarded eCPM | €4.00 | **€7.50** | €10.00 |
| Rewarded per 1,000 DAU/month | €6.08 | **€34.22** | €91.25 |
| 10,000 DAU / month | €61 | **€342** | €913 |
| 50,000 DAU / month | €304 | **€1,711** | €4,563 |
| **Banner + rewarded per 1,000 DAU/month** | **€11.50** | **€46.32** | **€115.42** |
| **10,000 DAU / month** | €115 | **€463** | €1,154 |
| **50,000 DAU / month** | €575 | **€2,316** | €5,771 |

**Break-even for packaging (ads only, before any store IAP lift):** assuming €5,000 / €10,000 / €15,000 fixed cost for build + review + store-year/privacy work (opportunity cost; excludes IAP and excludes any organic store-install lift), the annual incremental ad revenue per 1,000 DAU is **€138 / €556 / €1,385** (conservative/base/upside). Break-even DAU sustained for a year:

| Fixed cost | Conservative | Base | Upside |
|---:|---:|---:|---:|
| €5,000 | 36,200 DAU | **9,000 DAU** | 3,600 DAU |
| €10,000 | 72,400 DAU | **18,000 DAU** | 7,200 DAU |
| €15,000 | 108,700 DAU | **27,000 DAU** | 10,800 DAU |

So packaging is not justified by a result banner alone; it only makes sense when **rewarded opt-in ads** (or store IAP + discovery) are expected to contribute materially. Even then, at low/medium DAU the one-time Fair Play bundle on web likely earns more per unit of effort and carries less brand/privacy risk.

### 7.3 What packaging *does* improve

1. **Eligibility and reliability of ads:** AdMob native SDK avoids the web non-content/AdSense policy ambiguity and ad blockers, and fills nearly every request `[17][22]`.
2. **Opt-in rewarded video:** reliable 15–30s video for hints/streak repair (already demoed in Saber) at roughly 17× the modeled banner eCPM per impression (€7.50 vs €0.45 base) and ~29× on the Tier-2 benchmarks ($8 vs $0.28) `[15][16]`; fits the "no forced ads" guardrail if capped, clearly confirmed, and never required.
3. **Store billing/distribution:** Play Billing/StoreKit handles payment, tax, refunds and subscription management for a 15–26% commission in the EU depending on program/channel; store discovery and install trust are the non-revenue upside `[29][31][33]`.
4. **Native capabilities:** native share, push (for streaks/group invites), home-screen presence, universal links — but also new obligations (privacy manifests/Data safety, ATT, UGC moderation, alternate login) `[5][6]`.

**What remains worse or unchanged:** banner eCPM in Spain is still low; forced interstitials still hurt a 3-minute daily ritual; app review/store fees/ATT/CMP add cost; Saber's anti-ad promise is still contradicted by any ad SDK; and web payments actually retain a higher share of gross than small-developer store IAP (≈75–79% vs ≈70% at 15% + VAT), though stores simplify tax and bring distribution `[31][34][35]`.

---

## 8. Recommendation and first rollout

### 8.1 Recommended first path

**Launch a real web payment path for a one-time Fair Play bundle at €12.99, with a €3.99 full-archive unlock as the entry SKU, and keep the app ad-free.** Position Fair Play as a supporter bundle: **full archive + 10 hints + "no ads, ever" promise** (and optionally a small supporter badge/theme later), not as "remove ads" (there are no ads to remove today). Keep the daily mix, 7-day archive, practice and Blitz free forever; never lock the daily, streak or sharing.

**Why this order:**

- It preserves CMP-free, ad-free, dependency-light UX and the anti-ad promise; no third-party ad scripts or consent banner are needed.
- It matches the strongest evidence in Saber's own research: players ask to buy once and reject subscriptions `[3]`.
- At base assumptions it earns roughly **3.9× the web banner** gross at every DAU (≈ €857 vs €220/month at 10,000 DAU), and after web fees/VAT still ≈ **2.9×**.
- Archive unlock alone is lower risk and faster to ship; it gives a clean willingness-to-pay signal for a €3.99 content product before investing in a bundle/Club. If capacity is one SKU, ship archive unlock first; Fair Play can follow as an upgrade/anchor (consider crediting archive buyers toward the bundle to avoid resentment).
- No AdMob/Capacitor work is needed for this path; packaging can be evaluated later on its own merits.

### 8.2 Suggested sequence

1. **Before charging anything (gate 0):** complete launch-readiness P0 items — legal pages/operator identity, privacy/cookie/terms, retention/deletion cleanup, real Google OAuth or a guest purchase/restore path, and daily rotation immutability for the archive `[5][6]`. Replace the demo shop with either a hidden "coming soon" state or a real payment flow; never let users tap a fake purchase `[5]`.
2. **Payments MVP:** use a Merchant of Record (Paddle at 5% + $0.50) or Stripe + Stripe Tax (1.5% + €0.25 EEA cards, 0.7% Billing) `[34][35]`; implement `purchases`/`entitlements`, idempotent webhook, restore-by-account/receipt, refunds, consumer withdrawal acknowledgement, invoices and EN/ES purchase terms as specified in `docs/LAUNCH_GAPS.md` §1 `[5]`. Prefer requiring sign-in for purchase (account-bound, exportable/deletable) or an explicit guest restore token; note Google sign-in is not configured live today `[5]`.
3. **MVP SKU — archive unlock (€3.99):** paywalled view = archive older than 7 days; keep 7-day archive free; show clear "7 days free / full archive €3.99 once" messaging. Build/validate immutability and challenge-link compatibility first; the question bank must not rewrite past dailies `[5]`.
4. **Anchor SKU — Fair Play bundle (€12.99):** full archive + 10 hints + no-ads-ever promise; one-time, no auto-renewal; highlight "pay once, no subscription". Add an upgrade path for archive buyers (pay the difference or credit) if technically simple.
5. **Instrument and gate (first 4–8 weeks):** track paywall views, checkout starts, completed purchases, conversion as % of MAU/month, refunds, support contacts, D1/D7/D30 retention of buyers vs non-buyers, share rate and archive usage. Preliminary go/no-go thresholds at 10,000 DAU: Fair Play should reach at least **0.07% of MAU/month** net (base hypothesis 0.22%) or archive at least **0.25% of MAU/month** (base hypothesis 0.30%) to beat the banner base net; if both stay below ~0.05% after a fair test and retention/content fixes, stop paid work and reconsider.
6. **Only after one-time success:** consider Club as an optional recurring tier (extra packs, streak freezes, monthly bonus archive/quiz) with an annual plan or lifetime option, clear cancellation and no dark patterns; Saber's review evidence says subscription resentment is high, so it needs stronger recurring value than "extra hints" `[3]`. Re-evaluate pricing and conversion with real data; keep a free path for everything essential.
7. **Only after retention + legal stack + traffic support it:** evaluate Capacitor + AdMob **rewarded opt-in** for hints/streak repair (not forced interstitials), a well-separated adaptive banner as a secondary experiment with kill criteria (CLS > 0.1, any drop in completion/share/D7, policy/consent issues), and store IAP for bundles. Budget 2–4 weeks build/review + privacy/store paperwork `[5][6]`; only justify it above roughly 9k–18k DAU at base assumptions (or lower if store IAP/discovery adds real revenue).

### 8.3 If ads are tested anyway

If the team insists on a banner experiment, do it as a **small, time-boxed experiment with explicit kill criteria**, not as the monetization plan:

- Placement: bottom of result screen, after Share/Challenge/Play again or separated from buttons by generous space; reserve exact height; never mid-question, never before Share, never on daily completion blocking; keep an ad-free path for decliners `[4][25]`.
- Web policy check first: AdSense/Ad Manager approval for the result page, or use the H5 Games Ads interstitial/rewarded program (which is not an anchored banner and needs application approval) `[22][23][24]`; if packaged, use AdMob SDK, not AdSense in a WebView `[22]`.
- Compliance: Google-certified CMP/TCF before any personalized ad in EEA/UK, updated privacy/cookie pages and CSP, `ads.txt`, consent-mode handling; no ad SDK before consent `[6][27]`.
- Expected outcome: base **≈ €0.66 per 1,000 result-screen views**, **≈ €22/month per 1,000 DAU** (range €4–€63); treat any revenue projection above that as upside that must be earned by higher eCPM/fill/viewability, not assumed.
- Kill criteria (from `ADS_ASSESSMENT.md`, sharpened): any CLS > 0.1; LCP regression on mobile; drop in completion, share rate or D1/D7 beyond noise; CMP rejection/consent issues; policy warnings; or eCPM/fill below the conservative case for 4 weeks. Do not add interstitials to "make the numbers work".

---

## 9. Confidence, limitations and what to re-check

| Item | Confidence | Why |
|---|---|---|
| Spain digital ad market growth/display softness | High | Official IAB Spain/PwC press release for 2026 2nd wave `[7]` |
| AdSense revenue share / RPM definitions / consent rules / policy wording | High | Google official help pages `[10][11][22][27]` |
| Spain mobile web eCPM magnitude (€0.40–€2.50, base €1.20) | Medium–low | Google does not publish country eCPMs; triangulated from third-party ranges `[12][13]` and internal prior `[4]`; actual eCPM can vary several-fold by season, placement, consent, viewability and approval |
| Fill/impression rate model (30%/55%/75%) | Medium–low | Fill/viewability benchmarks are third-party `[20][21]`; request-survival factor is an assumption; Saber has no live ad data |
| AdMob Spain/Tier-2 eCPM and rewarded engagement | Medium–low | 2026 planning tables are partly synthesized from 2024 measured data `[15][16][17][18]`; rewarded opt-in 5–30% is an assumption; real app category/placement matters |
| Paid conversion rates (0.05–0.65% of MAU/month) | **Low** | No Saber payment data; derived from app-store/benchmark ranges that are upper bounds for a young web PWA `[36][38][39]`; no public benchmark for "remove ads" on a single unobtrusive banner; must be validated with a small real test |
| Club retention (2–6 months) | **Low** | Subscription churn benchmarks show high variance `[36][38]`; Club value proposition is not built yet |
| Fees/VAT take-home illustration | Medium | Current public fee pages `[29][31][33][34][35]`; exact tax/PSP structure depends on entity, MoR vs merchant, B2C VAT/OSS registration and counsel |
| Store packaging effort/break-even | Medium–low | Effort estimate from existing repo docs `[5][6]`; excludes opportunity cost variance, store-install lift and IAP revenue |

**Year/date caveats:** all sources were checked on **2026-12-31**. The AdSense/Ad Manager impression-counting change takes effect **17 February 2027** `[14]`; Apple's EU terms and Google Play's new fee structure are in force from 2026 (Apple 1 Oct 2026; Google Play EEA 30 Jun 2026) `[29][31]`; ad eCPMs are seasonal (Q1 weak, Q4 strong) `[13]` and will change. Re-check fee schedules, store policies, CMP/TCF requirements and Spanish consumer/tax rules before launch. This report is not legal, tax or financial advice.

**Metrics to capture before/after any monetization launch:** DAU, MAU, DAU/MAU, result screens per DAU/day, completion rate, share rate, D1/D7/D30 retention, archive opens per MAU, paywall views → checkout starts → paid conversions, buyer mix (new vs returning), refunds/chargebacks, support contacts, VAT/fees net take-home, and (if ads are tested) AdSense/AdMob requests, fill, impressions per result view, viewability, eCPM, CLS/LCP and consent rate. Baseline measurement should be privacy-friendly and consistent with Saber's privacy-light positioning `[6]`.

---

## 10. Sources

All URLs checked 2026-12-31. Internal repo docs describe the product as of this date; external links are third-party benchmarks or official regulator/platform pages.

**Saber internal evidence**

1. `README.md` — product overview, ad-free default, `?ads=` mock, shop prices, known limits.
2. `public/i18n.js` and `public/app.js` — EN/ES copy ("no ads"/"sin anuncios"), demo prices (€4.99 / €5.99/mo / €12.99), simulated shop/rewarded flows, result-screen layout and ad mock.
3. `docs/ROADMAP.md` — review-mining evidence (ads in 48.1% of word-trivia reviews; 1,061 negative vs 184 positive; subscription/pay quotes and mentions; Fair Play pricing recommendation).
4. `docs/ADS_ASSESSMENT.md` — existing ad guardrails, placements, performance/privacy impact, €1–3 eCPM planning anchor, rollout advice.
5. `docs/LAUNCH_GAPS.md` — payments plan (MoR/PSP vs store IAP, schema, consumer terms), packaging/auth/analytics gaps, demo-shop honesty.
6. `docs/LEGAL_PRIVACY.md` — GDPR/LOPDGDD/LSSI/AEPD requirements, data inventory, CMP/consent plan, app-store privacy checklists, consumer-law obligations.

**Spain / EU market and macro**

7. IAB Spain & PwC, *2ª Ola del Estudio de Inversión Publicitaria en Medios Digitales 2026* (1 Oct 2026): https://iabspain.es/2-ola-inversion-publicitaria-digital-espana-2026/ — 2026 digital investment forecast €6.597–6.801bn (+6.2–9.5%); search 32%, social 29.7%, automated 71.8%; display −1.2% to +2.5%, native −12.7% to −7.4%; CTV +29.3–40.5%.
8. DataReportal/Kepios, *Digital 2026: Spain* (published 5 Nov 2025, data Oct 2025): https://datareportal.com/reports/digital-2026-spain — 46.1M internet users (96.4%), 56.1M mobile connections (117% of population), population 47.9M, median age 45.9.
9. European Central Bank, euro reference exchange rate USD (31 Dec 2026: 1 EUR = 1.0585 USD): https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-usd.en.html

**Google AdSense / Ad Manager / AdMob official guidance**

10. Google AdSense Help, *AdSense revenue share*: https://support.google.com/adsense/answer/180195?hl=en — 80% to publisher after buy-side fee; ~68% effective for Google Ads display; consistent by geography.
11. Google AdSense Help, *Revenue per thousand impressions (RPM)*: https://support.google.com/adsense/answer/190515?hl=en — RPM formula and page vs impression RPM.
12. Valor Web, *CPM de AdSense por país en 2026: España vs LATAM vs USA vs UK* (26 Nov 2026): https://valorweb.org/blog/cpm-adsense-por-pais-2026 — Spain general/lifestyle CPM $1–4, technology $2–6, travel $2–5, finance $4–12, health $3–9; notes ~68% publisher share; methodology is secondary/blog synthesis.
13. bannerTag, *Google AdSense CPM Rates 2026: By Niche, Country and Season* (updated 26 Dec 2026): https://www.bannertag.com/google-adsense-cpm-rates — US gaming/entertainment display eCPM $2–5, page RPM $5–12; France/Spain/Italy 50–70% of US/Canada; desktop eCPM 1.5–2× higher than mobile; Q1 20–30% lower, Q4 20–50% higher; Google keeps 20% publisher-side / ~68% overall.
14. bannerTag, *Google Will Count Fewer Ad Impressions From February 17* (28 Dec 2026): https://www.bannertag.com/google-begin-to-render-impressions/ — begin-to-render counting from 17 Feb 2027 for web/WebView banners; impressions likely fall, eCPM rise, earnings unconfirmed; cites Google Ad Manager help answer 16896667.
15. AppAdRevenue (Ad Revenue Calculator), *Mobile Ad eCPM by Country: Rewarded, Interstitial, and Banner Rates* (updated Dec 2026): https://www.appadrevenue.com/guides/mobile-ad-ecpm-by-country — Spain Tier 2; AdMob banner $0.28, interstitial $3.50, rewarded $8.00 (Android, casual game, 2026 model); iOS ~30% higher; measured table from Tenjin/CAS Apr–Jun 2024; cautions averages hide spread.
16. AppAdRevenue, *Mobile Ad eCPM Benchmarks 2026: 8 Ad Networks Compared* (updated Nov 2026): https://www.appadrevenue.com/guides/mobile-ad-ecpm-benchmarks — AdMob Tier 2 banner $0.28 / interstitial $3.50 / rewarded $8.00; Tier 1 $0.75 / $9 / $20; education multiplier 0.85×; calibrated June 2026 against published sources; not official payout schedule.
17. AppAdRevenue, *How Much Do Mobile Ads Pay? Per Ad, per 1,000 Views and per User (2026)* (updated Dec 2026): https://www.appadrevenue.com/guides/how-much-do-mobile-ads-pay — banner $0.07–$1.00 eCPM; AdMob fills nearly every request; AdMob pays monthly from around $100; per-user examples.
18. RevenueLab, *AdMob eCPM Benchmarks 2026: Rewarded, Interstitial, Banner* (17 Jun 2026): https://www.revenuelab.fyi/blog/admob-ecpm-benchmarks-2026 — explicitly illustrative planning assumptions (not verified averages): Tier 2 rewarded $8–10, interstitial $5–7, adaptive anchored banner $0.22–0.35, fixed 320×50 $0.18–0.25; Education/kids rewarded $6–11; Tier 2 index 0.35–0.60× US.
19. Tenjin & Clever Ads Solutions (CAS.AI), *Ad Monetization in Mobile Games — Benchmark Report 2026* (updated 21 Oct 2026 with Q3 2026 data): https://tenjin.com/blog/ad-mon-gaming-2026/ — network/country share trends; Q3 2026 AppLovin 53% iOS / 29% Android, AdMob 4% iOS / 22% Android; eCPM charts based on CAS.AI data (2024 period in published tables); methodology note.
20. RevenueRx, *Ad Revenue Benchmarks 2026: CPMs, Fill Rates & eCPMs by Vertical* (Mar 2026): https://revenuerx.co/blog/ad-revenue-benchmarks-2026 — average fill 75–85% desktop, 65–75% mobile; best 90%+; average viewability 50–55%, top 65–75%; mobile CPMs 30–50% lower than desktop; display CPM ranges.
21. Playwire, *AdMob eCPM Benchmarks: What Publishers Should Expect* (Sep 2025): https://www.playwire.com/blog/admob-ecpm-benchmarks-what-publishers-should-expect — Tier 1 banner $0.50–1.50, global $0.20–0.80; fill 85–95% heavy Tier 1, 70–85% mixed, 50–70% emerging; plan for 70–80% of calculator estimates; gaming banners 20–30% higher (vendor content; treat as directional).
22. Google AdMob Help, *AdSense Program policies* (last updated 4 Aug 2026): https://support.google.com/admob/answer/48182?hl=en — non-content-based pages restriction; software-application integration restriction (not applicable to AdMob); WebView API for Ads requirements for AdSense/Ad Manager in web content frames.
23. Google AdSense Help, *Sign up for AdSense H5 Games Ads*: https://support.google.com/adsense/answer/1705831?hl=en and *Get started with AdSense H5 Games Ads*: https://support.google.com/adsense/answer/9959170?hl=en — H5 Games Ads show interstitial and rewarded ads; approval by application, not guaranteed; approved AdSense account required; full-screen placement requirements.
24. Google for Developers, *Ad Placement API — Placement types*: https://developers.google.com/ad-placement/docs/placement-types — `adBreak()` placement types (preroll/start/pause/next/browse/reward); API is break/full-screen oriented.
25. Google AdMob Help, *Banner ad guidance*: https://support.google.com/admob/answer/6128877?hl=en — close proximity of banners to buttons/interactive content causes accidental clicks; avoid gameplay screens; policy/invalid-activity risk.
26. Google AdMob Help, *Common reasons for low match rate*: https://support.google.com/admob/answer/9655701?hl=en — new apps/ad units can have lower demand up to a week; blocking controls, high floors, restricted ad types, child-directed treatment reduce match.
27. Google AdMob Help, *Google consent management requirements for serving ads in the EEA, the UK, and Switzerland (for CMPs)*: https://support.google.com/admob/answer/13554020?hl=en — Google-certified CMP + TCF required for personalized ads since 16 Jan 2024 (EEA/UK) and 31 Jul 2024 (Switzerland); otherwise personalized ads not eligible.
28. Google AdMob Help, *How AdMob works*: https://support.google.com/admob/answer/7356092?hl=en — AdMob matches ads from AdMob Network and third-party networks; payments contingent on policy compliance.
29. Google Play Console Help, *Understanding Google Play's lower service fees*: https://support.google.com/googleplay/android-developer/answer/16954621?hl=en — rollout EEA/UK/US 30 Jun 2026; 10% + 5% billing fee for first $1M annual earnings (new and existing installs); standard 20%+5% new other transactions / 25%+5% existing; Games Level Up 15% new; programs etc.
30. Google Play Console Help, *Service fees*: https://support.google.com/googleplay/android-developer/answer/112622?hl=en — fee tiers; 15% first $1M; EEA external web links; subscriptions 15% legacy.
31. Apple Developer, *Changes for apps in the European Union* (effective 1 Oct 2026): https://developer.apple.com/support/apps-in-the-eu/ — EU App Store IAP 26% standard / 15% Small Business Program; alternative payment 20%/10%; link-out 15%/10%; Core Technology Commission 5% outside App Store; 12-month payment-option commitment.
32. Apple Newsroom, *Apple announces changes for apps in the European Union* (18 Aug 2026): https://www.apple.com/newsroom/2026/08/apple-announces-changes-for-apps-in-the-european-union/ — same commission structure and Core Technology Commission replacing Core Technology Fee.
33. Apple Developer, *App Store Small Business Program*: https://developer.apple.com/app-store/small-business-program/ — 15% commission on paid apps/IAP if ≤ $1M prior-year proceeds.
34. Stripe, *Pricing — Spain (English)*: https://stripe.com/en-es/pricing — 1.5% + €0.25 standard EEA cards; 2.8% + €0.25 premium EEA; Billing 0.7% of subscription volume; Managed Payments 3.5% per successful transaction.
35. Paddle, *Pricing*: https://www.paddle.com/pricing — 5% + $0.50 per Checkout transaction; Merchant of Record handles tax/compliance/fraud/chargebacks/support.

**Conversion, ATT and ad-blocking benchmarks**

36. RevenueCat, *State of Subscription Apps 2026*: https://www.revenuecat.com/state-of-subscription-apps-2026/ — 115,000+ apps, $16B+ revenue, >1B transactions; D35 download-to-paid freemium 2.1% vs hard paywall 10.7%; Western Europe D35 median 2.0%; top quartile >5.6% North America; D14 RPI Gaming $0.08, Education $0.30; D60 Gaming $0.14; Western Europe D14 RPI $0.25, D60 $0.33; Western Europe Y1 RLTV per payer $26.64 (global $23); 55% of 3-day trial cancellations Day 0; one in four apps offer lifetime plan; Gaming monetization mix 40.5% subs-only / 27.5% consumables / 9.6% all three.
37. RevenueCat, *State of Subscription Apps 2025*: https://www.revenuecat.com/state-of-subscription-apps-2025/ — median trial start rate 6.2% (P90 20.3%); 82% of trial starts same day; trial-to-paid medians Travel 48.7%, Media & Entertainment 43.8%, Health & Fitness 39.9%; hard paywall 12.11% vs freemium 2.18% D35 download-to-paid; Education D60 RPI median ~$0.40; Gaming trial durations ≤4 days 96.3%.
38. Adapty, *State of in-app subscriptions 2026*: https://adapty.io/state-of-in-app-subscriptions/ — 16,000 apps, $3B subscription revenue, 105,000 paywalls; average weekly subscription price Spain $11.62; weekly plans 55.52% of revenue in 2025, monthly 11.65%, annual 22.51%, one-time 10.32%; global avg install-to-trial 10.9%, trial-to-paid 25.6%; Entertainment trial-to-paid 19.1%; Health & Fitness 35.0%; 89.4% trial starts Day 0; median subscription app $492/month, 59.3% make < $1,000 total, top 10% capture 94.5% of revenue.
39. Moonetix, *Mobile Game Monetization Statistics 2026 (Sourced)* (updated 4 Nov 2026): https://moonetix.com/academy/monetization/mobile-game-monetization-statistics — compiles Unity 2024 Gaming/Mobile Growth reports and GameAnalytics/Sensor Tower: lifetime IAP conversion 1.83% (2023 installers); median DAU payers 0.5% (2023); 77% of first purchases within two weeks; 28.81% repeat purchase; ad ARPDAU $0.038 (Unity 2023); GameAnalytics 2025 median D1 ~22%, D7 <4%, D30 0.68–0.79%; word games 38.4% of DAU watch rewarded ads.
40. Mobile Marketing Reads, *Adjust Report: App Installs Up 10% in 2025 as Casual Gaming and ATT Opt-Ins Climb* (19 Feb 2026): https://www.mobilemarketingreads.com/adjust-report-app-installs-up-10-in-2025-as-casual-gaming-and-att-opt-ins-climb/ — reporting Adjust Mobile App Trends 2026: iOS ATT opt-in 38% Q1 2026, up from 35% a year earlier; gaming highest at 39%; publications 26%.
41. Backlinko, *Ad Blocker Usage and Demographic Statistics* (updated 19 Mar 2026): https://backlinko.com/ad-blockers-users — GWI Q2 2025: 29.5% of internet users (1.77B) use ad blockers at least sometimes; reasons too many ads 63.5%, obstructive 53.5%, privacy 42.4%; Blockthrough desktop vs other-device penetration; mobile usage lower than desktop in cited surveys.
42. Google AdSense Help, *Payment thresholds*: https://support.google.com/adsense/answer/1709871?hl=en — EUR payment threshold €70; USD $100; verification/address thresholds.
43. Adjust, *Mobile App Trends 2026* (primary report referenced by [40]): https://www.adjust.com/resources/ebooks/mobile-app-trends-2026/ (cited via [40]; direct page was rate-limited during research).
