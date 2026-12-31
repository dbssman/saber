# Saber — question bank expansion, seeding and editorial plan

Status: **investigation + plan** (expanded bank + pipeline implemented through 2026-12-31; sourced pipeline at scale implemented 2026-12-31: bank **3,024 items**, see [`QUESTION_SOURCING_PIPELINE.md`](QUESTION_SOURCING_PIPELINE.md), [`QUESTION_SOURCE_POLICY.md`](QUESTION_SOURCE_POLICY.md) and [`DAILY_ROTATION.md`](DAILY_ROTATION.md) §5).
Complements [`QUESTIONS_PIPELINE.md`](QUESTIONS_PIPELINE.md),
[`DAILY_ROTATION.md`](DAILY_ROTATION.md) and [`FEATURE_EXPANSION.md`](FEATURE_EXPANSION.md).

---

## 1. Current bank audit (verified against `content/bank/` and `public/questions.json`)

**Published: 122 bilingual items** (`mc` 50 · `multi` 14 · `numeric` 10 ·
`magnitude` 24 · `sizing` 8 · `rarity` 16). No retired items.

### 1.1 Difficulty distribution (declared metadata; unused at runtime)

| Kind | d1 easy | d2 medium | d3 hard | Total | Observation |
|---|---:|---:|---:|---:|---|
| mc | 24 (48%) | 20 (40%) | 6 (12%) | 50 | ok-ish, thin hard |
| multi | 8 (57%) | 4 (29%) | 2 (14%) | 14 | too easy-skewed |
| numeric | 2 (20%) | 6 (60%) | 2 (20%) | 10 | tiny total; no easy depth |
| magnitude | 8 (33%) | 14 (58%) | 2 (8%) | 24 | thin hard |
| sizing | 1 (13%) | 5 (63%) | 2 (25%) | 8 | tiny total |
| rarity | 2 (13%) | 8 (50%) | 6 (38%) | 16 | hard-skewed vs naming players |
| **All** | **45 (37%)** | **57 (47%)** | **20 (16%)** | **122** | |

Current validator only requires `difficulty` to be an integer 1–3; neither
validator nor rework enforces a difficulty distribution, and `dailyMix` ignores
difficulty entirely.

### 1.2 Source and review metadata

- **Sources:** 120/122 published items cite **`en.wikipedia.org`**, 1 `ine.es`,
  1 `un.org` (only 3 distinct domains; 98% single secondary source). Several
  sources are reused for multiple items (e.g. `Blue_whale` ×3,
  `Autonomous_communities_of_Spain` ×3, `Sun` ×2, `Eiffel_Tower` ×2,
  `Berlin_Wall` ×2, `FIFA_World_Cup` ×2, `Noble_gas` ×2,
  `Steven_Spielberg_filmography` ×2) — risk of near-duplicate facts and single
  source failure.
- **Human review records:** **0 of 122** items have `reviewedBy` or
  `reviewedAt` metadata, although the stated policy (`QUESTIONS_PIPELINE.md`)
  says promoted items record reviewer/time. All 122 have `addedAt`
  2026-12-30/31 (bulk conversion/authoring), so the launch bank has **no
  auditable human sign-off**.
- **Source visibility:** compiler strips `source`, `difficulty`, `addedAt` from
  runtime output (`public/questions.js`/`.json` contain only runtime fields);
  the app has no "show source" UI. This contradicts the trust goal in
  `ROADMAP.md` ("Show source/fact-check link for every fact; declare AI
  content").
- **Time-sensitivity:** no `asOf`/`reviewAfter` metadata; numeric questions such
  as population counts ("Roughly how many people live in Brazil?" answer
  203,000,000) have no reference year in prompt/explain and will drift.
- **Sizing prompts** sometimes give both compared values in the prompt (e.g.
  Sagrada Família 172.5 m vs Giralda 104 m), turning the estimate into simple
  arithmetic; editorial review should catch this.

### 1.3 Category coverage by kind (zeros block category rounds)

| Category | mc | multi | numeric | magnitude | sizing | rarity |
|---|---:|---:|---:|---:|---:|---:|
| geography | 5 | 4 | 3 | 2 | 2 | 2 |
| science | 6 | 1 | **0** | 2 | **0** | 2 |
| history | 4 | 2 | **0** | 1 | **0** | 1 |
| spain | 5 | 2 | 2 | 3 | 1 | 2 |
| world | 2 | **0** | **0** | 1 | **0** | 3 |
| space | 4 | 1 | 2 | 4 | 1 | 1 |
| biology | 3 | 1 | 2 | 4 | 1 | **0** |
| film | 5 | 2 | **0** | 1 | **0** | 1 |
| music | 5 | 1 | **0** | **0** | **0** | 1 |
| sport | 5 | **0** | 1 | 1 | 1 | 1 |
| landmark | 2 | **0** | **0** | 2 | 1 | **0** |
| time | 2 | **0** | **0** | 1 | **0** | 1 |
| everyday | 2 | **0** | **0** | 2 | 1 | 1 |

### 1.4 Pipeline gaps that block scaling to launch quality

1. **Draft generator only supports `mc` and `magnitude`** (`SUPPORTED_KINDS =
   ['mc','magnitude']`, `KINDS_IN_ORDER` in `scripts/questions/generate.js`).
   `multi`, `numeric`, `sizing`, `rarity` seeds are rejected as unsupported.
2. **`promote.js` only scans `mc.json` / `magnitude.json`** (`const KINDS =
   ['mc','magnitude']`), so the other four kinds cannot be promoted through the
   review queue at all; existing `multi`/`numeric`/`sizing`/`rarity` items were
   evidently added by direct bank edit, bypassing review metadata.
3. **`content/seeds/` contains only 6 demo seeds** (4 mc, 2 magnitude); drafts
   `content/drafts/mc.json` (4) and `magnitude.json` (2) are still unreviewed
   demo items; no seed pipeline exists for the four kinds with the largest gaps
   (`multi` 42, `rarity` 40 for safe launch).
4. **Validator/rework checks are permissive for launch:**
   - No requirement for `reviewedBy`/`reviewedAt`; no `sourceAccessedAt`/
     `asOf`/`reviewAfter`; `source` only checked as http(s) URL (not
     authority/reachability/domain diversity).
   - No difficulty band/distribution policy; no per-kind category minimum
     coverage (only `rework` max 40% per category and max 45% correct index).
   - Near-duplicate checks: Jaccard ≥0.65 on English or Spanish prompts
     **within same kind**; cross-kind only **exact normalized prompt equality**
     or exact `(category, answer, unit.en)` for numeric/magnitude. Paraphrased
     same-fact questions across kinds (e.g. blue whale items) are not flagged.
   - `rework.js` targets default to **current published counts** when
     `--target` is omitted, so `questions:rework -- --check --strict` (the CI
     gate) cannot detect a shortfall against a launch target; category spread
     doesn't check zeros; difficulty/length only partly.
   - No expired/stale fact check (`reviewAfter`), no source-link checker, no
     AI-provenance/seed metadata requirement, no answer-key/fact-tag dedupe.
5. **Runtime has no question report/correction path:** only name-one
   "suggest another answer" suggestions exist; there is no "report a wrong
   question / source" action or errata log. `question_suggestions` has no
   moderation UI/queue (out-of-band status).
6. **Facts are not frozen against bank changes** (adding/retiring items rewrites
   daily mixes; see `DAILY_ROTATION.md`), so bulk publishing current-style would
   churn archives/challenges.

---

## 2. Launch editorial standard (what "launch quality" means)

Apply to every new item and re-review every existing item before launch.

### 2.1 Fact and source standard

- **Source hierarchy:** (1) primary/official statistics, agencies, museums,
  official bodies (INE/INEbase, Eurostat, UN, NASA/ESA, BOE, official
  federations/leagues, national archives); (2) reputable encyclopaedia/
  reference (Wikipedia acceptable as pointer but verify the cited source or a
  second reference); (3) reputable journalism only for culture/film/music
  release facts where no primary registry exists.
- **Two-source rule** for changing statistics, contested claims, sports records,
  and anything a reader could reasonably dispute; verify the numbers in the
  source on the day of review.
- **Record metadata** on every published item:
  `source` (URL), `sourceTitle {en,es}` (human-readable citation), optional
  `source2`, `sourceAccessedAt` (YYYY-MM-DD), optional `sourceSnapshotUrl`
  (Wayback/archive link), `asOf` (reference year/date for time-sensitive facts),
  `reviewAfter` (YYYY-MM-DD, e.g. +12 months for populations/records; null for
  timeless facts), `factKey` (stable key for the unique fact, e.g.
  `planet:jupiter:largest`), `reviewedBy`, `reviewedAt`, optional `reviewNote`.
- **Diversity cap:** no single source domain > **50%** of published items per
  kind (and <40% overall) at launch; target ≥8 distinct authoritative domains
  in the first 100 new items. Wikipedia citations may remain for pointers but
  primary sources should dominate statistics/Spain content (use `ine.es` and
  Spanish-language official sources for Spain facts).
- **Source links in product:** export `source`/`sourceTitle` to runtime (or a
  small `sources` map) and show "Fuente / Source" link in the post-answer
  explain panel and result breakdown. Do not claim "fact-checked" in marketing
  until every item has named review metadata. Keep a public errata/correction
  log (in `content/rework-log.json` or `content/errata.md`) and a report-question
  link.
- **Attribution/licensing:** write original wording; if text is closely derived
  from Wikipedia (CC BY-SA) add attribution/link in the source/credits; images
  are not used in questions so no image licensing issue today.

### 2.2 Item-type quality rubrics

| Kind | Must-have | Reject / rewrite when |
|---|---|---|
| **mc** | 4 options, one unmistakably correct, 3 plausible same-category distractors, no "all/none of the above" unless intentional, explanation adds a fact, option order balanced by CI, English + Spanish option text semantically equivalent | ambiguous/outdated fact, trick wording, two defensible answers, distractor joke, answer obvious from grammar/length, translation changes correctness |
| **multi** | exactly 4 options, **2–3 correct** (mix of 2- and 3-correct across bank), prompt clearly says "Which of these…" and scope (e.g. "currently", "as of 2024"), explain lists why each is correct/incorrect | single correct or all 4 correct, ambiguous "some", transient membership without date, no partial-credit clarity (exact set scoring is documented) |
| **numeric** | positive finite answer in canonical unit; prompt asks for approximate factual number; tolerance bands (≤2/10/25/50/100%) are meaningful for the magnitude; hint brackets without giving it away; `asOf` and reference year in prompt/explain for changing figures; metric/SI canonical unit + `dimension` when convertible | figure drifts without date, unit ambiguous (people vs households, km vs miles), answer precision too precise for source, hint contains exact answer |
| **magnitude** | Fermi/order-of-magnitude estimate; answer positive in canonical unit; hint brackets order of magnitude; explain gives context/derivation; `dimension` set on convertible length/mass/time/volume/area/speed and unit compatible | factual exact-recall disguised as estimate, answer not in canonical unit, hint misleading, unit/dimension mismatch, answer range >10× from reasonable guess |
| **sizing** | relative "how many times bigger/heavier/longer" with log slider bounds `min`/`max` around answer, unit label e.g. `× longer`; prompt provides enough context to reason; avoid giving both numbers so the answer is free arithmetic; answer inside [min,max] with headroom on both sides; convert units carefully | both values in prompt make it pure division, ambiguous comparison basis (height vs length, with/without pedestal — state it), bounds too tight so guessing near center wins, answer at min/max edge |
| **rarity** | open "Name a…" prompt with **many** valid answers (5 is legal minimum; target **12–20+**), every valid answer has bilingual name + common aliases/synonyms (EN & ES, accents, abbreviations, alternate spellings), tiers 2–5 calibrated (2 common ≈ top ~30%, 3 solid, 4 deep cut, 5 very rare/expert), prompt scope unambiguous (e.g. "sovereign country", "official language of the UN") | list can be exhausted easily (<10 valid answers), scope ambiguous (region vs country, films vs franchise), missing obvious valid answers (users get 0 → frustration), missing aliases, tier inverted, duplicate normalized answers across EN/ES/aliases |

### 2.3 Difficulty rubric and balance targets

- **d1 (approachable):** widely known fact or everyday reasoning; most players
  get it after a moment.
- **d2 (needs thought):** school/encyclopaedic knowledge or multi-step estimate;
  requires attention.
- **d3 (specialist):** niche detail, precise numeric, expert-level names;
  rewards deep knowledge.

Targets per kind (published pool, tolerance ±5 pts until pool ≥50/kind):
**~40% d1 · ~45% d2 · ~15% d3**. Per daily round (Classic/Full): require **2
easy · 4 medium · 2 hard** as scheduling profile (allow 3/3/2 or 2/5/1 with
category constraints); Naming leans 2 d1/4 d2/2 d3; General trivia similar.
CI should fail when a kind's pool drifts outside bands or a preset's daily
difficulty profile violates tolerance.

**Empirical calibration:** once real crowd stats exist, compute per-item
accuracy after ≥50 responses:
- mc/multi correct rate: d1 ≈ 65–90%, d2 ≈ 40–75%, d3 ≈ 10–45%; flag if a d1
  item <35% or a d3 item >70% after 100+ responses.
- estimate kinds: % within 2×; rarity: % skip/unmatched and tier-vs-observed
  rarity correlation. Update labels/metadata in quarterly rework; rotate
  outliers out of daily (retire/rewrite) rather than silently mislabelling.

### 2.4 EN/ES parity standard

- Every item is authored as a **bilingual pair**, not a machine translation:
  native Spain Spanish (register "tú", peninsular vocabulary: móvil, ordenador,
  vídeo, fútbol, coche, billete; avoid Latin-American-only forms unless the fact
  is about that region). Keep names of works/places in their established
  Spanish form, with original title in parentheses if helpful.
- **Punctuation/number formatting:** Spanish `¿…?`, `¡…!`, accents/ñ/ü, decimal
  comma (`3,5`), thousands `.`/space (`1.000.000`), percent with space in
  Spanish (`15 %`) where prose, dates `31 de diciembre de 2026`, metric units.
- **Semantic equivalence:** same question scope, same correct answer(s), same
  option count/order-independent correctness, explanation conveys the same
  fact; do not add hints in one language only; keep within length limits
  (question/prompt ≤160, option/answer ≤60, explain ≤240 chars).
- **Review:** one fluent bilingual editor reviews both languages and records
  `reviewedBy`; a second reviewer (or fact-checker) verifies the fact against
  the source. Record `languageReview: ["en","es"]` or separate
  `reviewedByFact`/`reviewedByLanguage` optional fields.
- Add **lint rules** to validator: Spanish question/prompt containing `?`
  should contain `¿`; warnings for suspicious identical EN/ES long prose where
  translation is expected (allow proper nouns/short options); ES decimal
  separators in numeric prompts; option strings identical to EN for common
  nouns (manual review list); mixed-number/typo check.
- **Glossary/style guide** maintained in `content/editorial/STYLE_GUIDE.md`
  (create with launch batch): tone ("warm, witty, confident", no AI-sounding
  filler), terminology/glossary (country names, units, film/music titles),
  inclusive/neutral phrasing, Spain facts sourcing.

### 2.5 Avoiding repeats and duplicate facts

- Every item gets a **`factKey`** (normalized entity+property, e.g.
  `country:brazil:population`, `element:gold:symbol`). Enforce uniqueness of
  `factKey` across all published items/kinds. Retiring frees the factKey for a
  future replacement with a new id only after the old item is `retiredAt` past.
- Keep **Jaccard** same-kind near-duplicate check, extend cross-kind check to
  shared **canonical answer/entity** (e.g. same answer "Blue whale" repeated
  across mc/magnitude/sizing) and shared source URL warnings; add manual
  semantic-review checklist (two questions can test the same fact with different
  wording — `factKey` catches that).
- Cap reuse of a source URL (e.g. warn if the same source URL is cited by >2
  published items; current max 3).
- Runtime scheduler enforces **per-item cooldown ≥R days** (14/28) **and
  per-factKey cooldown ≥R** within each preset; same-day cross-preset exclusion
  (`DAILY_ROTATION.md`). Practice/Blitz draws should also prefer non-recent
  items client-side (nice-to-have; not required for daily fairness).
- Track "same answer/option reused too often" (e.g. "Jupiter" correct answer in
  multiple items) in an editorial report; keep answer space varied.

---

## 3. Pipeline upgrades required before bulk seeding

These are prerequisites to producing 100–300 reviewed items without bypassing
the review queue. (No changes made now.)

### 3.1 Extend generator + promote to all 6 kinds

- `scripts/questions/generate.js`: add seed schemas/expansion for `multi`,
  `numeric`, `sizing`, `rarity`; deterministic option shuffling (multi must
  preserve which options are correct as it shuffles; rarity maybe shuffle
  answer list deterministically for output while keeping tiers/aliases);
  id prefixes `mul-draft-…`, `num-draft-…`, `siz-draft-…`, `rar-draft-…`
  (existing mc/mag use `mc-draft-`/`mag-draft-`); `REVIEW.md` checklists per
  kind (include source link + `reviewAfter`/`asOf` check + ES punctuation
  check + aliases/tier check + min/max bounds check).
- `scripts/questions/promote.js`: discover kind from all six draft files
  (`content/drafts/{mc,multi,numeric,magnitude,sizing,rarity}.json`); preserve
  new metadata (`sourceTitle`, `source2`, `sourceAccessedAt`,
  `sourceSnapshotUrl`, `asOf`, `reviewAfter`, `factKey`, `reviewedBy`,
  `reviewedAt`, `languageReview`); re-render `REVIEW.md` for all kinds;
  enforce reviewer non-empty (already) and require `sourceAccessedAt`/valid
  metadata.
- Seed schemas (examples for missing kinds):

```jsonc
// content/seeds/multi.json
{ "version": 1, "seeds": [{
  "kind": "multi", "category": "science", "difficulty": 2,
  "source": "https://www.esa.int/...", "sourceTitle": {"en":"ESA …","es":"ESA …"},
  "sourceAccessedAt": "2027-01-05", "factKey": "solar-system:planets:gas-giants",
  "question": {"en":"Which of these are gas giants?","es":"¿Cuáles de estos son gigantes gaseosos?"},
  "options": [ {"en":"Jupiter","es":"Júpiter"}, {"en":"Mars","es":"Marte"},
               {"en":"Saturn","es":"Saturno"}, {"en":"Venus","es":"Venus"} ],
  "correctIndexes": [0, 2],   // generator shuffles options + remaps correct
  "explain": {"en":"…","es":"…"}
}]}
```

```jsonc
// numeric: same as magnitude seed but no dimension needed for count-like;
// include asOf/reviewAfter/source metadata.
{ "kind": "numeric", "category": "geography", "difficulty": 2,
  "source": "https://www.ine.es/...", "asOf": "2025", "reviewAfter": "2027-01-01",
  "answer": 48600000, "unit": {"en":"people","es":"habitantes"}, "dimension": null,
  "question": {"en":"Roughly how many people lived in Spain in 2025?","es":"¿Cuántas personas vivían aproximadamente en España en 2025?"},
  "hint": {"en":"Between 40 and 60 million.","es":"Entre 40 y 60 millones."},
  "explain": {"en":"…","es":"…"} }
```

```jsonc
// sizing
{ "kind": "sizing", "category": "landmark", "difficulty": 2,
  "source": "https://…", "answer": 9.6, "min": 0.5, "max": 50,
  "unit": {"en":"× taller","es":"× más alto"},
  "question": {"en":"About how many times taller is X than Y?","es":"¿Cuántas veces más alto es X que Y?"},
  "hint": {"en":"…","es":"…"}, "explain": {"en":"…","es":"…"} }
```

```jsonc
// rarity
{ "kind": "rarity", "category": "world", "difficulty": 2,
  "source": "https://…", "factKey": "world:un-official-languages",
  "prompt": {"en":"Name an official language of the United Nations.","es":"Di un idioma oficial de las Naciones Unidas."},
  "hint": {"en":"There are six.","es":"Hay seis."},
  "answers": [
    {"en":"Arabic","es":"Árabe","tier":3,"aliases":["arabic","árabe"]},
    {"en":"Chinese","es":"Chino","tier":2,"aliases":["mandarin","chino mandarín"]},
    // … ≥12 answers for launch quality, each with aliases/synonyms
  ] }
```

### 3.2 Validator / rework / CI upgrades

- Require for newly published/launch items: `reviewedBy`, `reviewedAt`
  (YYYY-MM-DD), `sourceAccessedAt`, `factKey`; `reviewAfter` optional but
  required for time-sensitive categories/flags (`timeSensitive: true`) and
  checked vs today (fail if expired and still scheduled/published; warn in
  non-strict, error in strict).
- Source policy: domain diversity cap; URL host not empty; stop treating any
  http(s) URL as sufficient; link-check command (scheduled/manual, not blocking
  offline CI) that HEAD/GETs sources and reports dead links (use archive
  snapshot fallback).
- Difficulty policy: per-kind share bands + minimum d1/d2/d3 counts; daily
  schedule difficulty profile check (in scheduler validation).
- Category policy: per-kind max 40% (existing) **plus** minimum coverage/zeros
  report and explicit launch targets (see §4); allow category-scoped daily only
  where recipe minimums met.
- Dedupe: `factKey` uniqueness across all kinds; shared source URL reuse >2
  warning; answer/entity reuse report; cross-kind entity/answer overlap;
  optional offline semantic similarity check in authoring script (not external
  API).
- Spanish lint warnings (strict): `¿`/`¡` pairing, decimal comma heuristics,
  identical prose, option-count mismatch, missing ES aliases on rarity.
- `rework.js`: accept explicit target file e.g. `content/targets.json`
  (`{ "mc": 112, "multi": 112, ... }` per launch gate) used by
  `questions:rework -- --check --strict` in CI, rather than defaulting targets
  to current counts; add a `--report --json` mode for authoring dashboard and a
  `--gaps` mode listing per-kind/category/difficulty gaps.
- Add `scripts/questions/audit-content.js` (or extend validate) producing:
  counts vs gate, domain diversity, missing metadata, expired `reviewAfter`,
  category zeros, difficulty drift, shared sources, duplicate factKeys,
  unreviewed items, pending draft queue.

### 3.3 Authoring / review workflow

1. **Backlog planning:** generate a gap report by gate/kind/category/difficulty
   (`--gaps`) → assign batches per category/kind.
2. **Seed authoring (AI-assisted allowed):** researchers/AI draft bilingual
   seeds with primary source URL, `sourceTitle`, `factKey`, `asOf`,
   `reviewAfter`, difficulty estimate, hint/explain; seeds in
   `content/seeds/<kind>/<batch>.json` (generator reads recursively or per-kind
   files). **AI output never ships unreviewed.**
3. **Generate drafts:** `npm run questions:generate` → drafts + `REVIEW.md`
   checklist per item (source, EN, ES, answer/options, difficulty,
   `factKey`, `asOf`).
4. **Fact-check (reviewer A):** open source URL (and second source if needed),
   verify exact numbers/units/date, check options/answers uniqueness, fill
   `reviewedByFact` / note; fix **seed**, regenerate.
5. **Bilingual edit (reviewer B, native/fluent Spain Spanish):** edit both
   languages for tone/idiom/formatting/clarity/length; verify semantic
   parity; fill language sign-off.
6. **Promote:** `node scripts/questions/promote.js --id <draft-id> --reviewer
   "<name>"` (extended to all kinds) records metadata, removes draft, rebuilds.
   For bulk batches, promote by batch with reviewer still recorded per item;
   never hand-append published items bypassing promote.
7. **Schedule:** scheduler validates quotas/cooldown and writes manifests for
   future dates (`activeFrom` = first scheduled day).
8. **Post-launch:** crowd stats feed difficulty calibration; errata via
   `--retire id=reason` + replacement; quarterly re-review of `reviewAfter`
   items.

---

## 4. Expansion targets and content plan

Launch gates are derived from `DAILY_ROTATION.md` (cooldown R days × max
daily demand per kind). The bank is bilingual, so each item counts for EN and
ES; authoring/review effort is per language pair.

### 4.1 Items needed from 122 today

| Kind | Current | Gate A: Classic+Full R=14 (target 154) | Gate B: All 4 R=14 (target 224) | Gate C: All 4 R=28 (target 448) |
|---|---:|---:|---:|---:|
| mc | 50 | 56 (**+6**) | 56 (+6) | 112 (**+62**) |
| multi | 14 | 14 (+0) | 56 (**+42**) | 112 (**+98**) |
| numeric | 10 | 14 (**+4**) | 14 (+4) | 28 (**+18**) |
| magnitude | 24 | 28 (**+4**) | 28 (+4) | 56 (**+32**) |
| sizing | 8 | 14 (**+6**) | 14 (+6) | 28 (**+20**) |
| rarity | 16 | 28 (**+12**) | 56 (**+40**) | 112 (**+96**) |
| **Total** | **122** | **154 (+32)** | **224 (+102)** | **448 (+326)** |

Recommendation: launch web with **Gate B (224, all four presets, 14-day
cooldown)**; Gate A (+32) is the absolute minimum only if `general` and
`naming` are demoted to practice at launch. Reach **Gate C** as the quality
target. Current `rarity` (16) and `multi` (14) are the most urgent bottleneck;
`multi`/`rarity` seed generation is not yet supported, so pipeline work (§3)
comes first.

### 4.2 Category and difficulty allocation for new items

- Fill to remove **zero-coverage holes** first, then grow evenly:
  - **multi (+42 for Gate B):** music 3, sport 3, world 3, landmark 3, time 3,
    everyday 3, science 3, film 2, history 2, spain 4, geography 4, biology 4,
    space 5 (adjust to maintain no category >40%).
  - **rarity (+40 for Gate B):** every category needs ≥2 new; target 4 each for
    geography, world, science, spain, film, music, sport, history, biology;
    3 each for space, landmark, time, everyday. Each prompt target 12–20 valid
    answers (up from current avg 12.3, min 5).
  - **mc (+6 Gate A/B; +62 Gate C):** spread across all categories, half d1,
    quarter d2, quarter d3; avoid re-testing existing `factKey`s.
  - **numeric (+4 Gate A/B):** add to science/history/film/music/world/landmark/
    time/everyday zeros with stable `asOf` facts (INE/Eurostat/UN/NASA);
  - **magnitude (+4 Gate A/B):** add music/rarity-poor categories and 2 d3
    items; **sizing (+6 Gate A/B):** add science/history/film/music/world/
    time/everyday zeros, avoid giving both values in prompt, make answers
    non-centre guesses.
- Overall target category share per kind: largest category ≤40% (existing
  rule); aim roughly: geography 12%, science 12%, history 10%, spain
  10–12% (editorial strength, not >40%), world 8%, space 8%, biology 8%,
  film 8%, music 7%, sport 7%, landmark 6%, time 4%, everyday 5%. Current
  per-kind spreads already satisfy max 40% except small samples; the real gap is
  zeros and total volume.
- Difficulty allocation for new batch: per kind ~40% d1 / 45% d2 / 15% d3;
  Gate A/B fill currently under-weighted easy/mid/hard cells (e.g. numeric
  & sizing need d1; magnitude/rarity need d3).

### 4.3 Cadence and production capacity

- **Pre-launch sprint:** 102 new bilingual items for Gate B = e.g. 15–20
  items/week across 6–7 weeks with one bilingual editor + one fact-checker (or
  commissioned freelancer batch), or 8–10 weeks at a part-time 10–12/week.
  Gate A (+32) is 3–4 weeks part-time. Gate C (+326) at 12–14/week ≈ 25 weeks;
  consider a paid batch of 100–150 reviewed items to compress.
- **Steady state after Gate B/C:** 10–14 new items/week while growing; at
  Gate C maintain 8–12/week to cover retirements (2–4/month) and keep a
  reserve pool (~10% of bank) for expired/retired swaps. Weekly Monday–Friday
  loop per `DAILY_ROTATION.md`.
- **Existing 122 items must be re-reviewed:** record `reviewedBy`/`reviewedAt`,
  audit sources (replace single-Wikipedia reliance where possible, add
  `sourceAccessedAt`/`asOf`/`reviewAfter`), verify Spain-Spanish quality,
  fix sizing prompts that leak numbers, add aliases/tiers for rarity; create
  `content/editorial/REVIEW_LOG.md` tracking batch/reviewer/date. Until then
  treat the existing bank as **unreviewed draft-quality** despite being
  published.
- **Editorial calendar:** alternate category batches (Spain/Geography/Science/
  History/Culture/Sport) + seasonal hooks (film awards, sports events,
  anniversaries) scheduled ≥14 days ahead; never publish directly into a frozen
  day; reserve 10% capacity for corrections.

### 4.4 Acceptance criteria for "launch-quality bank"

- [ ] Gate B (or Gate A if presets demoted) counts met per kind with explicit
      CI target file; `questions:validate --strict` and `rework --check
      --strict` pass with launch targets, not current counts.
- [ ] 100% of published items have `reviewedBy`, `reviewedAt`,
      `sourceAccessedAt`, `factKey`, `difficulty`, bilingual fields; zero
      expired `reviewAfter` items in schedule horizon.
- [ ] ≥8 distinct authoritative source domains overall; Wikipedia share <50%
      per kind; zero source URL reused >2× without review note.
- [ ] Difficulty distribution within bands per kind; per-day daily profile
      meets target; no category holes blocking enabled category rounds.
- [ ] Automated EN/ES lint clean; 20% blind second-review sample passes with no
      factual errors and idiomatic ES; no unresolved user reports older than
      7 days.
- [ ] Drafts never ship; seed→draft→review→promote reproduces outputs
      deterministically (including the 4 new kinds); `REVIEW.md` complete.
- [ ] Scheduler manifest built from reviewed items validates cooldown/
      cross-preset/difficulty/category rules; past dates immutable; retired
      links retained.
- [ ] Source link visible to players for every item; editorial/AI disclosure
      present on About/credits page; errata process documented.

### 4.5 Execution checklist (when work starts)

1. Extend `generate.js`/`promote.js`/`REVIEW.md` to all kinds + tests
   (`tests/questions.test.js`).
2. Add metadata fields/validator/rework/CI target file; backfill/re-review 122
   existing items; run gap report.
3. Author + review Gate A batch (+32) → Gate B (+102) → Gate C (+326) in
   weekly batches; record reviewers; keep seeds/drafts in sync.
4. Integrate source display + report-question mechanism + editorial About page
   (app change later, coordinate with legal/privacy docs).
5. Wire scheduler (`DAILY_ROTATION.md`) + crowd calibration (`CROWD_STATS.md`);
   monthly report of counts/difficulty/accuracy/errata.
