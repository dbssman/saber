# Saber — core product & technical decisions

**Status:** decision record, 2026-12-31 · **Code baseline:** `main` @ `f06d69a` (v1.5.0)
**Companions:** [`ARCHITECTURE.md`](ARCHITECTURE.md) (how it is built) ·
[`PLAYER_COMPLAINTS_ACTION_PLAN.md`](PLAYER_COMPLAINTS_ACTION_PLAN.md) (what changes next)

This is the lightweight ADR record for Saber: the key product and technical choices
made so far, why they were made, what was rejected, and what each choice costs. It
captures both **shipped reality** and **accepted recommendations not yet built**,
with statuses so the two are never confused.

**Status vocabulary**

| Status | Meaning |
|---|---|
| **Shipped** | Implemented and covered by tests on `main` |
| **Shipped · simulated/demo** | Implemented as an explicitly labelled placeholder or demo flow |
| **Accepted · not built** | Direction agreed in a design/investigation doc, no implementation yet |
| **Amended** | Original choice kept but a documented correction/supersession applies |
| **Open** | Decision still pending; options and dependencies listed in §5 |

```mermaid
flowchart TB
  subgraph Pillars["Saber product pillars"]
    P1["Daily ritual<br/>8 prompts · 40 pts · untimed"]
    P2["Question system<br/>6 kinds × 13 categories"]
    P3["Social & groups<br/>live rooms · challenges · Dive Log"]
    P4["Bilingual EN/ES<br/>Spain Spanish"]
    P5["Monetisation & trust<br/>ad-free default · Fair Play"]
  end

  P1 --> D01["D-01 Daily ritual"]
  P1 --> D04["D-04 Presets vs categories"]
  P1 --> D05["D-05 Custom presets & tournaments"]
  P1 --> D06["D-06 Hot-seat modes"]
  P1 --> D10["D-10 Daily rotation"]

  P2 --> D02["D-02 Six question kinds"]
  P2 --> D03["D-03 Scoring rules"]
  P2 --> D13["D-13 Editorial pipeline"]
  P2 --> D14["D-14 254-item bank"]

  P3 --> D09["D-09 Rarity + Dive Log"]
  P3 --> D12["D-12 Live groups"]
  P3 --> D08["D-08 Local-first accounts"]

  P4 --> D07["D-07 EN/ES first-class"]
  P5 --> D11["D-11 Monetisation direction"]
  P5 --> D15["D-15 Launch posture"]

  D01 --> T1["D-16 Vanilla PWA"]
  D02 --> T1
  D03 --> T2["D-24 Pure logic + deterministic build"]
  P3 --> T3["D-17 Node + PostgreSQL on Railway"]
  P3 --> T4["D-20 Groups polling + Postgres rooms"]
  P4 --> T5["D-23 Runtime SEO + lang head"]
  D08 --> T6["D-18 OAuth security model"]
  D08 --> T7["D-19 Sync merge model"]
  T3 --> T8["D-22 CSP, privacy, logging"]
  T1 --> T9["D-21 PWA offline shell & updates"]
```

---

## 1. Decision index

| ID | Area | Decision | Status |
|---|---|---|---|
| **D-01** | Product | Daily ritual: 8 shared prompts, 5 pts each, fixed 40, no default timer, no lives/forced ads | Shipped |
| **D-02** | Product | Six question kinds orthogonal to 13 categories; `numeric` recall split from `magnitude` Fermi | Shipped |
| **D-03** | Product | Per-kind scoring bands; symmetric factor bands for estimates; fixed 40-pt scale everywhere | Shipped (parser/sizing exceptions → A1/A4) |
| **D-04** | Product | Category-agnostic presets + separate category picker; legacy `geo-*` migrate | Shipped |
| **D-05** | Product | Custom 8-prompt presets and 1–14-day tournaments with deterministic date seeds | Shipped |
| **D-06** | Product | Opt-in hot-seat game modes: turn duel, Golden Bullet, answer grid | Shipped |
| **D-07** | Product | Bilingual EN/ES (Spain Spanish) first-class; visible toggle + `?lang=es` SEO head | Shipped |
| **D-08** | Product | Local-first play with optional Google account; export/delete; accountless default | Shipped (live OAuth pending) |
| **D-09** | Product | Rarity naming ("Name one") + Dive Log percentile/distribution | Shipped · simulated |
| **D-10** | Product | Daily rotation: date-seeded shuffle now; frozen schedules + cooldown proposed | Shipped; proposal open |
| **D-11** | Product | Ad-free default; free web launch; one-time Fair Play + archive unlock before ads/Club | Accepted · not built (demo shop shipped) |
| **D-12** | Product | Live groups: 6-char room, host-paced 8 prompts, server-authoritative scoring, Classic/Naming | Shipped |
| **D-13** | Content | Human-reviewed sourced pipeline: seeds → drafts → review → bank → generated runtime | Shipped/evolving |
| **D-14** | Content | Expand to 254 bilingual items across six kinds, 13 categories, factKey/variants/metadata | Shipped |
| **D-15** | Product/Ops | Free web launch first; legal pages, retention, backups, live OAuth are launch gates | Accepted · not built |
| **D-16** | Tech | Dependency-free vanilla JS/CSS + custom DOM morph; PWA-first, Capacitor later | Shipped |
| **D-17** | Tech | Custom Node 22 + PostgreSQL (`pg`) on Railway Docker; pg-mem for dev/tests | Shipped (replaced Supabase/SQLite) |
| **D-18** | Tech | Google OAuth Code + PKCE/state/nonce, server exchange, RS256 JWKS, opaque hashed HttpOnly cookies | Shipped · mock-tested; live pending |
| **D-19** | Tech | LocalStorage authoritative + 64 KB full POST sync with deterministic merge and premerge backup | Shipped (streak repair bug → A6) |
| **D-20** | Tech | Groups via 1.5 s polling; Postgres whole-room state, 12 h TTL, snapshots; single replica | Shipped (hardening → B8) |
| **D-21** | Tech | PWA v11: precache shell, network-first nav, SWR assets, manual update card; self-hosted assets | Shipped |
| **D-22** | Tech | Strict self-only CSP, security headers, gzip, pathname-only logs, body caps, graceful shutdown | Shipped (gaps → A7) |
| **D-23** | Tech | Runtime SEO from `SITE_URL`, `?lang=es` server head, JSON-LD, generated robots/sitemap | Shipped (static fallback drift → A8/B11) |
| **D-24** | Tech | Pure shared logic engine, deterministic bank compiler, zero-dep Node test suite in CI | Shipped (CI hardening → B10) |

---

## 2. Product decisions

### D-01 · Daily ritual: 8 shared prompts, fixed 40 points, untimed by default

- **Status:** Shipped.
- **Context:** Trivia incumbents bury their loop under ads, lives, energy, timers and
  paywalls; daily games (Wordle/NYT/Krillion-style) win on a small shared daily set.
  Review mining found ads in 48.1% of word-trivia reviews and mostly negative timer
  mentions in daily crosswords.
- **Decision:** Every day has one deterministic 8-prompt mix for everyone, 5 points per
  prompt, **40 points total** (`DAILY_MAX_POINTS`), no default timer, no lives, no forced
  ads. Blitz (25 s) is a separate opt-in practice mode; archive replays last 7 classic
  dailies without touching streak.
- **Rationale:** A 2–5 minute habit with a comparable score drives sharing, streaks and
  discussion; respectful pacing is a differentiator against Trivia Crack/crossword apps.
- **Alternatives rejected:** 7-prompt naming-heavy daily; 10+ prompt daily; timed daily;
  lives/energy loops.
- **Consequences:** 8 fixed slots constrain category-scoped rounds (shortfalls filled
  from same category, sometimes substituted kinds); fixed 40 allows cross-day score
  comparability; practices that break the 40 scale are normalized in sync/DB.
- **Evidence:** `public/logic.js:42-45`, `docs/ROADMAP.md`, `public/app.js` (no timer
  outside Blitz), `src/migrations/001_init.sql` (`score`/`max_score` CHECK 0–40).

### D-02 · Six question kinds, orthogonal to 13 categories

- **Status:** Shipped.
- **Context:** The original PoC mixed three formats (trivia, Fermi estimate, name-one);
  feature expansion added multiple-correct, numeric free entry and relative sizing, and
  needed a data model that would not explode the preset/category matrix.
- **Decision:** Six bank kinds — `mc`, `multi`, `numeric`, `magnitude`, `sizing`,
  `rarity` — each a question *type*, never a category. Categories are 13 subject tags;
  presets are category-agnostic recipes. `numeric` (factual recall with relative-error
  bands) is separate from `magnitude` (Fermi order-of-magnitude with factor bands and
  convertible units).
- **Rationale:** Type × category orthogonality lets a Geography round contain trivia,
  numeric facts, Fermi estimates and naming prompts without duplicate presets. Splitting
  numeric from magnitude keeps scoring rules honest: relative error for factual numbers,
  multiplicative bands for estimates.
- **Alternatives rejected:** 3-kind model; merging numeric and Fermi; per-round dynamic
  max scores.
- **Consequences:** More UI/engine complexity; live rooms still support only 3 kinds
  (mc/mag/rarity); Classic/Naming dailies ignore multi/numeric/sizing (101 items unused
  in Classic); parser/scoring edge cases (actions A1–A4).
- **Evidence:** `docs/FEATURE_EXPANSION.md`, `public/logic.js:36-39,67-117`,
  commits `06eb185`, `f06d69a`, `2f03276`.

### D-03 · Per-kind scoring rules and a fixed 40-point scale

- **Status:** Shipped (with known defects in numeric parsing and sizing seed).
- **Context:** Each kind measures a different skill; players punish opaque/unfair bands
  (Show HN ±10→±20% backlash; Magnitudle's asymmetric percentage-error fix).
- **Decision:** `mc` +5 exact; `multi` +5 exact set; `numeric` relative error
  ≤2/10/25/50/100% → 5/4/3/2/1; `magnitude` factor ≤1.15/1.5/2.5/5/10× → 5/4/3/2/1;
  `sizing` reuses factor bands; `rarity` tier 2–5 → 2–5 points. All daily scores are
  normalized to 40 across client, sync and DB. Factor bands are symmetric under ×2/÷2.
- **Rationale:** Rewards reasoning/closeness rather than all-or-nothing luck, keeps
  daily comparisons on one scale, and mirrors what estimation players praise (stated
  bands, visible factor chains).
- **Alternatives rejected:** linear ±% bands for Fermi questions; per-round variable
  max; partial credit for multi (not yet tested).
- **Consequences:** Bands are not yet shown in-app; year numeric answers use ±2%
  (±30–38 years) which is too loose; parser bug makes exact `42.195` score 0; sizing
  initial value yields 4.14/5 untouched; 7 rarity prompts cannot reach 5; multi is
  all-or-nothing and 72% "pick 3 of 4". Addressed in A1, A4, B2, C7.
- **Evidence:** `public/logic.js:695-790`, `tests/features.test.js`, `tests/units.test.js`,
  `docs/FEATURE_EXPANSION.md §2`.

### D-04 · Presets are category-agnostic recipes; categories are a separate picker

- **Status:** Shipped.
- **Context:** Earlier category-baked presets (`geo-trivia`, `geo-classic`) multiplied
  combinations and confused presets with question types.
- **Decision:** Built-in presets (`classic`, `full`, `general`/Trivia only, `naming`)
  declare only a recipe (counts/pattern); the category picker narrows any preset
  independently. Legacy `geo-trivia`/`geo-classic` ids remain resolvable and migrate to
  `general`/`classic` + `geography`. Home shows two featured presets + **More presets**.
- **Rationale:** Keeps the home decision simple, avoids preset sprawl, preserves old
  saves/challenge links/tournaments.
- **Alternatives rejected:** many one-tap category presets; separate UI for types and
  modes.
- **Consequences:** Category-scoped rounds can fall short and substitute same-category
  kinds (silent substitution; flagged for B1); legacy ids permanently resolved in logic.
- **Evidence:** `docs/FEATURE_EXPANSION.md §3–4`, `public/logic.js:63-160`,
  commit `3027fea`.

### D-05 · Custom presets and tournaments

- **Status:** Shipped.
- **Context:** Players who like a specific mix want to save and share it; daily-habit
  games benefit from multi-day goals.
- **Decision:** Users can define 8-prompt custom preset recipes (`validateCustomPreset`)
  and 1–14-day tournaments (`validateTournament`) using daily date seeds so every
  participant sees the same mix per day; stored locally and synced (`user_presets`,
  `tournaments`).
- **Rationale:** Extends replayability without new content types; same 40-point format
  keeps challenge/results/sync compatible.
- **Alternatives rejected:** arbitrary-length presets; server-side tournament
  leaderboards (not built).
- **Consequences:** Tournaments are private with no social leaderboard; UI edits counts
  only; custom presets ride the same rotation weaknesses.
- **Evidence:** `public/logic.js` validators; `src/sync.js`; `src/migrations/001_init.sql`
  (`user_presets`, `tournaments`).

### D-06 · Opt-in hot-seat game modes

- **Status:** Shipped.
- **Context:** Trivial Pursuit-style wedge duels and party formats are requested, but
  realtime online play and wager/ranked mechanics add fairness/cheat complexity.
- **Decision:** Three local hot-seat modes built as pure engines in `logic.js` and shown
  only when compatible with the mix: turn-based duel (categories/wedges), Golden Bullet
  (sudden-death pot sections) and answer grid (rarity tiles). Practice-style; streaks
  untouched.
- **Rationale:** Adds replay value cheaply with deterministic testable engines; no bots,
  no matchmaking, no server state.
- **Alternatives rejected:** realtime online modes; ranked/wager modes.
- **Consequences:** 2-player local only, not synced/history, answer grid requires rarity
  prompts with ≥5 answers; absent from live groups.
- **Evidence:** `docs/FEATURE_EXPANSION.md §5`, `public/logic.js` mode engines,
  `tests/features.test.js`.

### D-07 · Bilingual EN/ES (Spain Spanish) as a first-class product

- **Status:** Shipped (with localisation edge gaps).
- **Context:** Saber targets Spain/EU; translation complaints in the category are
  severe (LatAm vs Spain facts, English leaking into Spanish, untranslated titles).
- **Decision:** Every UI string and question is authored in EN and ES (Spain Spanish,
  `es-ES` formatting); visible EN|ES toggle; `?lang=es` makes the server render Spanish
  title/description/OG/locale/JSON-LD/hreflang; content fully bilingual with ES answers
  accepted; number grammar accepts EN/ES separators and suffixes.
- **Rationale:** Treats Spanish as a real product, not an overlay; server-rendered
  Spanish head makes ES shareable/indexable without JS; locale-aware parsing removes
  known input failures (`99.999`, `1 000`).
- **Alternatives rejected:** English-only; path-prefixed locales (`/es/`).
- **Consequences:** Every string/item doubles the editorial load; manifest is static
  `lang:"en"`, offline shell is English-headed, SEO FAQ is stale, 27 dead keys (A8);
  prompts need ongoing regional/US-centric review (B5/C6).
- **Evidence:** commits `d565fce`, `9885ff3`, `f1323e3`, `741d9ff`; `public/i18n.js`;
  `src/seo.js`; `docs/ANSWER_UNITS.md`.

### D-08 · Local-first play with optional Google accounts

- **Status:** Shipped; live Google credentials pending.
- **Context:** A daily game must work without sign-up and offline; accounts add sync
  and cross-device continuity but create privacy/retention duties.
- **Decision:** `localStorage` is the source of truth; guests play everything locally.
  Optional Google sign-in adds synced daily results, runs, settings, presets and
  tournaments; account deletion cascades synced data and export returns it; suggestions
  remain as moderation records with owner nulled.
- **Rationale:** Zero-friction onboarding, offline PWA play, privacy-light defaults;
  satisfies GDPR access/deletion expectations with minimal scope.
- **Alternatives rejected:** mandatory login; cloud-only identity; multi-provider auth
  at launch; hard deletion of moderation suggestions.
- **Consequences:** Device-bound state and storage eviction; merge complexity and bugs
  (streak repair lost on sync → A6); groups have no account identity; `group_matches`
  and suggestion retention still unresolved (A7).
- **Evidence:** `public/app.js` localStorage keys, `src/auth.js`, `src/sync.js`,
  `docs/LEGAL_PRIVACY.md`, `src/migrations/001_init.sql`.

### D-09 · Rarity naming and a Dive Log

- **Status:** Shipped · **simulated**.
- **Context:** Krillion proved the viral pull of open naming prompts scored by answer
  rarity plus a shareable dive log (percentile, score curve, answer distribution).
- **Decision:** `rarity` prompts accept curated tiered answers (2–5 points via matcher
  v2 + aliases); after the round, a Dive Log shows a simulated population percentile,
  score histogram, per-prompt stats, and answer share distributions using curated tier
  weights (2:26, 3:11, 4:4, 5:1) and fixed assumptions (1,500 fake players).
- **Rationale:** Rarity flex + "how rare was my answer" is the shareable emotion;
  simulation avoids shipping a privacy-sensitive crowd pipeline before launch.
- **Alternatives rejected:** no crowd layer; raw answer logging table (PII);
  fake "real player" counters presented as real.
- **Consequences:** Players doubt rarity on small bases and can spot fake stats; some
  labels say simulated while headline percentile and `crowdMc` do not; real
  aggregate-on-write design with k-anonymity is specified in `CROWD_STATS.md` (C2).
- **Evidence:** `public/logic.js:1546-1625`, `app.js:1806-1838`,
  `docs/CROWD_STATS.md`, `research/krillion.md`.

### D-10 · Daily rotation: date-seeded shuffle now, frozen manifests proposed

- **Status:** Current shuffle shipped; frozen schedule **accepted in direction, not built**.
- **Context:** Deterministic daily mixes must be repeat-safe, immutable in history and
  balanced across kinds/categories. The current seed (`saber:daily:<preset>[:<cat>]:<date>`)
  shuffles the live bank independently per preset/day.
- **Decision (current):** Keep deterministic date+preset(+category) shuffle for
  backwards compatibility with existing results/archive/challenges. **Proposed
  direction (`DAILY_ROTATION.md`):** frozen 60–90-day manifests with 14-day (target
  28-day) cooldown, cross-preset exclusion, and a legacy manifest map so archive and
  challenge links never change when the bank changes.
- **Rationale:** Determinism enables shared daily scores; manifests remove repeats and
  historical mutability that the current design cannot prevent.
- **Alternatives rejected (for the proposal):** keeping live-bank shuffle; per-day hash
  alone without cooldown.
- **Consequences:** Verified today: Classic uses only 153/254 items, 960 ≤7-day repeat
  pairs and 159 consecutive-day repeats over 365 days, cross-preset overlap on 283 days,
  adding one item rewrites every historical slot, and the bank meets old Gate B (224)
  not Gate C (448). Work item B1/C3.
- **Evidence:** `public/logic.js:355-361`, `docs/DAILY_ROTATION.md`, simulation in
  `PLAYER_COMPLAINTS_ACTION_PLAN.md §2`.

### D-11 · Monetisation: ad-free default, free web launch, Fair Play direction

- **Status:** Accepted recommendation · not built; demo shop and `?ads=` mock shipped
  and must be hidden/relabelled before launch (A5).
- **Context:** Ads dominate negative word-trivia reviews (48.1% mention; 1,061 negative
  vs 184 positive). Saber's brand promises "no ads" and respectful monetisation. An
  earlier `ADS_ASSESSMENT.md` explored rewarded video + result banner first; the newer
  `MONETIZATION_INVESTIGATION.md` (commit `6e95b2d`) models 2026 Spain/EU revenue and
  concludes banner-first is weak (base ≈ €0.66 per 1,000 result screens) and
  contradictory.
- **Decision:** Launch free web/PWA ad-free with no real payments; recommended first
  paid path is a **one-time Fair Play bundle (€12.99)** anchored on the full archive +
  hint pack (**archive unlock €3.99** entry SKU), after retention evidence and
  legal/payment foundations. Defer Club, standalone banner, remove-ads and packaged
  AdMob; if ads ever happen, only opt-in rewarded + below-the-fold result banner with
  CMP/TCF and kill criteria (C8); direct-sold labelled sponsored cards are the
  brand-safer alternative.
- **Rationale:** One-time purchase matches player requests ("If it were a one time
  purchase…"); no subscription-first; avoids CMP/CSP/privacy cost and brand damage at
  low DAU; payback for Capacitor/AdMob requires ~9–18k DAU.
- **Alternatives rejected:** banner-first (superseded); standalone remove-ads (weak
  without ads); Club-first (subscription fatigue, content burden); payments before
  legal/retention.
- **Consequences:** No revenue yet; demo shop prices and "Demo only" modal must not
  look like real IAP at launch; every hint/repair currently opens a simulated rewarded
  ad modal and increments `adsToday` while hero copy says "no ads" — remove/gate (A5).
- **Evidence:** `docs/MONETIZATION_INVESTIGATION.md`, `docs/ADS_ASSESSMENT.md`,
  `docs/LAUNCH_GAPS.md §1`, `public/app.js:1778-1789,2172-2270`, `public/i18n.js:12`.

### D-12 · Live groups: host-paced rooms with server-authoritative scoring

- **Status:** Shipped; hardening pending.
- **Context:** Trivia is social; the category's online modes fail on bots, wrong-winner
  bugs and cheating. The PoC needed realtime-feeling group play without WebSocket
  infrastructure or account requirements.
- **Decision:** 6-character room code / `?group=CODE` invite link; max 40 players;
  creator is host; host starts a synchronized 8-prompt session (Classic or Naming,
  fresh server-picked mix or same-mix rematch), reveals, and advances; answers are
  scored on the server using `public/logic.js` and hidden until reveal; public payloads
  expose random `pubId`s, never bearer `playerId`s; finished sessions snapshot to
  `group_matches`.
- **Rationale:** Works through proxies/Tailscale with plain HTTP; reuses tested pure
  logic; avoids client-side cheating and information leaks; no account requirement
  mirrors local-first play.
- **Alternatives rejected:** WebSockets/push (latency/cost/complexity for PoC);
  client-side scoring; account-required rooms.
- **Consequences:** ~1.5 s poll latency and DB touch per poll; rooms support only
  Classic/Naming and mc/mag/rarity; no kick/transfer/chat/report; no origin check or
  rate limit; whole-`state_json` cache is single-replica-safe only; `group_matches`
  retention is indefinite. Actions A7, B8; privacy/retention in A7.
- **Evidence:** `src/groups.js`, `public/groups.js`, `tests/groups.test.js`,
  `docs/BACKEND.md`, `tests/backend.test.js`.

### D-13 · Human-reviewed, sourced question pipeline

- **Status:** Shipped / evolving.
- **Context:** AI-generated trivia is a known trust failure (wrong facts, AI slop,
  repeated questions); the runtime bank must stay deterministic and auditable.
- **Decision:** `content/bank/*.json` is the source of truth; seeds generate drafts in
  `content/drafts/` with `REVIEW.md`; only human-reviewed items are promoted (reviewer +
  source required); `public/questions.js|json` are generated artifacts never edited by
  hand; `rework.js` handles MC option balancing and retirements with a log; stable IDs,
  `factKey`, `variants`, bilingual fields, sources and status.
- **Rationale:** Separates generation from publication, preserves history for archive/
  challenge links, enables deterministic builds and CI strict validation.
- **Alternatives rejected:** hand-editing runtime bank; runtime CMS/admin; auto-publish
  AI drafts.
- **Consequences:** Editorial throughput is the bottleneck; current metadata has a
  single bulk reviewer label ("Saber Editorial"), only 4/254 asOf/reviewAfter, 47%
  Wikipedia overall (81% mc), no source display/report path, 145 promoted seeds outside
  the default generator, no factual/source-reachability validation (actions A9, B3, B4).
- **Evidence:** `docs/QUESTIONS_PIPELINE.md`, `scripts/questions/*.js`,
  `tests/questions.test.js`, `.github/workflows/ci.yml`.

### D-14 · Expand the bank to 254 bilingual items across six kinds

- **Status:** Shipped (`06eb185`, `f06d69a`).
- **Context:** Launch-readiness audits found the 122-item bank below safe volume for
  repeat-free rotation and missing category coverage in newer kinds; Gate B target was
  224 items (14-day cooldown) and Gate C 448 (28-day).
- **Decision:** Expand to 254 published items (122 originals + 132 promoted drafts):
  `mc 62 · multi 57 · numeric 22 · magnitude 35 · sizing 22 · rarity 56`, covering all
  13 categories in every kind, with multi-category tags, `factKey`, variants, sources
  and review metadata.
- **Rationale:** Exceeds old Gate B per kind, fills category holes and supports six-kind
  presets; data-driven expansion with strict validation.
- **Alternatives rejected:** stay at 122; unmetadata'd bulk generation.
- **Consequences:** Old docs still say 122/90 (B11); Gate C (448) still 194 short (C3);
  duplicates/conflicting tiers slipped in (A2); source diversity and dated metadata
  below editorial standard (B3); many docs/audits based on 122-bank are stale.
- **Evidence:** commits `06eb185`, `f06d69a`; `content/bank/*.json`;
  `docs/QUESTION_BANK_EXPANSION.md` (partly superseded).

### D-15 · Launch posture: free web first, legal/ops gates before public launch

- **Status:** Accepted · not built.
- **Context:** Launch-readiness investigation (`LAUNCH_READINESS.md`, `LEGAL_PRIVACY.md`,
  `LAUNCH_GAPS.md`) found legal pages/operator identity, backups/restore drill, live
  OAuth, retention cleanup and moderation absent.
- **Decision:** Launch the free PWA/web product first (no payments, no stores); treat
  legal/privacy/cookies/terms pages, account deletion/support, retention/deletion jobs,
  backup schedule + restore drill, live Google OAuth E2E and rate limiting as launch
  gates; hide demo commerce UI in production; defer payments, Capacitor and ads.
- **Rationale:** Avoids store/payment compliance overhead and consumer-claims risk;
  protects the brand promise (no ads, fair play); builds the retention data needed to
  justify monetisation.
- **Alternatives rejected:** paid launch; packaged store launch first; ads-first.
- **Consequences:** Must be completed in A7/A5; until then launch is blocked for a
  public audience even though the app is deployed on Railway.
- **Evidence:** `docs/LAUNCH_READINESS.md`, `docs/LEGAL_PRIVACY.md`,
  `docs/LAUNCH_GAPS.md`, `docs/WEB_VS_NATIVE.md`.

---

## 3. Technical decisions

### D-16 · Dependency-free vanilla frontend + PWA-first; Capacitor later

- **Status:** Shipped.
- **Context:** Saber is a small text/UI game (~180 KB solo app before new content);
  it needs offline play, share links, instant updates and cheap hosting.
- **Decision:** HTML/CSS/vanilla JS with classic scripts, no bundler/npm client deps,
  self-hosted Fraunces fonts, custom DOM morphing; ship as an installable PWA with
  manifest + service worker + icons; if stores/ads/IAP ever justify it, wrap the same
  web code with Capacitor rather than rewriting in an engine or native stack.
- **Rationale:** Smallest maintenance surface, instant deploys, strict CSP, offline
  precache, URL-native sharing, no store fees.
- **Alternatives rejected:** React/Vue; Unity/Godot; React Native/Flutter/native
  rewrite; packaging before retention.
- **Consequences:** Manual state/DOM code in a 157 KB `app.js`; globals; no framework
  tooling; iOS PWA install/push limits; rewarded ads/IAP harder until packaged.
- **Evidence:** `docs/WEB_VS_NATIVE.md`, `package.json`, `public/index.html`,
  `public/app.js`.

### D-17 · Custom Node 22 + PostgreSQL backend on Railway Docker

- **Status:** Shipped; superseded Supabase and SQLite.
- **Context:** The app needed accounts, sync, groups, suggestions and persistence
  without a BaaS dependency; the first iteration used Supabase auth/presets, then a
  custom Node + SQLite layer, then PostgreSQL for Railway production.
- **Decision:** Single Node 22 HTTP server (`src/server.js`) serving static `public/`
  plus `/api/*`; PostgreSQL via `pg` pool with plain SQL migrations
  (`src/migrations/NNN_*.sql`, `schema_migrations`); `pg-mem` in-process fallback for
  local dev/tests; Docker image `node:22-alpine`, non-root, healthcheck; Railway
  Postgres via `DATABASE_URL=${{Postgres.DATABASE_URL}}`; `railway.json` healthcheck +
  restart policy.
- **Rationale:** One runtime dependency, plain auditable SQL, same schema locally/tests/
  production, no BaaS lock-in, same-origin cookies/CSP simplicity, low cost.
- **Alternatives rejected:** Supabase (removed), SQLite (replaced for Railway
  persistence/multi-instance future), Rust auth service, serverless.
- **Consequences:** Own auth/migrations/ops/backups; no RLS; in-process limiter/cache
  per instance; pg-mem only in CI; backups/restore drill absent (A7/B10); single
  replica is required for groups correctness (B8).
- **Evidence:** git `4e5b2e8`, `671bfe1`, `4f37b95`, `a3c225a`, `5dd3640`; `Dockerfile`,
  `railway.json`, `src/db.js`, `docs/DEPLOYMENT.md`, `docs/BACKEND.md`.

### D-18 · Auth security model: OAuth Code + PKCE/state/nonce, hashed HttpOnly sessions

- **Status:** Shipped · mock-tested; live Google credentials pending.
- **Context:** Token-in-JS flows and localStorage JWTs conflict with a strict self-only
  CSP and increase XSS impact; the app already has a same-origin Node server.
- **Decision:** Google OAuth 2.0 Authorization Code flow with PKCE S256, `state` and
  OIDC `nonce` bound to a short-lived HttpOnly transaction cookie; server-side code
  exchange (redirects disabled, 8 s timeout); RS256 ID-token verification against
  Google JWKS (iss/aud/exp/iat/nonce/sub); opaque 256-bit session tokens stored only as
  SHA-256 hashes, delivered as HttpOnly/SameSite=Lax/Secure-on-HTTPS cookies; no tokens
  in JS/localStorage; logout deletes; account delete cascades and clears cookie; JSON
  export.
- **Rationale:** Minimises XSS token theft, no client secret, self-hosted without
  Supabase auth, clear lifecycle for privacy rights.
- **Alternatives rejected:** implicit flow; client-held JWT; Supabase auth; multi-
  provider login at launch.
- **Consequences:** Requires live Google client + redirect URI configuration and a
  live E2E test (A7); PKCE verifier stored plaintext in DB for 10 min; fixed 30-day
  session; `revoked_at` unused; groups carry no account identity.
- **Evidence:** `src/auth.js`, `public/auth.js`, `tests/auth.test.js`,
  `tests/backend.test.js`, `docs/BACKEND.md`.

### D-19 · Sync: local-first full POST with deterministic merge

- **Status:** Shipped (known repair/replay bugs → A6).
- **Context:** Offline-first play and optional sign-in need conflict resolution without
  running a sync server or CRDT stack; players must never lose progress.
- **Decision:** Client keeps localStorage authoritative, debounces saves, and POSTs a
  ≤64 KB full payload (`settings`, `dailyResults` ≤400, `runs` ≤400, `presets` ≤50,
  `tournaments` ≤50, tombstones) on boot/sign-in/online/save; server validates with
  strict caps and merges in one transaction: settings LWW by `clientUpdatedAt`; daily
  higher score wins, tie by timestamp, latest non-null `fun`, repair from winner; runs
  idempotent by `clientId` with only later `fun` updates; presets/tournaments
  unconditional upsert + deletes. Client stores a one-time `saber.v1.premerge` backup.
- **Rationale:** Deterministic, easy to test, idempotent for repeated pushes; keeps
  server schema small; no delta/CRDT complexity.
- **Alternatives rejected:** CRDT/event log; whole-blob LWW; delta sync; cloud-only.
- **Consequences:** No durable outbox (failed/offline sync retried only on next
  save/online); presets/tournaments overwrite rather than merge; daily keeps best
  score only; client `recomputeProgress` drops repaired streaks on next merge;
  date-only daily key lets a second preset overwrite the day. A6 + tests.
- **Evidence:** `src/sync.js`, `public/app.js` sync functions, `tests/backend.test.js`,
  `docs/BACKEND.md`.

### D-20 · Groups: polling, Postgres whole-room state, server-authoritative

- **Status:** Shipped; hardening pending.
- **Context:** Live rooms need to work through Tailscale/proxies with minimal
  infrastructure and no client trust for scoring.
- **Decision:** Client polls `GET /api/groups/:code?pid=` every 1.5 s (overlap guard,
  abort timeout, `updatedAt` guard, signature-based skip); server owns room state in
  `groups.state_json` with 12 h TTL and in-process Map cache, writes snapshots to
  `group_matches`; scoring uses `public/logic.js` + `public/questions.js`; secrets
  split into bearer `playerId` and public `pubId`.
- **Rationale:** Simple, proxy-friendly, no WebSocket server; reuses pure logic and
  hides unrevealed answers; state survives restarts (12 h TTL).
- **Alternatives rejected:** WebSockets/push; client-scored rooms; in-memory-only
  rooms (replaced by Postgres persistence).
- **Consequences:** Poll latency and write amplification; cache-first Map + whole-state
  upsert only safe on a single replica (README/DEPLOYMENT multi-replica claim needs
  correction); no rate/origin limits, kick/transfer/chat/report; only 3 kinds/2 presets;
  match snapshots retained indefinitely. Actions A7, B8, B11.
- **Evidence:** `src/groups.js`, `public/groups.js`, `tests/groups.test.js`,
  `docs/BACKEND.md`, audit.

### D-21 · PWA offline shell, manual update flow, self-hosted brand assets

- **Status:** Shipped.
- **Context:** A daily habit app should open instantly, work offline for solo play, and
  update without surprising players mid-round.
- **Decision:** Service worker v11 precaches 24 shell files; navigation network-first
  with cached `index.html` fallback; static assets stale-while-revalidate keyed without
  query; `/api/health` offline JSON; other APIs network-only; no auto `skipWaiting` —
  an unobtrusive update card (hidden during play/groups/modals, 12 h snooze, reload on
  accept) controls activation; install pill/iOS hint/offline pill; self-hosted Fraunces
  fonts; VectorCraft-designed logo exported to favicon/PWA icon set via build script.
- **Rationale:** Fast repeat visits, offline solo play, user-controlled updates,
  zero third-party asset/CDN requests (CSP self-only), consistent brand.
- **Alternatives rejected:** CDN fonts/icons; auto-reload on deploy; network-only app.
- **Consequences:** Single cached English shell/head (A8); cache-version bump required
  with shell changes; offline auth/sync/groups unavailable by design; manifest static
  `lang:"en"`.
- **Evidence:** `public/sw.js`, `public/pwa.js`, `public/manifest.webmanifest`,
  `scripts/build-icons.js`, `docs/PWA.md`, `tests/pwa.test.js`.

### D-22 · Security, CSP, privacy and logging posture

- **Status:** Shipped; gaps → A7.
- **Context:** Small team, no WAF; users expect privacy-light behaviour and EU/Spain
  compliance; tokens/bodies/query strings must not leak into logs.
- **Decision:** Strict self-only CSP (`connect-src 'self'`, no third-party scripts,
  inline style allowed for dynamic style attributes); security headers; HSTS on HTTPS;
  gzip; `no-store` APIs; GET-only static serving limited to `public/` with traversal
  guards; body caps; origin checks on auth/sync/suggestions writes; structured JSON
  logs with method/path/status/duration/request-id only; request/header timeouts;
  graceful shutdown; minimal cookies (auth only), no analytics/ad SDK, no consent
  banner needed today; pathname-only logs.
- **Rationale:** Strong default protection with zero security dependencies; keeps
  privacy surface small and audit-friendly.
- **Alternatives rejected:** nonce/hash-only CSP (inline style needed), third-party
  scripts/analytics before consent/legal, shared external limiter at PoC stage.
- **Consequences:** `style-src 'unsafe-inline'`; Google avatar hotlink; suggestions
  limiter in-memory and trusts first `X-Forwarded-For`; no limits on auth/sync/groups;
  groups lack origin checks; legal pages/retention/DPA/backups still missing (A7).
- **Evidence:** `src/server.js:151-193`, `tests/production.test.js`,
  `docs/LEGAL_PRIVACY.md`.

### D-23 · SEO: runtime SITE_URL injection and server-rendered Spanish head

- **Status:** Shipped; static fallback drift → A8/B11.
- **Context:** Share links and organic discovery matter for a web daily game; the PWA
  shell alone is JS-rendered, and deployment origins change between Railway URL and a
  future custom domain.
- **Decision:** `src/server.js` + `src/seo.js` inject canonical/OG/Twitter/JSON-LD at
  runtime from `SITE_URL`; `/` and `/index.html` swap to Spanish metadata for
  `?lang=es` with self-canonical and hreflang `en/es/x-default`; robots.txt and
  sitemap.xml generated from `SITE_URL`; `assets/og-image.svg` → PNG via build script;
  static fallbacks in `public/` for crawlers/other hosts.
- **Rationale:** One deployment works on Railway URL or custom domain without rebuild;
  Spanish pages index without JS; no server-side rendering framework.
- **Alternatives rejected:** static-only metadata; separate `/es/` site; prerender
  framework.
- **Consequences:** Static fallbacks still use placeholder `https://saber.up.railway.app`
  and stale 4·2·2 FAQ; `LAST_MOD` fixed; `?lang` query URLs rather than path prefixes;
  OG/SEO tests must stay in sync with copy (A8/B11).
- **Evidence:** `src/seo.js`, `public/index.html`, `scripts/build-seo.js`,
  `scripts/build-og.js`, `tests/seo.test.js`, `docs/SEO.md`.

### D-24 · Pure shared logic, deterministic content build, zero-dep test suite in CI

- **Status:** Shipped; CI hardening → B10.
- **Context:** Scoring and content are the product's trust core; client and server must
  agree exactly, and content changes must be reproducible/reviewable.
- **Decision:** `public/logic.js` is a pure UMD-style module used by browser, Node
  server groups, and tests; `content/bank` JSON is compiled deterministically to
  `public/questions.js|json` (`--check` fails stale output); generator/validator/
  promote/rework scripts are zero-dependency Node; 11 Node test suites + syntax check
  run via `npm test`; GitHub Actions runs `npm test`, `questions:validate --strict`
  and `questions:rework --check --strict` on Node 22; backend tests run against `pg-mem`.
- **Rationale:** One source of scoring truth prevents drift; deterministic builds make
  content diffs reviewable; no test framework dependency keeps CI fast; strict content
  gates catch schema/balance regressions.
- **Alternatives rejected:** duplicated server/client scoring; hand-edited runtime;
  Jest/vitest stack; DB-dependent CI.
- **Consequences:** No real-Postgres, browser E2E, accessibility or rotation-simulation
  gates yet; tests do not catch facts/asOf/duplicates across legacy items/matcher
  golden cases; rework targets default to current counts (B10, A2, A3).
- **Evidence:** `package.json` scripts, `.github/workflows/ci.yml`, `public/logic.js`,
  `scripts/questions/*`, `tests/*.test.js`.

---

## 4. Superseded / amended decisions and doc drift

```mermaid
flowchart LR
  subgraph Backend["Backend evolution"]
    B0["Static PoC + localStorage"] --> B1["Supabase auth & schema<br/>commits 2012a00–3d41d63"]
    B1 --> B2["Custom Node + SQLite<br/>commits 671bfe1, 0e51af6"]
    B2 --> B3["Node 22 + PostgreSQL pg on Railway<br/>current — commits 4f37b95, a3c225a, 5dd3640"]
  end

  subgraph Money["Monetisation direction"]
    M0["ADS_ASSESSMENT<br/>rewarded + result banner first"] -.->|"superseded"| M1["MONETIZATION_INVESTIGATION<br/>ad-free first; Fair Play + archive unlock"]
    M1 --> M2["Demo shop + ?ads mock<br/>hide before launch (A5)"]
  end

  subgraph Rotation["Daily rotation"]
    R0["Date-seeded shuffle over live bank<br/>current"] -.->|"proposed, not built"| R1["Frozen 60–90 day manifests<br/>+ 14/28-day cooldown"]
  end

  subgraph Crowd["Crowd statistics"]
    C0["Client-side simulated Dive Log<br/>current, partially labelled"] -.->|"proposed, not built"| C1["Anonymous aggregate-on-write<br/>PostgreSQL counters + k-thresholds"]
  end
```

| Area | Earlier position | Current position (this record) | Why changed |
|---|---|---|---|
| Backend provider | Supabase auth/presets (`feat/supabase-auth`) | Custom Node + SQLite, then PostgreSQL on Railway | Own auth/data with same-origin cookies + strict CSP; Railway Postgres persistence needed |
| Monetisation | `ADS_ASSESSMENT.md`: rewarded video + result banner first, remove-ads | `MONETIZATION_INVESTIGATION.md`: no banner first; Fair Play €12.99 + archive €3.99; defer Club/ads | Banner earns ~€0.66/1,000 result screens at base; contradicts "no ads" brand; one-time buyer preference |
| Daily rotation | Date-seeded shuffle over live bank | Proposal: frozen manifests + 14/28-day cooldown + legacy map | Repeats (960 ≤7-day Classic pairs), mutable history, 101 unused items |
| Crowd stats | Simulated Dive Log (1,500 fake players) | Keep simulation with honest labels until aggregate-on-write real stats ship | Simulated percentiles cannot be passed off as real; need privacy-safe plan |
| Bank size | 122 (or 90) prompts / 3 kinds in older docs | 254 items across six kinds and 13 categories | Commits `06eb185`, `f06d69a`; older audits and README counts are stale (B11) |
| Groups scaling | README/DEPLOYMENT imply replicas share Postgres state safely | Single-replica safe; multi-replica needs DB locking/refactor | Cache-first Map + whole-`state_json` upsert clobbers across replicas |
| Ad-free claim | "no ads" copy + README "layout-only mock" | Default has no ad network, but hints/repair show simulated rewarded-ad modals and a priced demo shop | Reality contradicts copy; gate/remove before launch (A5) |
| Launch readiness | PoC deployed and playable | Not public-launch-ready until A7 legal/ops + P0 trust fixes | `LAUNCH_READINESS.md` findings remain valid; current review adds answer/scoring bugs |

**Documentation drift to fix (B11):** README/FEATURE_EXPANSION/PLAN/PWA/content
README/tests still quote 122/90 prompts or 3-kind pipeline; `QUESTION_BANK_EXPANSION.md`
and `DAILY_ROTATION.md` section 1 predate the 254-item bank; `seo.js`/`index.html` FAQ
still describes 4·2·2 only; placeholder origin `saber.up.railway.app` differs from the
live Railway URL; `.env.example` mentions `.env` which the server does not load;
`ANSWER_UNITS.md` says 19 convertible + 5 count (actual 23 + 12 of 35).

---

## 5. Open decisions

| # | Decision needed | Options / dependency | Owner | Target |
|---|---|---|---|---|
| O-1 | Daily rotation parameters | 14 vs 28-day cooldown; Classic includes all six kinds vs explicitly 3; category dailies practice-only vs priority; scoring/short-round rule; frozen `schedule-v1` + legacy map | PROD + ED + FE | Before B1 |
| O-2 | Real crowd stats rollout | `K_min` 20 vs 50, percentile thresholds, retention, legal sign-off, wait for real vs keep simulated labels | PROD + BE | C2 |
| O-3 | Legal/ops specifics | Operator identity, retention periods (`group_matches` 30/90 d, suggestions, inactive accounts, backups, logs), Railway DPA/region, age policy, counsel review | PROD + QA/OPS | A7 |
| O-4 | Payments provider & timing | MoR (Paddle/Lemon Squeezy) vs Stripe+tax; sign-in required to buy vs guest restore; archive unlock vs Fair Play; Club later | PROD + BE | C1 (after retention gate) |
| O-5 | Brand/domain/email | Trademark clearance for "Saber", custom domain, email aliases/SPF/DKIM/DMARC, canonical SITE_URL/OG/OAuth redirect | PROD | C5 |
| O-6 | Analytics & error monitoring | Cookieless aggregate vs consent-gated analytics; EU error tracking; KPI taxonomy | PROD + QA/OPS | B9 |
| O-7 | Groups evolution | Shared limiter/cache with DB locking vs enforce single replica; WebSockets/push vs polling; accounts/host transfer/kick/report/chat; new kinds in rooms; match retention | BE + FE | B8/C4 |
| O-8 | Content bar | Gate C 448 items; named human reviewer vs two-person sign-off; required `factKey`/`reviewAfter`/`asOf`; source-diversity caps; promoted-seed workflow | ED + QA | B3/C3 |
| O-9 | Accessibility target | EAA statement, axe/Lighthouse thresholds, keyboard/screen-reader acceptance | FE | B6 |
| O-10 | Packaging decision | Stay PWA-only vs Capacitor when stores/rewarded ads/IAP pay back (~9–18k DAU) | PROD | C5 |

---

## 6. How this record is maintained

- Any decision that changes product behaviour, data model, security, pricing or
  architecture gets a new `D-nn` entry or amends an existing one with a date and
  rationale; superseded entries stay visible in §4 rather than being deleted.
- Investigation docs (`MONETIZATION_INVESTIGATION.md`, `DAILY_ROTATION.md`,
  `CROWD_STATS.md`, `LAUNCH_READINESS.md`) remain the detailed evidence; this record
  holds the actual decision and its status.
- When an open decision is made, move it from §5 into §2/§3 with code/doc evidence, and
  link the implementing PR/commit. Counts and claims in this record were verified
  against the repo at `f06d69a`; update them when code changes.
