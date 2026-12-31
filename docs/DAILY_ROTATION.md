# Saber — daily question rotation strategy

Status: **implemented**, 2026-12-31 (original investigation/design retained below; see
§5 for the shipped implementation). Complements [`QUESTIONS_PIPELINE.md`](QUESTIONS_PIPELINE.md),
[`QUESTION_BANK_EXPANSION.md`](QUESTION_BANK_EXPANSION.md) and
[`CROWD_STATS.md`](CROWD_STATS.md).

---

## 1. How the daily mix works today (verified in code)

- **Presets and demand per day** (`PRESETS` in `public/logic.js`):

| Preset | Featured | Daily pattern | Daily demand by bank kind |
|---|---|---|---|
| `classic` | yes | `mc · mag · rarity · mc · mc · mag · rarity · mc` | mc 4 · magnitude 2 · rarity 2 |
| `full` | yes | `mc · numeric · rarity · multi · mag · sizing · mc · rarity` | mc 2 · multi 1 · numeric 1 · magnitude 1 · sizing 1 · rarity 2 |
| `general` ("Trivia only") | no (More presets) | 4 mc + 4 multi alternating | mc 4 · multi 4 |
| `naming` | no (More presets) | 2 mc · 2 mag · 4 rarity | mc 2 · magnitude 2 · rarity 4 |
| `geo-*` legacy | hidden | migrates to preset + category | — |

- **Seed:** `dailyPresetMix(data, dateStr, preset, category)` seeds
  `mulberry32(hashString('saber:daily:' + key + (catScoped ? ':' + category : '') + ':' + dateStr))`
  (`public/logic.js` ~L281). Same date + preset + category gives the same mix on
  every device. Date is the **local device date** (`L.dateKey(new Date())` in
  `public/app.js`), so the date string is globally shared per calendar day while
  "today" arrives at different local midnights.
- **Selection algorithm:**
  - `classic` / `naming` use `buildLegacyMix`: `shuffle(data.<kind>, rng).slice(0, count)`
    over the **entire bank array** — no category or difficulty awareness.
  - `full` / `general` / any category-scoped round use `buildRecipeMix`:
    filter the whole bank by category, shuffle each kind pool, prefer unused
    categories within the day, then fill any shortfall from **leftover items of
    other kinds in the same category**. If fewer than 8 items exist, the round
    is shorter than 8 prompts.
- **Archive:** last 7 days are recomputed live from `dailyMix(D, date, 'classic', 'all')`
  over the current runtime bank.
- **Challenges:** links carry `chdate/chmix` and optional `chitems=<8 item ids>`
  (`public/app.js`). `challengeMixFromIds` resolves ids against the current
  runtime bank; retired items are stripped from `public/questions.js` by the
  compiler, so a challenge containing a retired id no longer resolves
  (`parseChallengeParams` returns `null`).
- **Practice / Blitz / game modes / tournaments:** random draws or daily dates
  through the same builders; tournaments use `startDate + day` as daily seed.
- **Scoring:** daily scores normalized to fixed `/40` (`normalizeDailyScore`),
  so a short category-scoped round with fewer prompts gets proportionally
  rescaled to 40 (see §2 finding 7).

---

## 2. Findings from a 365-day simulation of the current algorithm

Reproduced against the shipped `public/questions.json` (122 published items:
mc 50 · multi 14 · numeric 10 · magnitude 24 · sizing 8 · rarity 16), dates
2026-01-01…2026-12-31:

| Preset (general, all categories) | Appearances | Unique items seen | Repeat pairs with gap <7 d | <14 d | <21 d | <30 d | Notes |
|---|---:|---:|---:|---:|---:|---:|---|
| `classic` | 2,920 slots | 90 of 122 relevant (32 never eligible) | **1,282** | 2,029 | 2,406 | 2,642 | Only mc/mag/rarity appear |
| `naming` | 2,920 | 90 | **1,665** | 2,207 | 2,433 | 2,595 | rarity 4/day from only 16 items |
| `general` | 2,920 | 64 | **1,863** | 2,408 | 2,613 | 2,729 | multi 4/day from only 14 items |
| `full` | 2,920 | 122 | 1,186 | 1,840 | 2,192 | 2,436 | All 122 used, still repeats |

Other measured problems:

1. **Repeats inside a week are routine.** In `classic`, any 7-day window
   contains only **36–49 distinct items** out of 56 slots (expected if 8 unique
   items/day). In `naming`, 4 of 8 daily prompts are rarity from a 16-item
   pool — all rarity items appear about every 4 days on average. `full` hits
   `sizing` (8 items) and `numeric`/`multi` every ~8–14 days.
2. **Same-day collision across presets.** Comparing the four built-in daily
   mixes on the same date, **355 of 365 days** have at least one item shared by
   two presets; 1,008 duplicate slots/year; max 9 duplicate slots in one day.
   Switching preset after playing today's daily can show the same question
   again.
3. **Category repetition within a Classic day.** Classic's legacy shuffle does
   not prefer unused categories: **339 of 365 days** repeat a category within
   the same 8 prompts.
4. **Category-scoped rounds are often shorter than 8 prompts** (and then
   rescaled to /40 by `normalizeDailyScore`). On 2026-12-31:

| Category | Published items by kind (mc / multi / numeric / magnitude / sizing / rarity) | Classic category round length | Full category round length |
|---|---|---:|---:|
| geography | 5 / 4 / 3 / 2 / 2 / 2 | 8 | 8 |
| science | 6 / 1 / 0 / 2 / 0 / 2 | 8 (fills with other kinds) | 8 |
| history | 4 / 2 / 0 / 1 / 0 / 1 | 8 | 8 |
| spain | 5 / 2 / 2 / 3 / 1 / 2 | 8 | 8 |
| world | 2 / 0 / 0 / 1 / 0 / 3 | **6** | **6** |
| space | 4 / 1 / 2 / 4 / 1 / 1 | 8 | 8 |
| biology | 3 / 1 / 2 / 4 / 1 / 0 | 8 | 8 |
| film | 5 / 2 / 0 / 1 / 0 / 1 | 8 | 8 |
| music | 5 / 1 / 0 / 0 / 0 / 1 | **7** | **7** |
| sport | 5 / 0 / 1 / 1 / 1 / 1 | 8 | 8 |
| landmark | 2 / 0 / 0 / 2 / 1 / 0 | **5** | **5** |
| time | 2 / 0 / 0 / 1 / 0 / 1 | **4** | **4** |
| everyday | 2 / 0 / 0 / 2 / 1 / 1 | **6** | **6** |

   Composition also changes silently: e.g. Full + Science has no numeric or
   sizing, so leftover `mc`/`multi` items fill those slots; the "Full mix"
   promise is not what is played.
5. **Adding a question rewrites history.** Adding one new mc item to the bank
   changed the `classic` daily mix for **both 2026-12-31 and 2026-01-15**
   (different ids for most slots), because the shuffle depends on the whole
   bank array length/order. Consequence: the 7-day archive is not stable across
   content deploys, and two players on different cached `questions.js` versions
   see different "today" mixes (offline PWA caches the old file until SW
   update). Existing results/challenge links then point to a different set
   than the archived day.
6. **Retiring an item breaks challenge links containing it** (removed from
   runtime bank; `decodeChallenge` returns null) and also changes every daily
   mix that used to include it, because the bank array shrinks.
7. **No cooldown, no difficulty scheduling, no freshness gate.** All types are
   shuffled uniformly; difficulty metadata is unused at runtime; categories
   have no coverage minimum; nothing prevents two questions testing the same
   fact (same source URL is used up to 3× today).

---

## 3. Target model

### 3.1 Principles

1. **Same mix for everyone on a date** (keep current product promise).
2. **Immutable past:** once a date is playable, its daily mix (and archive,
   share/grid, challenge ids, crowd-stat prompt set) must never change even if
   the bank grows, items are edited/retired, or a device still has an older
   cached `questions.js` (handle via schedule version/manifest).
3. **Cooldown:** no item (and ideally no `factKey`) repeats within **R days for
   the same preset**; avoid same-day duplicates across presets.
4. **Balanced rounds:** per-day category diversity, per-kind difficulty mix,
   source/topic balance, no duplicate facts.
5. **Editorial control:** humans decide when new content enters; emergency
   retirements affect future days only and never break shared links.
6. **Graceful categories:** category-scoped daily only plays if it can fill a
   valid recipe from that category; otherwise clearly marked shorter/practice
   or fall back to practice-only (decide in product — do not silently rescale
   a 4-prompt round to /40).

### 3.2 Recommended cooldown and launch gates

| Gate | Presets supported as daily | Cooldown R | Items required | Current | New items needed |
|---|---|---:|---:|---:|---:|
| **Minimum web launch** | `classic`, `full` (featured) | **14 days** | 154 | 122 | **32** |
| **Safe launch (all four presets)** | `classic`, `full`, `general`, `naming` | **14 days** | 224 | 122 | **102** |
| **Target quality** | all four | **28 days** | 448 | 122 | **326** |
| Stretch | all four | 60 days | 960 | 122 | 838 |

- **Repetition window recommendation:** ship at **14-day minimum** if content
  cannot reach 28 days before launch; target **28 days** for the featured
  Classic/Full dailies as the quality bar; 60 days once the bank and cadence are
  steady. Anything under 14 days will be noticed (a `naming` player sees the
  rarity pool every ~4 days today).
- **Per language:** the bank is bilingual — one `{en, es}` item serves both
  languages, so the item counts above are per kind **for both EN and ES
  simultaneously**. Review workload is ×2 (two languages), and if a future
  language ever gets its own bank/pool, multiply the required counts by the
  number of language pools. EN/ES content parity is mandatory per item (see
  `QUESTION_BANK_EXPANSION.md`).
- **How the requirement is derived:** with a shared per-kind pool and
  cooldown enforced **within each preset**, required items of kind `k` =
  `max over supported presets(daily demand of k) × R`. If you instead want no
  item reused across *any* preset within R days, sum demands instead (much
  larger: e.g. all four at 28 days = mc 336, multi 140, rarity 224, mag 140,
  numeric 28, sizing 28 = 896 items) — not recommended at launch; enforce only
  same-day cross-preset exclusion and per-preset cooldown.

| Kind | Current | Classic+Full, R=14 | Classic+Full, R=28 | All 4, R=14 | All 4, R=28 | All 4, R=60 |
|---|---:|---:|---:|---:|---:|---:|
| mc | 50 | 56 | 112 | 56 | 112 | 240 |
| multi | 14 | 14 | 28 | 56 | 112 | 240 |
| numeric | 10 | 14 | 28 | 14 | 28 | 60 |
| magnitude | 24 | 28 | 56 | 28 | 56 | 120 |
| sizing | 8 | 14 | 28 | 14 | 28 | 60 |
| rarity | 16 | 28 | 56 | 56 | 112 | 240 |
| **Total** | **122** | **154** | **308** | **224** | **448** | **960** |

- **Gap to the minimum web launch gate (Classic+Full, 14 d): +6 mc, +0 multi,
  +4 numeric, +4 magnitude, +6 sizing, +12 rarity = 32 new items.**
- **Gap to safe launch (all four, 14 d): +6 mc, +42 multi, +4 numeric, +4
  magnitude, +6 sizing, +40 rarity = 102 new items.**
- **Category-scoped dailies:** current per-category inventories do not even
  fill one 8-prompt Classic/Full round in 5–8 of 13 categories, let alone a
  14-day cooldown (which would need `demand × 14` per category: e.g. Classic
  14-day = 56 mc + 28 mag + 28 rarity **in that category alone**; roughly 1,900
  items across 13 categories). Recommendation: at launch, **category-scoped
  rounds are practice-only / explicitly shortened**, or limit daily category
  rounds to 3–4 priority categories (e.g. Geography, Spain, Science, History)
  only after each reaches minimum per-day recipe counts for a 14-day cooldown.
  Do not advertise "every category has a full daily" until the inventory
  exists.

### 3.3 Scheduling algorithm — frozen daily manifests (recommended)

Replace runtime "shuffle entire bank by date" with a generated, versioned
schedule computed offline and shipped as data. Runtime keeps a deterministic
fallback only for dates outside the manifest.

**Manifest shape (illustrative):**

```json
{
  "version": 1,
  "generatedAt": "2026-12-31T10:00:00Z",
  "bankVersion": "2027-01-15",
  "cooldownDays": 14,
  "days": {
    "2027-01-15": {
      "classic": { "all": ["mc-42", "mag-10", "rar-04", "..."] },
      "full":    { "all": ["mc-47", "num-10", "rar-14", "..."] },
      "general": { "all": ["mc-08", "mul-13", "..."] },
      "naming":  { "all": ["rar-13", "mc-43", "..."] }
    }
  }
}
```

- Each ordered id list is the exact 8-prompt mix (order matters); the bank
  item id identifies the kind. Category-scoped entries only exist when valid;
  otherwise the client renders the declared shortened/practice state.
- **Generation:** a constraint-aware scheduler (greedy with seeded random
  tie-break + backtracking, or round-robin queue per kind) assigns items for
  the next N days (e.g. rolling 60–90 days) enforcing:
  - per-preset cooldown ≥ R days (and per-`factKey` cooldown);
  - no item twice in a day across presets; category diversity per day (Classic
    gets the same category-diversity treatment as `full`);
  - per-day difficulty profile and category quotas; EN/ES parity guaranteed
    because one item is bilingual;
  - only items `published`, not retired before that date, and whose
    `activeFrom` ≤ date < `reviewAfter` (expiry);
  - reserve items (buffer) so a late retirement can swap a future day without
    touching today/past.
- **Consumption:** client/server resolve date+preset+category from the manifest
  first; if absent (far future/offline older cache), fall back to a
  deterministic **id-hash rank** over date-scoped active items (`hash(date,
  preset, category, itemId)` sorted, selecting with cooldown state) rather than
  shuffling the entire array. Always include `scheduleVersion`/`bankVersion` in
  the cached payload and bump SW/app cache-busting version when shipping it.
- **Immutability:** manifests for dates ≤ today+1 are append-only; never
  regenerate past days. New questions get `activeFrom` on a future date (next
  unscheduled day). Editing wording of an existing published item is allowed
  only if fact/answer/option order doesn't change; otherwise create a new id
  and retire the old one with `retiredAt` (after its last scheduled day).
- **Retirement & legacy links:** retain retired item payloads needed by old
  challenge links/archives (e.g. include them in a small
  `public/questions-legacy.json` map or keep `status:"retired"` items in
  compiled `questions-legacy` data that `findItem` can read for challenge
  resolution but the scheduler never selects). Then retiring a bad question
  affects only future manifests, while past archive/challenge links still
  resolve.
- **Migration (launch cutover):** with the bank already at `addedAt` 2026-12-30/31
  and the archive only 7 days, cut over cleanly:
  1. freeze a `schedule-v1` starting tomorrow (and, if archive must keep
     working, freeze the last 7 days' classic mixes computed from the current
     bank into the manifest before any bank edit);
  2. publish manifests for 60–90 days ahead from the reviewed pool;
  3. switch runtime resolution to manifest-first; keep fallback for dates
     beyond the horizon; ship legacy item map;
  4. add CI checks: manifest covers every date in horizon; no duplicate ids
     inside a day/preset; cooldown ≥ R; every id exists/published/active;
     every non-category day has 8 prompts; difficulty/category targets met;
     all expected presets present; schedule is deterministic from seed/data.
- **Why not just "shuffle with a day seed using id order"?** Any selection over
  "all currently published items" still changes past days when a new item is
  inserted unless you filter to items active on that date. Active-date
  filtering (`addedAt <= date && (retiredAt is null || retiredAt > date)`)
  plus stable ID-order sorting is a valid minimal alternative and is needed for
  the fallback; frozen manifests are still recommended because they guarantee
  editorial balance, cooldown, and cross-preset uniqueness, which a per-day
  independent hash cannot enforce.

### 3.4 Freshness schedule

- **Launch content push:** commission/author to the **Safe launch** gate
  (224 bilingual items: +102) if at all possible, or at minimum the
  **Classic+Full 14-day** gate (+32) and mark `general`/`naming` as practice
  until their pools meet 14 days. For the 28-day target (+326), plan a 4–6
  week content sprint or a paid/commissioned batch; 12 items/week ≈ 27 weeks.
- **Rolling cadence (steady state, all four presets, R=28 = 448 items):**
  - Author **10–14 new bilingual items/week** (proposal: mc 3–4, multi 3–4,
    rarity 3, numeric 1, magnitude 1, sizing 1) during growth; once at target,
    maintain **8–12/week** to offset retirements (assume 2–4/month) and lift
    cooldown/freshness over time.
  - Weekly editorial loop: Mon author seeds → Tue fact-check/source capture →
    Wed native-Spanish edit + second review → Thu promote + rebuild + schedule
    next window → Fri QA/CI + publish.
  - **Buffer:** always keep at least **14 days of frozen future schedule** and
    a **reserve pool** (~10% of bank, 45+ items at 448) for replacements when
    a question is found wrong.
  - **Seasonal/topical:** optional dedicated `factKey`/tag pool; do not insert
    into already-frozen days.
- **Monitoring (wire to crowd stats in `CROWD_STATS.md`):**
  - Repeat exposure: `% of daily runs seeing an item within last 14/28 days`
    (target 0 from scheduler), unique items per 7/28 days, per-kind pool
    coverage.
  - Live accuracy by item/difficulty (mc correct %, estimate within 2× %,
    rarity skipped %): flag items too easy (>90% correct on d≥2) or too hard
    (<15% correct on d≤2) after ≥50 responses; feed back to `difficulty`/
    retire/rewrite candidates.
  - Challenge/archive integrity check in tests (golden ids per date).

---

## 4. Implementation plan (when coding starts; docs-only today)

1. **Pure scheduler module** (`scripts/questions/schedule.js` + exported
   helpers in `public/logic.js` or a small shared module): given banks +
   config (presets, cooldown, horizon, quotas, seed), emit/validate manifests;
   id-hash fallback for unscheduled dates; unit tests with deterministic
   fixtures (add/retire item → past days unchanged; cooldown enforced;
   cross-preset uniqueness; category/difficulty quotas; expired item excluded).
2. **Data/plumbing:** compile schedule into `public/` (e.g.
   `public/schedule.json` or embedded in `questions.js`), cache-busted and in SW
   precache; `app.js`/`groups.js` resolve daily mix through manifest-first
   helper; `src/groups.js` (Classic/Naming daily rooms only use legacy presets;
   confirm rooms that start a **fresh mix** vs daily date); archive uses
   manifest; challenge resolution falls back to legacy item map.
3. **Retirement/lifecycle:** `scripts/questions/rework.js --retire` sets
   `retiredAt` and keeps legacy payload compiled for old links; confirm rule that
   published ids never renumber/reuse (already stated in pipeline doc).
4. **CI gates:** schedule validation; runbook for regenerating horizon weekly;
   tests for archived day stability and challenge link with retired item.
5. **Product decisions to confirm before implementing:** 14 vs 28-day launch
   gate; whether `general`/`naming` are daily-enabled at launch; category
   daily policy (practice-only or priority categories); handling of short
   category rounds vs rescaling to 40 (recommend not promoting short rounds to
   the /40 daily scoreboard).

---

## 5. Implemented: frozen ahead-of-time daily schedule (2026-12-31)

The recommendation in §3.3 is now shipped. Daily mixes are generated offline,
stored in `public/schedule.json` + `public/schedule.js`, and unlocked by date;
the app no longer shuffles the live bank for scheduled dates.

### 5.1 Manifest and files

- **Config:** `content/schedule-config.json` (read by `scripts/questions/schedule.js`):
  `startDate` 2026-12-24 (last archive week frozen), `releaseStartDate`
  2027-01-01 (forward release-date eligibility begins), `horizonDays` 90
  (through 2027-03-23), `cooldownDays` 14, `bufferTargetDays` 28,
  `frozenThrough` 2027-01-01, presets `classic`, `full`, `general`, `naming`,
  deterministic `generatedAt` / `seed`.
- **Manifest:** `public/schedule.json` + `public/schedule.js`
  (`window.SABER_SCHEDULE`, CommonJS export for tests). Shape:

```json
{
  "version": 1,
  "scheduleVersion": 1,
  "generatedAt": "2026-12-31T00:00:00Z",
  "bankVersion": "2026-12-31",
  "startDate": "2026-12-24",
  "endDate": "2027-03-23",
  "horizonDays": 90,
  "releaseStartDate": "2027-01-01",
  "frozenThrough": "2027-01-01",
  "cooldownDays": 14,
  "bufferTargetDays": 28,
  "futureDaysQueued": 82,
  "meetsBufferTarget": true,
  "presets": ["classic", "full", "general", "naming"],
  "days": {
    "2027-01-01": {
      "classic": { "all": [
        { "id": "mc-07", "kind": "mc", "variant": 0 },
        { "id": "mag-20", "kind": "mag", "variant": 0 }
      ] }
    }
  },
  "releaseCalendar": [
    { "id": "mc-...", "kind": "mc", "releaseDate": "2027-02-10", "firstScheduledDate": "2027-02-10", "inHorizon": true }
  ]
}
```

  Each slot freezes the item id, kind and **phrasing variant index** (`0` =
  base prompt, `1..n` = `item.variants[n-1]`). Phrasings are therefore prepared
  and stored ahead of release, not recomputed on the device. Category-scoped
  entries only exist if a valid `{category}` entry is present; otherwise the
  runtime falls back to the practice recipe builder.
- **Release calendar:** `content/release-calendar.json` (written by the same
  generator) contains the horizon/buffer summary, the `queued` list of items
  with an explicit `releaseDate` (or future `addedAt`), and per-day first
  appearances. `public/schedule.json` carries the same buffer fields and
  `releaseCalendar` array for runtime/tooling.
- **Cooldown gates (per preset, 14 days):** `validateSchedule` and the
  generator enforce, for every preset:
  - item id cooldown (`days since last use >= cooldownDays`);
  - `factKey` cooldown;
  - **item+variant phrasing cooldown** (`id#variant` key);
  - exact preset pattern (8 prompts/day), no duplicate item within a day/preset;
  - **same-day cross-preset exclusion** (no item appears in two presets on the
    same date);
  - active-date rules: published (or retired only before `retiredAt`),
    `releaseDate || addedAt <= date`, `reviewAfter >= date`;
  - schedule integrity: every date in the horizon present, `futureDaysQueued`
    matches the manifest, `meetsBufferTarget` is true and
    `futureDaysQueued >= bufferTargetDays` (currently 82 days >= 28).
- **Immutability:** days with `date <= frozenThrough` are copied verbatim from
  the existing manifest when regenerating; past days are append-only. New
  questions receive a `releaseDate` in the future; retirements set
  `retiredAt`. Adding or retiring an item can only change unfrozen future days.
- **Legacy map:** `scripts/questions/build.js` now also emits
  `public/questions-legacy.js` (`window.SABER_LEGACY_DATA`) containing retired
  items in runtime shape. Retired items stay out of `public/questions.js` /
  `questions.json`, but `findItem` / scheduled resolution read the legacy map
  so past archive days and challenge links keep working.
- **Runtime:** `public/logic.js` `dailyPresetMix`/`dailyMix` resolves
  date+preset(+category) from `window.SABER_SCHEDULE` first (applying the stored
  variant index via `resolveScheduledVariant`), then falls back to the
  deterministic seeded builder for dates outside the manifest (e.g. future
  dates beyond the horizon or old local caches). `public/app.js` includes the
  schedule and legacy scripts, preserves the scheduled variant in result items,
  and encodes non-zero variants in challenge links as `id@vN` while remaining
  compatible with legacy `chitems=<ids>` links.
- **Buffer target / cadence:** launch config queues **82 future days** against
  a **28-day buffer target** (over 2× the minimum). Rebuild weekly with
  `npm run questions:schedule`; the validator emits a warning via
  `schedule.js --validate --today YYYY-MM-DD` if remaining days drop below the
  target.
- **Pipeline commands:**
  - `npm run questions:schedule` (build manifest + schedule.js + release
    calendar from bank/config; preserves frozen days);
  - `npm run questions:schedule:check` (CI: generated files match the bank and
    validate; fails if stale or invalid);
  - `npm run questions:schedule:validate` (validate the shipped manifest
    against the current bank);
  - `npm run questions:queue -- --id <item-id> --release-date YYYY-MM-DD`
    (queue a reviewed published item for release; sets `releaseDate`, logs a
    `queue` entry in `content/rework-log.json`, rebuilds runtime questions and
    the schedule/calendar);
  - `promote.js --release-date YYYY-MM-DD` and seed `releaseDate` support the
    same field from the start of authoring.
- **CI gates:** `tests/schedule.test.js` covers manifest integrity, cooldown
  gates per item/factKey/variant, cross-preset same-day exclusion, immutable
  past on add/retire, release-date gating, queue integration, legacy map
  retention, and the buffer target. CI runs `npm run questions:schedule:check`
  in addition to strict validate/rework, and `npm test` includes the schedule
  test suite.
