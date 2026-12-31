# Question generation pipeline

Status: active · Updated: 2026-12-31

Saber's runtime question bank is **generated** from JSON source files in
`content/bank/` — never edit `public/questions.js` by hand. The pipeline is
zero-dependency (Node 18+ built-ins only) and deterministic: the same inputs
produce byte-identical outputs. For the scalable sourced ingestion pipeline
(registered primary sources, licensing, cross-checking, multi-kind generation
and the human review queue) see
[`QUESTION_SOURCING_PIPELINE.md`](QUESTION_SOURCING_PIPELINE.md);
`npm run questions:pipeline` populates `content/bank/` from verified facts in
`content/facts/ledger.json`.

```
content/seeds/*.json ──(generate.js)──▶ content/drafts/*.json + REVIEW.md
                                             │
                                   human review + fact-check
                                             ▼
content/bank/*.json ◀──(promote.js)── reviewed draft (status: published)
      │
      ├──(validate.js)──▶ schema / content / balance report + warnings
      ├──(rework.js)───▶ audit · balance mc options · retire + rework-log.json
      └──(build.js)────▶ public/questions.js + public/questions.json
                                   │
                                   ▼
                         app (window.SABER_DATA) + tests
```

## Source bank (`content/bank/`)

One file per kind:

```jsonc
// content/bank/mc.json — same shape for magnitude.json and rarity.json
{
  "version": 1,
  "kind": "mc",              // "mc" | "magnitude" | "rarity"
  "items": [ /* ... */ ]
}
```

Item metadata (required for `status: "published"`):

| Field | Meaning |
|---|---|
| `id` | Stable, unique across all three files (`mc-01`, `mag-01`, `rar-01`, drafts use `mc-draft-<hash8>`). Never renumber published ids — archive, challenge links and Dive Log rely on them. |
| `category` | One of the categories with `cat_<category>` copy in `public/i18n.js` (e.g. `geography`, `science`, `film`, `music`, `sport`, `spain`, `history`, `space`, `biology`, `time`, `everyday`, `landmark`, `world`). |
| `status` | `published` (shipped), `draft` (never in bank), or `retired` (kept for history, excluded from runtime). |
| `source` | Fact-check reference; required for published items. Prefer a real authoritative `http(s)` URL (Wikipedia, NASA, UN, INE, …). |
| `difficulty` | Integer 1–3 (1 approachable, 2 needs thought, 3 specialist). |
| `addedAt` | `YYYY-MM-DD` date the item entered the bank. |
| `releaseDate` | Optional `YYYY-MM-DD` first date the item may enter a scheduled daily (defaults to `addedAt`). Set by `queue.js`, `promote.js --release-date`, or a seed. |
| `sourceTitle` | Optional `{en, es}` human-readable citation shown as "Source / Fuente" in-app (recommended/policy target). |
| `sourceAccessedAt` / `source2` / `sourceSnapshotUrl` / `asOf` / `reviewAfter` | Verification/attribution metadata; see [`QUESTION_SOURCE_POLICY.md`](QUESTION_SOURCE_POLICY.md). `reviewAfter` excludes an item from future schedules after expiry. |
| `factKey` | Stable fact key; enforced unique within a kind and used by the scheduler cooldown. |
| `variants` | Optional array of alternate bilingual phrasings; the schedule freezes the chosen variant index per slot. |
| `reviewedBy` / `reviewedAt` | Human review sign-off recorded by promotion; required for every new published item. |
| `retiredAt` / `retiredReason` | Set by `--retire`; retired items leave the live runtime bank but stay in `public/questions-legacy.js` for old archive/challenge links. |

Runtime fields per kind (preserved exactly by the bank and copied to output):

- **mc** (multiple choice): `correct` (0–3 index into `options`), `question {en,es}`, `options` — exactly 4 bilingual `{en,es}` objects, `explain {en,es}`. Options must be unique after normalization (both languages, per option).
- **magnitude** (Fermi estimate): `answer` (positive finite number in the canonical unit), `unit {en,es}`, optional `dimension` (`length` | `mass` | `time` | `volume` | `area` | `speed`) for convertible units, `question {en,es}`, `hint {en,es}`, `explain {en,es}`.
- **rarity** (name one): `prompt {en,es}`, `hint {en,es}`, `answers` — at least 5 entries `{en, es, tier, aliases?, synonyms?}`. `tier` is an integer 2–5 (2 common → 5 deep cut). Normalized answer names (`en`, `es`, `aliases`, `synonyms`) must be unique across the whole prompt.

`dimension` is emitted to the runtime bank only when present in the source item
(see [ANSWER_UNITS.md](ANSWER_UNITS.md)). Implemented items set `dimension` on
all convertible estimates and omit it on count-like items; `allowedUnits` is
supported by `logic.js` if present at runtime but is not emitted by the compiler
yet (the selector defaults to all units of the dimension).

### Generated runtime files (`public/`)

`npm run questions:build` emits:

- `public/questions.js` — browser + CommonJS IIFE (`window.SABER_DATA` / `module.exports`) with all six kinds, containing **only published items**, projected to runtime fields plus optional `categories`, `factKey`, `variants`, `source`, `sourceTitle` (editorial-only fields like `status`, `difficulty`, `addedAt`, `reviewedBy` are stripped).
- `public/questions.json` — the same published runtime data as JSON: `{ "version": 1, "mc": [...], ... }`.
- `public/questions-legacy.js` — browser + CommonJS IIFE (`window.SABER_LEGACY_DATA` / `module.exports`) with **retired** items in runtime shape, used only to resolve old archive/challenge links and scheduled past days. Never selected by the scheduler for new days.

All generated files are deterministic and checked into the repo. `--check` fails if
they are stale.

## Validator (`scripts/questions/validate.js`)

Library exports: `validateBanks(banks, {strict})`, `validateBankDir(dir, {strict})`,
`validateItem(kind, item, errors, warnings)`, `formatReport(result)`.
CLI: `node scripts/questions/validate.js [--strict] [--bank <dir>]`.

Errors (always fail):

- bank shape (`version: 1`, matching `kind`, `items` array)
- duplicate ids across all kinds
- missing/empty bilingual `en`/`es` on any text field
- mc: exactly 4 options, unique normalized options, integer `correct` in bounds
- magnitude: positive finite numeric `answer`, bilingual `unit`/`hint`/`explain`; invalid `dimension` enum (when present)
- rarity: ≥5 answers, integer tiers 2–5, unique normalized answer names across the prompt
- invalid `status` enum; published item missing `source`, integer `difficulty` 1–3, or `addedAt`
- invalid alias/synonym types

Warnings (printed, exit 0 unless `--strict`, which promotes them to errors):

- correct-answer index used by >45% of published mc items
- text length limits: question/prompt ≤160 chars per language, mc option / rarity answer name ≤60, explain ≤240
- near-duplicate published prompts in the same kind (normalized content-token Jaccard ≥ 0.65)
- published `source` that is not an `http(s)` URL or unparseable URL
- magnitude `dimension`/unit compatibility: convertible-looking units without `dimension`, or a declared dimension that does not match/recognise the unit (count-like items stay silent)
- EN/ES parity lint (`checkParity`): Spanish `?` without `¿`, Spanish `!` without `¡`, decimal point in Spanish prose where a comma is expected, identical EN/ES question/prompt/explain prose, rarity answer missing Spanish name

Additional field errors: `releaseDate`/`retiredAt`/`reviewedAt`/`sourceAccessedAt`/`reviewAfter` must be valid dates; `source2`/`sourceSnapshotUrl` must be `http(s)` URLs; `languageReview` must be a non-empty subset of `["en","es"]`.

Report: item counts per kind (published/retired/total), category distribution,
correct-index distribution, near-duplicate pairs. CLI exits non-zero on any
error (or warning under `--strict`).

## Compiler (`scripts/questions/build.js`)

Library exports: `compile(banks)`, `renderQuestionsJs`, `renderQuestionsJson`,
`build({bankDir, publicDir, check})`.
CLI: `node scripts/questions/build.js [--check] [--bank <dir>] [--public <dir>]`.

Reads the three bank files, validates them, projects published items to the
runtime schema and writes `public/questions.js` + `public/questions.json`.
Validation errors abort the build. `--check` writes nothing and exits 1 when
either generated file is missing or differs (use in CI and tests).

## Draft generator (`scripts/questions/generate.js`)

Deterministic, zero-dependency generator that expands curated bilingual fact
seeds into reviewable drafts.

### Seed schema (`content/seeds/*.json`)

Each seed file can be `{ "version": 1, "seeds": [...] }`, a bare array, or a
single seed object. Files are read in sorted filename order.

**Multiple-choice seed:**

```json
{
  "kind": "mc",
  "category": "science",
  "difficulty": 1,
  "source": "https://en.wikipedia.org/wiki/Gold",
  "question": { "en": "...", "es": "..." },
  "correct": { "en": "Au", "es": "Au" },
  "distractors": [
    { "en": "Ag", "es": "Ag" },
    { "en": "Fe", "es": "Fe" },
    { "en": "Cu", "es": "Cu" }
  ],
  "explain": { "en": "...", "es": "..." }
}
```

- `distractors`: at least 3 bilingual options. If more than 3 are given, the
  generator picks 3 with the seeded RNG.
- `correct` + `distractors` must be unique after normalization; `source` must
  be a real `http(s)` URL; `question` and `explain` must be bilingual.
- `difficulty` optional (1–3, default 2).

**Magnitude (estimate) seed:**

```json
{
  "kind": "magnitude",
  "category": "biology",
  "difficulty": 1,
  "source": "https://en.wikipedia.org/wiki/Human_skeleton",
  "question": { "en": "...", "es": "..." },
  "answer": 206,
  "unit": { "en": "bones", "es": "huesos" },
  "hint": { "en": "Somewhere between 100 and 300.", "es": "Entre 100 y 300." },
  "explain": { "en": "...", "es": "..." }
}
```

See `content/seeds/README.md` for the short reference and
`content/seeds/demo-mc.json` / `demo-magnitude.json` for 6 working examples.

### Generator output

CLI: `node scripts/questions/generate.js --seed 2026 --out content/drafts [--seeds content/seeds] [--check]`
(npm: `npm run questions:generate`).

For each seed:

- stable id from a hash of kind + category + normalized question text:
  `mc-draft-<hash8>` or `mag-draft-<hash8>` (stable when `--seed` changes);
- deterministic PRNG seeded from `<seed>:<kind>:<hash8>` (mulberry32);
- mc: seeded 3-distractor selection and seeded option shuffle, `correct`
  index reflects the shuffled position;
- `status: "draft"`, `source`, `difficulty`, `category`, runtime fields, and
  `generatedFrom: { seed, file, index, seedHash }`.

It writes `content/drafts/mc.json` / `content/drafts/magnitude.json` in the
same `{ version, kind, items }` shape (plus `generatedBy`, `seed`) and a
human-readable `content/drafts/REVIEW.md` checklist per draft. Re-running with
the same seed and seeds is byte-identical; `--check` exits 1 if committed
drafts are stale. Invalid seeds abort without writing files.

**Drafts never ship.** They are not read by the compiler and do not appear in
`public/` until promoted.

### Review → publish workflow

1. Author or edit seeds in `content/seeds/` (bilingual, sourced).
2. `npm run questions:generate` — regenerate drafts + `REVIEW.md`.
3. A human reviewer opens `content/drafts/REVIEW.md` and checks every box per
   draft: fact verified against the source, EN copy, idiomatic ES copy,
   distractor plausibility/unambiguity, difficulty/category, numeric answer and
   unit, hint range.
4. Fix the **seed** and regenerate if anything is wrong (do not hand-edit
   drafts unless intentionally editing before promotion; ids are content
   hashes).
5. Promote one draft at a time:
   ```bash
   node scripts/questions/promote.js --id mc-draft-431ccfed --reviewer "Name" [--date YYYY-MM-DD]
   ```
   (npm: `npm run questions:promote -- --id … --reviewer "…"`.)

   `promote.js` requires a valid source, sets `status: "published"`,
   `addedAt`, `reviewedAt` and `reviewedBy`, strips draft-only metadata
   (`generatedFrom`), appends to the bank, removes the draft from the draft
   queue, refreshes `REVIEW.md`, validates the whole bank and rebuilds
   `public/`. If validation fails, nothing is written.
6. Run `npm run questions:validate` (or with `--strict`), `npm run questions:rework -- --check`, and `npm test`.

## Rework / resize tooling (`scripts/questions/rework.js`)

CLI: `node scripts/questions/rework.js [options]` (npm: `npm run questions:rework -- [options]`).

| Option | Behaviour |
|---|---|
| `--check` (default) | Read-only audit; exits 0 unless bank is invalid, or a policy breach exists **with `--strict`**. |
| `--strict` | Treat policy breaches (target shortfall, category spread, correct-index balance, long items, bad targets) as failures (exit 1). |
| `--apply` | Deterministically rebalance published mc correct-option positions, apply `--retire` ops, rewrite changed bank JSON, append `content/rework-log.json`, rebuild `public/`. Idempotent: a second run is a no-op. |
| `--retire <id>=<reason>` | Repeatable; requires `--apply`. Marks the item `status: "retired"` with `retiredAt`/`retiredReason` (excluded from runtime, kept in bank), logs the reason. |
| `--target mc=14,magnitude=12,rarity=7` | Published-item targets; omitted kinds default to their current published count. |
| `--resize` | Report-only resize plan: current vs target, gap or surplus per kind. Never invents content; author seeds/drafts to fill gaps, retire or raise target to shrink. |
| `--date YYYY-MM-DD` | Date recorded for retire metadata and log entries (default today). |
| `--seed <n>` | Seed for deterministic mc option balancing (default `2026`). |
| `--bank <dir>` `--public <dir>` `--log <file>` | Override default paths (used by tests with temp dirs). |

Audit report shows: published counts vs target (plus retired/total), category
spread per kind, correct-index distribution (counts, share, max vs 45% limit),
long items (question/prompt >160, option/answer name >60, explain >240) and
policy breaches.

Policies: counts ≥ target; no category >40% of a kind's published items;
no correct-answer index >45% of published mc items; no over-length items.

**What `--apply` does (and does not do):**

- **Balances mc option positions.** Published mc items are assigned balanced
  target slots (quotas per index 0–3, e.g. 14 items → 4/4/3/3) in a
  deterministic seeded order (`id` sorted, shuffled by
  `sha256`/mulberry32 seeded with `saber:rework:balance:<seed>`). Each item's
  options are **rotated cyclically** so the same correct option object moves to
  the target index; option text, correctness, question, explain, metadata and
  ids are preserved. The assignment depends only on the item id set, so
  re-running is idempotent.
- **Retires items** via `--retire id=reason` (status `retired` + metadata +
  log entry). Retired items stay in the bank file for history/ids but are
  filtered out of `public/`.
- **Logs** every change in `content/rework-log.json`:
  `{ "version": 1, "entries": [ { "action": "rebalance-mc", date, seed, before, after, moved } | { "action": "retire", date, kind, id, reason } ] }`. Entries contain no absolute paths.
- **Never trims or rewrites copy.** Over-long items are reported only, so
  editorial text is never silently destroyed; fix the source bank by hand.
- **Never adds items.** Growth is an editorial task via seeds/drafts; the
  resize report is honest about gaps.

Initial bank conversion applied `--apply --date 2026-12-30` to balance the
original 14 mc items from `[2,9,3,0]` to `[4,4,3,3]`; that first log entry is
in `content/rework-log.json`.

## Editorial & fact-check policy

- **Bilingual quality bar:** every text field has both `en` and `es`,
  non-empty. Spanish is idiomatic Spanish (not a literal translation), with
  correct accents, punctuation (`¿…?`, `¡…!`) and number formatting; keep
  prompts ≤160 chars and explains ≤240 chars per language. Review humour and
  tone (warm, witty, confident).
- **Sources:** published items require a `source`; use a real authoritative
  URL that actually supports the fact (encyclopaedia, space agency, statistics
  institute, official body). Do not invent URLs; verify before publishing.
  The source also appears in `REVIEW.md` for the reviewer.
- **Multiple choice:** exactly one unmistakably correct answer; 3 plausible,
  unambiguous distractors; no duplicate normalized options; rotate/balance
  correct positions so option index leaks no pattern (validator/rework enforce
  ≤45% on the bank).
- **Magnitude:** positive numeric answer in the canonical unit; unit, hint and
  explanation bilingual; hint should bracket the answer without giving it
  away.
- **Rarity (name one):** ≥5 valid answers with no duplicate normalized names
  across `en`/`es`/`aliases`/`synonyms`; tier 2 common → tier 5 deep cut; add
  aliases where players plausibly type them.
- **AI disclosure / human review:** seeds and drafts may be AI-assisted, but
  **AI output is never published unreviewed**. A named human reviewer
  fact-checks each draft against its source, edits copy, and promotes it via
  `promote.js`; `reviewedBy` and `reviewedAt` are recorded on every promoted
  item. Drafts in `content/drafts/` are always `status: "draft"` and never
  appear in `public/`.
- **Stable ids:** never renumber or reuse a published/retired id. To remove a
  question, retire it with a reason (`--retire id=reason`) so archive and
  challenge links keep resolving; add replacements with new ids.
- **Avoid near-duplicates:** check the validator's near-duplicate report; vary
  wording and facts rather than paraphrasing an existing prompt.

## Adding questions (manual bank edit)

1. Edit the relevant `content/bank/<kind>.json` (keep metadata and runtime
   fields; new published items need `status`, `source`, `difficulty`,
   `addedAt`).
2. Run `npm run questions:validate` (and `-- --strict`).
3. Run `npm run questions:build` to regenerate `public/questions.js` and
   `public/questions.json`.
4. Run `npm run questions:rework -- --check --strict` (balance/spread/length).
   If mc positions are imbalanced, `npm run questions:rework -- --apply --date YYYY-MM-DD`.
5. Run `npm test` (`tests/questions.test.js` verifies build output matches the
   bank, validator behavior, generator determinism, promotion and rework).

## Ahead-of-time schedule, release calendar and queueing

The daily schedule is generated ahead of release from the bank and
`content/schedule-config.json`, enforcing a 14-day per-preset cooldown on
item id, `factKey` and item+variant phrasing, same-day cross-preset exclusion,
active-date rules (`releaseDate || addedAt <= date`, `reviewAfter >= date`) and
an append-only frozen past (`frozenThrough`). The release calendar
(`content/release-calendar.json` + `schedule.releaseCalendar`) tracks queued
items with their `releaseDate` and first scheduled date; the shipped buffer is
82 future days against a 28-day target.

```bash
npm run questions:schedule            # rebuild schedule.json/js + release-calendar.json
npm run questions:schedule:check      # CI: generated schedule matches bank + validates
npm run questions:schedule:validate   # validate shipped manifest against current bank
npm run questions:queue -- --id <item-id> --release-date YYYY-MM-DD
npm run questions:sources             # source policy + EN/ES parity audit
```

- `queue.js` sets `releaseDate` on a reviewed published item, appends a
  `queue` entry to `content/rework-log.json`, rebuilds questions and
  regenerates schedule/calendar (frozen days preserved).
- Seeds/drafts/promote accept `releaseDate` / `--release-date YYYY-MM-DD`.
- `scripts/schedule.test.js` covers cooldown gates, immutability, release-date
  gating, queueing, legacy map and buffer target.
- Full source/verification/attribution/EN-ES policy:
  [`QUESTION_SOURCE_POLICY.md`](QUESTION_SOURCE_POLICY.md).

## Commands summary

```bash
npm run questions:validate          # schema/content/balance/EN-ES report (use -- --strict)
npm run questions:build             # compile bank → public/questions{,-legacy}.{js,json}
npm run questions:build -- --check  # CI drift check
npm run questions:schedule          # build frozen daily manifest + release calendar
npm run questions:schedule:check    # CI schedule drift + integrity check
npm run questions:queue -- --id <id> --release-date YYYY-MM-DD
npm run questions:sources           # source policy + EN/ES parity audit
npm run questions:generate          # seed → drafts + REVIEW.md (seed 2026)
npm run questions:promote -- --id <draft-id> --reviewer "Name"
npm run questions:rework -- --check            # audit (add --strict for CI gate)
npm run questions:rework -- --resize --target mc=20,magnitude=12,rarity=7
npm run questions:rework -- --apply --date YYYY-MM-DD [--retire id=reason]
npm run test:questions              # question pipeline test suite
npm test                            # syntax + logic + server + questions tests
```

All scripts accept `--help`.
