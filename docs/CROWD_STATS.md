# Saber — real crowd percentiles and answer distributions (PostgreSQL plan)

Status: **investigation + design plan**, 2026-12-31. Launch simulation updated
2026-12-31 (see §1); no real crowd backend/API/tables yet. Complements
[`BACKEND.md`](BACKEND.md), [`DAILY_ROTATION.md`](DAILY_ROTATION.md) and
[`LEGAL_PRIVACY.md`](LEGAL_PRIVACY.md).

---

## 1. Current state (verified in code)

- **Dive Log is 100% simulated client-side (launch simulation).**
  `renderDiveLog()` in `public/app.js` calls `L.resolveCrowd(mix, seed)`.
  `public/logic.js` deterministically draws a daily player count around 1,000
  (850–1,150) from the `date:preset:category:blitz` seed and simulates answers
  from each prompt's curated difficulty (1–3) and rarity tiers (weights
  26/11/4/1), producing realistic score curves, percentiles, per-prompt answer
  frequencies and "you outscored X% of N simulated players" copy. Runtime items
  now carry `difficulty` for this. `resolveCrowd()` is the threshold seam: it
  accepts a live aggregate snapshot (`players`, `scoreCounts`, `prompts`) and
  switches to `source:"live"` only at `CROWD_LIVE_MIN_PLAYERS = 50`; below that
  or on an incomplete snapshot it falls back to the clearly labelled simulated
  crowd and never blends simulated players into live percentages. No real
  backend/API/tables exist yet, and the simulation never affects user scoring.
- **What exists in PostgreSQL that could be aggregated:**
  - `daily_results` — one row per **signed-in** user/date with score, max,
    marks, items, `answers_json` (includes raw typed rarity text and numeric
    guesses), fun, repair. Only created when the user signs in and syncs, and
    it is merged/overwritten by sync rules (higher score wins) — **not a
    reliable, unbiased or anonymous crowd sample**. Only syncing signed-in
    players are represented (a small, biased minority), and every row is
    account-linked personal data.
  - `runs` — compact run metadata/scores only for signed-in users; no
    per-prompt answers.
  - `question_suggestions` — free-text suggestions tied to a prompt, not
    statistics.
  - `groups` / `group_matches` — live room sessions (Classic/Naming only,
    random mixes, per-question answers with names) — not the shared daily mix
    and not anonymous.
- **No crowd API, tables, rate limiting, submission queue, live/simulated
  state, or sample thresholds exist.** `src/server.js` has no `/api/crowd*`
  route; schema is still only `001_init.sql`.
- **Existing backend guarantees to preserve:** anonymous/guest play works
  without cookies; server logs never include body/query/IP; strict self-only
  CSP; PostgreSQL via `pg` with idempotent migrations; pg-mem tests.

---

## 2. Product requirements and definitions

**What the Dive Log should show for a completed daily run:**

1. **Overall percentile:** "You scored higher than X% of players today"
   (or "of N players who finished this mix"), computed from the real score
   distribution for **date + preset (+ category)**.
2. **Score distribution:** histogram in 5-point buckets (0–4, 5–9, … 36–40)
   with counts/shares and the player's bucket highlighted.
3. **Per-prompt stats:** for each of the 8 prompts:
   - mc: % correct, and option distribution (share who chose each option,
     including "no answer"/timeout).
   - multi: % exact set correct (and optionally per-option marginal shares).
   - numeric / magnitude / sizing: % answered, % within 2× (and/or scoring
     band distribution 0–5 points, closeness band).
   - rarity: % who answered/matched, share for the player's matched answer,
     top answers with frequencies by canonical answer, and an "other/unmatched"
     bucket; no raw user text ever stored or shown.
4. **Honesty about sample state:** display live vs simulated vs "not enough
   players yet" states; always show the real base (`N players`) when live;
   keep the existing simulated fallback until `N` reaches the threshold, and
   label it clearly. Never mix simulated players into live percentages.

**Population rules (define once, test them):**

- Eligible: **completed daily runs only** — mode `daily`, built-in preset
  `classic`/`full`/`general`/`naming` (decide whether category-scoped daily is
  included; recommend only `category = 'all'` at launch to avoid tiny cells),
  answering at least the daily mix prompts (timeouts/skips count as answered
  with 0 points, so a finished round has 8 result slots). Exclude practice,
  Blitz, archive, challenge, tournament, game modes and live groups.
- **One submission per completed daily per device**: client sends once per
  completion and remembers a local "submitted" marker per date/preset/category
  in its existing local state (no new identity; see privacy); server also
  de-duplicates by a random per-submission nonce (below). Replays/archive
  never submit.
- **Date/preset/category key:** exact daily mix identity; because the daily
  mix must be immutable (`DAILY_ROTATION.md`), all future stats rows stay
  valid. Server validates prompt ids/order against the frozen daily manifest
  (or deterministic daily mix) before accepting.
- **Scale:** minimum sample thresholds — propose:
  - `K_min = 20` total responses to show anything live (avoid re-identification
    and noisy claims);
  - `K_percentile = 50` to show percentile/score histogram (100 preferred for
    stable extremes);
  - per-answer bucket suppression: do **not** return counts below `K_bucket = 5`
    for a specific answer/option; fold into "other" or omit; round shares for
    small buckets (`<1%`, `1%`, 5.2%) like `formatShare`; never show raw text.
  Make thresholds config constants, documented in API response (`minPlayers`,
  `minBucket`). If `total < K_min`, return `{ state: "insufficient", players:
  total? omit or round }` without distributions → client shows simulated
  clearly or "Play today to unlock stats; N more players needed".
- **Percentiles:** match existing semantics: percentage of the eligible
  population scoring **strictly lower** than the player's score, floored to an
  integer (`floor(100 * count_below / N)`); document ties (players with same
  score not counted as lower); use server-side computed `score` histogram;
  client can compute percentile from returned histogram so no per-score
  endpoints are needed. Always show N alongside.

---

## 3. Chosen architecture: anonymous aggregate-on-write (no raw submissions)

**Why not aggregate from `daily_results`?** Only signed-in users, merge rules
can overwrite answers/scores, raw free text stored, account linkage makes
aggregates personal-data adjacent, and it excludes the majority guest players.
**Why not log every submission in a raw table?** More PII risk (IPs, text,
timestamps), harder retention, unnecessary for aggregate displays. Aggregate at
write inside one transaction; store only counters.

### 3.1 New tables (`src/migrations/002_crowd_stats.sql`)

Use normalized counter tables for atomic Postgres upserts (avoids JSONB
read-modify-write races and makes SQL aggregation/k-anonymity easy):

```sql
-- One row per (date, preset, category, prompt, outcome key) answer counter.
CREATE TABLE crowd_answer_counts (
  day          TEXT NOT NULL CHECK (length(day) = 10),          -- YYYY-MM-DD local daily key
  preset       TEXT NOT NULL CHECK (preset IN ('classic','full','general','naming')),
  category     TEXT NOT NULL DEFAULT 'all' CHECK (length(category) BETWEEN 1 AND 24),
  prompt_id    TEXT NOT NULL CHECK (length(prompt_id) BETWEEN 1 AND 40),
  kind         TEXT NOT NULL CHECK (kind IN ('mc','multi','numeric','magnitude','sizing','rarity')),
  answer_key   TEXT NOT NULL CHECK (length(answer_key) BETWEEN 1 AND 40),
  answer_count INTEGER NOT NULL DEFAULT 0 CHECK (answer_count >= 0),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (day, preset, category, prompt_id, answer_key)
);

-- One row per (date, preset, category, prompt) totals: answered/points stats.
CREATE TABLE crowd_prompt_totals (
  day           TEXT NOT NULL,
  preset        TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'all',
  prompt_id     TEXT NOT NULL,
  kind          TEXT NOT NULL,
  answered      INTEGER NOT NULL DEFAULT 0 CHECK (answered >= 0),   -- non-skip/non-timeout
  correct       INTEGER NOT NULL DEFAULT 0 CHECK (correct >= 0),    -- mc/multi exact / rarity matched? keep semantics per kind
  within2x      INTEGER NOT NULL DEFAULT 0 CHECK (within2x >= 0),   -- estimate kinds within factor 2
  points_sum    INTEGER NOT NULL DEFAULT 0 CHECK (points_sum >= 0), -- optional avg score per prompt
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (day, preset, category, prompt_id)
);

-- Score histogram: at most 41 rows per (day, preset, category).
CREATE TABLE crowd_score_counts (
  day          TEXT NOT NULL,
  preset       TEXT NOT NULL,
  category     TEXT NOT NULL DEFAULT 'all',
  score        SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 40),
  players      INTEGER NOT NULL DEFAULT 0 CHECK (players >= 0),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (day, preset, category, score)
);

-- Daily totals & sample state (one row per day/preset/category).
CREATE TABLE crowd_daily_totals (
  day        TEXT NOT NULL,
  preset     TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT 'all',
  responses  INTEGER NOT NULL DEFAULT 0 CHECK (responses >= 0),
  completed  INTEGER NOT NULL DEFAULT 0 CHECK (completed >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day, preset, category)
);

-- Short-lived anti-abuse idempotency: hash of a random per-submission nonce.
-- Not linked to user/account/device/IP; deleted after 48 h.
CREATE TABLE crowd_submission_nonces (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);
CREATE INDEX crowd_submission_nonces_expires_idx ON crowd_submission_nonces (expires_at);
```

- No FK/user id/ip/device column anywhere in the crowd schema. Add a schema
  comment + test that these tables contain none of `user`, `email`, `ip`,
  `device`, `session`, or raw text columns.
- Answer-key encoding (server-generated canonical keys, bounded length):
  - `mc`: `opt:0`…`opt:3`, plus `skip` for timeout/no answer.
  - `multi`: exact selection set key e.g. `set:0,2` (sorted option indexes,
    max 16 combos), plus per-option? Optionally also maintain marginal
    `opt:0`…`opt:3` counts separately if UI wants per-option shares; simplest
    v1: exact set + `skip`.
  - `rarity`: `ans:<answer array index>` for matched canonical answer,
    `unmatched` for typed-but-not-in-list (count only, never text), `skip` for
    no answer.
  - `numeric` / `magnitude` / `sizing`: `band:5`…`band:0` (scoring band/points)
    plus `ratio:<bucket>` for a log-ratio closeness histogram (e.g. buckets:
    within 1.15×, 1.5×, 2.5×, 5×, 10×, >10×, over/under, skip). Server
    computes points/band from the guess so band and total score are
    authoritative.
- Indexes: primary keys cover `(day, preset, category, prompt_id)` lookups;
  add `CREATE INDEX crowd_answer_counts_day_idx ON crowd_answer_counts(day, preset, category);`
  if querying by day; `crowd_score_counts` PK covers histogram; retention job
  deletes expired nonces (`cleanupExpired` style).

### 3.2 Write path & payload contract

**Endpoint:** `POST /api/crowd/daily` (same-origin only; `Content-Type:
application/json`; body cap **8 KB**; reject non-POST; origin check like
`/api/sync`; CSRF not relevant to anonymous aggregate but same-origin check
prevents cross-site noise).

Request (client sends after `finishRun()` for a completed daily; retries queue
in memory/local state until 2xx; offline can defer):

```json
{
  "date": "2027-01-15",
  "preset": "classic",
  "category": "all",
  "nonce": "base64url-128-bit-random-per-submission",
  "answers": [
    { "id": "mc-42", "kind": "mc", "choice": 2 },
    { "id": "mag-10", "kind": "mag", "guess": 384400, "unitId": "km" },
    { "id": "rar-04", "kind": "rarity", "answerIndex": 3 },
    { "id": "rar-07", "kind": "rarity", "matched": null, "text": "not sent" },
    { "id": "mc-23", "kind": "mc", "timeout": true }
  ]
}
```

- **No free text is uploaded.** For rarity, the client already runs
  `matchRarity()` locally; it sends only the matched canonical `answerIndex`
  (or `matched: null`) — never the typed string. If you prefer server-side
  matching to prevent spoofed indexes, send typed text in the request but the
  server must discard it immediately after matching and never persist/log it;
  v1 recommends no-text upload.
- For mc/multi/rarity server validates ids/order/kinds against the server's
  daily mix for `(date, preset, category)` (`L.dailyPresetMix` + frozen manifest
  once rotation plan lands), validates indexes/ranges, and recomputes points
  with `public/logic.js` (same as groups authoritative scoring).
- For magnitude/numeric/sizing server calls
  `L.resolveMagnitudeGuess`/unit conversion/scoring to compute points; raw
  `guess` is used in memory for scoring/bucket then **discarded** (not
  persisted, not logged). (If strict data minimisation on the wire is wanted,
  later versions can send a pre-bucketed score band + signed consistency, but
  server-authoritative validity is simpler/safer for launch.)
- Server computes total score (0–40; reject if mix length ≠ 8 or score out of
  range), then in one PostgreSQL transaction:
  1. `DELETE FROM crowd_submission_nonces WHERE expires_at <= now` (opportunistic
     cleanup) and `INSERT ... ON CONFLICT DO NOTHING` the nonce hash
     (`sha256(nonce)`); if conflict → return `200 { ok:true, deduped:true }`
     without incrementing (idempotent retry).
  2. Upsert per-answer counts, per-prompt totals, score count, daily totals
     (`INSERT ... ON CONFLICT (...) DO UPDATE SET count = table.count + EXCLUDED.count`).
  3. Commit. Return `201 { ok:true }`.
- **Date window validation:** accept `date` within `[UTC today − 2 days, UTC
  today + 1 day]` to cover all local timezones (daily date key is the
  player's local date), and reject future/past outside window. Normalize
  preset/category whitelist (built-in presets; category `all` or known
  category id; if category-scoped daily isn't enabled for stats, reject).
- **Abuse/rate limits:** per-instance/IP rate limiter (e.g. 20 submissions /
  10 min per IP in memory, same limitation as suggestions — move to shared
  Postgres/Redis token bucket if scaling replicas); body cap 8 KB; answer
  array exactly 8; nonce required 16–64 chars; reject duplicate prompt ids;
  optionally verify score <= 40; log only method/path/status (never body/IP);
  monitor daily totals for impossible spikes; a bot can still submit plausible
  runs (no identity by design) — accept as best-effort with caps, or require
  an account session for signed-in weighting later (not for v1 privacy).
- **No cookies/localStorage identifier added** for crowd stats. To ensure one
  submission per daily on honest clients, reuse existing local state
  (`saber.v1` flag per date/preset/category/nonce). Retrying offline is
  optional; if stored in `localStorage`, add to cookie policy inventory.

### 3.3 Read path & API

`GET /api/crowd/daily?date=YYYY-MM-DD&preset=classic&category=all`

Response (only aggregated rows; `Cache-Control: public, max-age=60,
stale-while-revalidate=300`, ETag; `no-store` is not needed for anonymous
aggregates but can be used if preferred):

```json
{
  "ok": true,
  "date": "2027-01-15",
  "preset": "classic",
  "category": "all",
  "state": "live",              // live | insufficient | unsupported
  "minPlayers": 20,
  "minBucket": 5,
  "players": 317,
  "scoreCounts": [ { "score": 12, "count": 4 } ],
  "prompts": [
    {
      "id": "mc-42",
      "kind": "mc",
      "answered": 301,
      "correctPct": 62,
      "distribution": [ { "key": "opt:0", "share": 18.2 }, { "key": "opt:2", "share": 62.1 } ]
    },
    {
      "id": "rar-04",
      "kind": "rarity",
      "answered": 280,
      "matchedPct": 91,
      "distribution": [ { "key": "ans:3", "share": 24.5 }, { "key": "unmatched", "share": 8.6 } ]
    }
  ]
}
```

Rules:

- If `responses < 20` (or `< minPlayers`), return `state:"insufficient"` with
  only `minPlayers` (no counts/shares that could help single out; optionally
  return a coarse "N < 20" bucket or exact N only if policy agrees — simplest:
  omit N).
- Round shares to 1 decimal / percentages to integers; suppress any answer
  bucket with count `< minBucket` by folding into `other` (or omitting);
  never return counts per answer if below threshold. `players` returned only
  when ≥ `minPlayers`.
- Query is simple SQL: read `crowd_daily_totals`, `crowd_score_counts`,
  `crowd_prompt_totals`, and `crowd_answer_counts` for the key; compute
  shares in Node with threshold logic; optionally maintain a materialized
  `crowd_daily_snapshots(day,preset,category,json)` row updated on write/first
  read to make GET a single-row lookup and keep response stable/cacheable.
  At 8 prompts × ~10 answer keys + 41 scores ≈ ~120 rows per day/preset,
  Postgres is more than enough; prune/rollup after N months if desired.
- **Server-side mix validation / rotation dependency:** the server computes the
  daily mix from its compiled bank today; if bank changes later, the mix
  changes (`DAILY_ROTATION.md` finding). Implement crowd stats together with
  immutable daily manifests (or store the accepted prompt-id list at first
  submission per day key) so historical stats always map to the displayed
  prompts.
- **Feature flag / config:** add `crowd: true` to `/api/health.features`
  and/or `/api/config`; client falls back to `simulateDive` when route
  returns 404/offline/insufficient, with copy states:
  - `live`: "Based on 317 players today" / "Basado en 317 jugadores hoy";
  - `insufficient`: "Live crowd unlocks at 20 players — showing the simulated
    demo" or "Check back later";
  - offline/error: simulated (clearly labelled).
- **UI changes needed later (not now):** `renderDiveLog()` becomes async/derived
  from fetched aggregate; compute percentile from returned `scoreCounts`
  using `count_below`; render live answer distributions per kind; keep
  `formatShare` `<1%` behaviour; translations EN/ES; show sample size and
  "actualizado" timestamp; add a link "How crowd stats work / privacy" to
  cookie/privacy page; remove "(simulated)" copy only when live data is shown.

---

## 4. Privacy and compliance analysis

### 4.1 Why this design is anonymous by construction

- No account id, Google id, email, IP, cookie, advertising id, device id,
  session, user agent, exact timestamp or persistent random id is stored for
  crowd stats. The nonce is random **per submission**, stored only as SHA-256
  for ≤48 h solely for retry idempotency; it is not derived from anything and
  deleted automatically (add cleanup job + test).
- No raw typed answers/free text stored or returned; only canonical indexes
  and point/ratio buckets.
- k-anonymity thresholds (`K_min=20`, `K_bucket=5`) prevent small-cell
  re-identification; aggregate rows have no linkage to other tables, and code
  must never join them with `users`/`daily_results`/`groups`.
- Answering a daily once and submitting an aggregate cannot single out a user;
  groups of <20 are suppressed.

**Legal view (to confirm with counsel):** properly aggregated, irreversibly
anonymous gameplay counters are not personal data under GDPR Recital 26 once
collected (transient IP in transit for rate limiting/HTTP is processed under
legitimate interest for security; do not persist it; host proxy logs remain
governed by the hosting DPA/retention). Even so:
- disclose the feature plainly in the privacy policy ("we count anonymised
  scores and answers for today's daily to show crowd results; no account,
  device identifier or typed answer text is stored") and cookie policy (no
  new cookies/local storage besides the existing local state submission flag;
  if offline queue uses new localStorage key, document it);
- a one-time in-product sentence near Dive Log / Privacy link satisfies
  transparency; no consent banner is needed for anonymous counters if the
  anonymity holds — **do not** add any identifier "just for dedupe" without
  redoing the legal analysis and adding consent basis/DPIA;
- if you later add per-language/country breakdowns, device IDs, signed-in
  weighting, raw answer retention, or group-session aggregation, re-run the
  privacy review: those can make data personal/pseudonymous.
- **Don't aggregate from existing `daily_results` PII** into crowd stats; if you
  ever want to, it needs notice/legal basis update and de-identification
  BEFORE aggregation.
- **No DPIA likely needed** for anonymous aggregate counters, but include it
  in the DPIA screening record alongside groups/suggestions (`LEGAL_PRIVACY.md`).

### 4.2 Related privacy fixes outside this feature (recommended)

- Existing `daily_results.answers_json` keeps typed rarity text/guesses for
  signed-in users; keep under contract/export/deletion, disclose retention.
- `group_matches` persists display names/answers indefinitely — set retention
  or pseudonymise (`LEGAL_PRIVACY.md` §4).
- `question_suggestions` free text survives account deletion as `user_id NULL`
  — decide/delete/retain transparently.
- Never log request bodies/IPs for `/api/crowd/daily`; add a production test
  asserting JSON logs contain no `answers`/`nonce`/IP and DB schema has no PII
  columns.

### 4.3 Integrity and fairness

- Anonymity means no reliable sybil resistance. Mitigations: nonce idempotency,
  IP rate limit (ephemeral), body/schema validation, server recomputation of
  score from the daily mix, date window, one submission per device via local
  state, anomaly alerts (e.g. >10× day-over-day volume), optional CAPTCHA on
  abuse patterns (not planned — would add PII/third-party). Treat crowd stats
  as fun/directional, not prize-bearing; never use them for money/rankings
  without stronger auth.
- If spam becomes a problem, prefer signed-in-only weighting/flag or
  server-issued daily token bound to no identity rather than adding trackers.

---

## 5. Rollout plan (implementation checklist)

1. **Migration** `002_crowd_stats.sql` + db wrapper compatibility (pg-mem
   supports `ON CONFLICT DO UPDATE`/`CREATE TABLE IF NOT EXISTS`; test both
   Postgres syntax and pg-mem).
2. **Service module** `src/crowd.js`: pure helpers (validate payload, compute
   answer keys/outcomes from mix + answers, build API response with thresholds)
   + Postgres store (transactional increment, nonce dedupe/cleanup, read
   snapshot); reuse `public/logic.js` for scoring/mix. Mount routes in
   `src/server.js` (`POST/GET /api/crowd/daily`), add body cap/rate limit,
   features flag; add periodic nonce cleanup (startup + sweep or on write).
3. **Tests** (`tests/crowd.test.js` + extend production tests): schema has no
   PII columns; invalid date/preset/category/answers rejected; mix validation
   for all kinds; unit conversions; score recomputation matches client; one
   submission increments once; duplicate nonce idempotent; concurrent upserts
   atomic; GET threshold states (<20, ≥20, bucket suppression); no raw text in
   DB payload/response; logs contain no body/IP; pg-mem integration; rate-limit
   behavior; migration idempotency; API size cap.
4. **Client submission** (later PR): after `finishRun()` daily, build
   canonical answer payload (mc choice, multi selected, rarity matched index,
   numeric/mag guess+unit, sizing value/timeout), POST with random nonce, retry
   once on failure, guard per date/preset/category; never block result view;
   works signed-out; no send for archive/challenge/practice/groups; privacy
   copy/translation.
5. **Client display** (later PR): fetch `GET /api/crowd/daily` for result's
   date/preset/category; live/insufficient/simulated states; percentile from
   histogram; per-prompt live shares; N display; sample thresholds copy; tests
   with mocked aggregate; SW/API network-only already excludes crowed route
   from cache (SW only intercepts `/api/health`, other APIs network-only);
   `?lang` ES/EN parity.
6. **Ops:** monitoring queries (`SELECT day,preset,category,responses FROM
   crowd_daily_totals ORDER BY day DESC LIMIT…`), alert on growth anomaly,
   backup includes aggregates (small), retention/cleanup for nonces, load test
   (e.g. 100 submissions/s burst) and query latency; feature flag to disable
   client submission if needed.
7. **Dependencies:** agree on immutable daily mix manifest (`DAILY_ROTATION.md`)
   before public launch of live stats, otherwise historical distributions will
   drift when the question bank changes; implement min sample thresholds in
   shared constants and copy; test in staging with seeded synthetic rows
   (clearly not production data).

### Open decisions (confirm before coding)

- `K_min` 20 vs 50 and `K_percentile` 50 vs 100; whether `general`/`naming`
  daily stats get equal visibility (their smaller pools mean more repeats but
  same crowd logic); category-scoped daily stats (recommend not v1); whether
  to include category breakdown in the same response; retention for
  aggregate rows (recommend keep indefinitely, tiny); whether to show exact
  `players` when below threshold (recommend omit).
