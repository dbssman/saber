# Saber — question source, verification and attribution policy

Status: **active**, 2026-12-31. Applies to every published question in
`content/bank/` and every new seed/draft in the pipeline. Complements
[`QUESTIONS_PIPELINE.md`](QUESTIONS_PIPELINE.md),
[`QUESTION_BANK_EXPANSION.md`](QUESTION_BANK_EXPANSION.md) and
[`DAILY_ROTATION.md`](DAILY_ROTATION.md).

Saber's trust promise is simple: every question has a real, checkable source,
a named human review, and matching English + Spanish wording. This document
defines which references are acceptable, how facts are verified and attributed,
how source links are stored and shown in the app, and how EN/ES parity is
enforced.

---

## 1. Acceptable sources

### 1.1 Source hierarchy

Use the strongest source that directly supports the exact claim. When two
levels disagree, the higher level wins and the lower one is not cited as the
sole reference.

| Tier | Source type | Examples | When to use |
|---|---|---|---|
| **1 — Primary / official** | Government statistics institutes, official registries, space agencies, courts/legislatures, official museums/archives, international organisations, official sports federations/leagues, standards bodies | `ine.es` / INEbase, Eurostat, UN, NASA, ESA, NOAA, BOE, Congreso de los Diputados, IGN, UNESCO World Heritage Centre, IOC/Olympics, FIFA, World Athletics, ISO, IAU, official film academies/archives, club/league sites, museum sites (Prado, etc.) | Default for statistics, populations, records, geography, Spain facts, law, space, sport, awards and anything time-sensitive |
| **2 — Reputable encyclopaedic reference** | Britannica, established national encyclopaedias, well-maintained reference works | `britannica.com`, `whc.unesco.org`, `ethnologue.com`, `nobelprize.org` | General knowledge context; **Wikipedia is a pointer only** — verify the cited source or add a second independent reference |
| **3 — Reputable journalism / specialist press** | Established news organisations, trade publications, official film/music databases | Major newspapers, BBC/Reuters/AP, official festival/film databases | Culture release facts, filmography, music releases, event history where no primary registry exists |

Rules:

- **Primary sources dominate** for changing statistics, population figures,
  sports records, Spain institutional facts and legal/territorial facts.
- **Two-source rule** for: changing statistics, contested or disputed claims,
  sports records, awards/records that could be disputed, and any fact a reader
  could reasonably challenge. The second source is stored in `source2` (or both
  URLs are recorded in the review note and `source2`).
- **Wikipedia is acceptable as a pointer, not as the only verification** for
  new items. Never ship a new item with only an English Wikipedia URL unless a
  human reviewer has checked the cited reference behind it and recorded the
  check in `reviewNote`/`source2`.
- **Local-language sources are preferred for local facts** (Spanish official
  sources for Spain questions: INE, BOE, Congreso, IGN, ministry/museum sites).
- **Read the source on the day of review.** Record `sourceAccessedAt` as
  `YYYY-MM-DD`. A URL that exists is not verification: the page must actually
  support the prompt, answer, distractors and explanation.

### 1.2 Unacceptable sources

Do not use as the fact reference:

- AI-generated content, model memory or chat transcripts;
- user-generated / editable wikis other than Wikipedia used as a pointer as
  above, forums, Reddit, Quora, social media posts, content farms, SEO listicles;
- undated blogs, press releases without a primary document, dead links, or
  search-result pages (link to the specific page, not a search query);
- image-only pages that cannot be verified by a reviewer, unless a snapshot is
  archived and cited;
- a different fact that happens to be on the same page (cite the page that
  supports the exact answer, not a generic country/entity page if a more
  specific section/table exists).

### 1.3 Diversity and reuse targets

- At least **8 distinct authoritative source domains** across the published
  bank (`npm run questions:sources` reports the current list).
- No single domain above **50%** of published items per kind, and Wikipedia
  under **50%** overall. (The legacy backlog is reported honestly by the audit;
  new items must not worsen it.)
- Do not reuse the same source URL for more than **2 published items** without
  a review note explaining why (e.g. a shared table legitimately supporting
  two distinct facts).
- Every distinct fact gets a stable **`factKey`** (`entity:property:qualifier`,
  e.g. `planet:jupiter:largest`, `country:brazil:population:2025`). Duplicate
  `factKey`s across items are a policy breach unless they are intentional
  cross-kind variants and documented.

---

## 2. Verification workflow

1. **Author** a bilingual seed or draft with `source`, `sourceTitle {en,es}`,
   `sourceAccessedAt`, `factKey`, `asOf` (for time-sensitive facts),
   `reviewAfter` (expiry date), optional `source2`, `sourceSnapshotUrl`,
   `languageReview`.
2. **Fact-check (reviewer A).** Open the source URL on the review day; verify
   the exact numbers, units, date, spelling and scope. Check that every
   distractor is false and every rarity answer is genuinely valid. Fill
   `reviewedByFact`/`reviewNote` if useful.
3. **Bilingual edit (reviewer B, fluent Spain Spanish).** Check both languages
   for tone, idiom, punctuation, units and semantic parity. Record
   `languageReview: ["en","es"]`.
4. **Promote** with `scripts/questions/promote.js` (reviewer name/date are
   recorded; drafts never ship).
5. **Queue** the reviewed item for a future release date with
   `npm run questions:queue -- --id <id> --release-date YYYY-MM-DD` (or
   `--release-date` on promote). The scheduler only uses an item from its
   `releaseDate` (default `addedAt`) until `reviewAfter`.
6. **Schedule** regeneration freezes new days into `public/schedule.json`;
   past days are never rewritten.

### Time-sensitive facts

- Any fact that can change (populations, records, office-holders, membership,
  prices, rankings) requires `asOf` (reference year/date) in the explanation
  or prompt and a `reviewAfter` date (typically +12 months; shorter for fast
  moving records).
- The scheduler excludes items after `reviewAfter` from future schedules, and
  `source-audit` reports expired items.
- If an item is found wrong after publication, **retire it** with a reason
  (`rework.js --apply --retire id=reason`). Retirement affects future days
  only; archived days and old challenge links keep resolving through the
  legacy bundle (see §5).

### Attribution and licensing

- Write original wording. Do not copy encyclopaedia sentences.
- If an explanation is closely derived from Wikipedia (CC BY-SA), keep the
  attribution link in `source`/`sourceTitle` and do not imply endorsement.
- Names of works, places and organisations use their established Spanish form
  in the ES copy (original title in parentheses when helpful).
- No images are embedded in questions; if that changes, record the licence in
  the item and review it separately.

---

## 3. Item metadata (stored in `content/bank/<kind>.json`)

| Field | Type | Required for published | Meaning |
|---|---|---|---|
| `source` | URL (`http(s)`) | **yes** | Primary reference URL supporting the exact fact |
| `sourceTitle` | `{en, es}` | policy target (backfill backlog) | Human-readable citation shown in-app (e.g. "INE — Population figures") |
| `sourceAccessedAt` | `YYYY-MM-DD` | **yes** (verified on review day) | Date the reviewer checked the source |
| `source2` | URL | two-source cases | Second independent reference |
| `sourceSnapshotUrl` | URL | optional | Wayback/archive snapshot for fragile pages |
| `factKey` | string | policy target | Stable entity+property key; scheduler cooldown unit |
| `asOf` | string | time-sensitive facts | Reference date/year for the fact |
| `reviewAfter` | `YYYY-MM-DD` or `null` | time-sensitive facts | Expiry date after which the scheduler stops using it |
| `reviewedBy` / `reviewedAt` | string / date | **yes** | Human fact-checker and promotion date |
| `reviewedByFact` / `reviewNote` | optional | optional | Extra audit trail |
| `languageReview` | `["en","es"]` | recommended | Language sign-off languages |
| `releaseDate` | `YYYY-MM-DD` | optional | First date the item may enter a scheduled daily (defaults to `addedAt`) |
| `variants` | `[{en,es}]` | optional | Alternate phrasings; scheduler picks and freezes the wording index |
| `addedAt` | `YYYY-MM-DD` | **yes** | Entered the bank |
| `retiredAt` / `retiredReason` | date / string | set on retire | Retirement effective date; old links keep resolving via legacy map |
| `sharedSource` | boolean | shared authoritative tables | Marks items that intentionally cite the same authoritative table for >2 distinct facts (e.g. NIST, IANA tzdb, PubChem periodic table); `source-audit` reports these separately from unacknowledged URL reuse |
| `provenance` | object | sourced-pipeline items | Pipeline version, dataset, fact id, template, cited source URLs + licences, generation date and automated cross-check method/result (`automated: true` records automated verification, not human review) |

Run `npm run questions:sources` for the live audit (domains, Wikipedia share,
metadata coverage, reused URLs, duplicate factKeys, expired `reviewAfter`,
EN/ES parity warnings). Add `--json` for machine-readable output and `--strict`
to fail on any policy gap (used as the launch-gate check once the legacy
backlog is cleared). Existing 254-item backlog currently shows partial
`sourceTitle`/`factKey` coverage and Wikipedia skew in two kinds; the audit
lists the exact gaps rather than hiding them.

---

## 4. How source links are stored and shown in-app

### Storage / compilation

- The **source of truth** is `content/bank/<kind>.json`. `source` and
  `sourceTitle` live on the bank item (see table above).
- `scripts/questions/build.js` projects only safe runtime fields into
  `public/questions.js` / `public/questions.json`: `source` (trimmed URL) and
  `sourceTitle {en,es}` when present (`lib.toRuntimeItem`). Editorial metadata
  (`reviewedBy`, `difficulty`, `addedAt`, `sourceAccessedAt`, `reviewAfter`,
  `releaseDate`, `asOf`, `factKey` is included only because runtime scheduling
  uses it) is not exposed unless needed; retired items are compiled into
  `public/questions-legacy.js` so old links keep their source too.
- Both runtime files are deterministic and checked by `questions:build
  --check`.

### In-app display

- Every answer feedback panel (`feedbackBodyHtml`) shows a **Source / Fuente**
  link after the explanation (including rarity prompts) pointing to the item's
  `source`; the visible label uses `sourceTitle` in the current language, or
  the source hostname when no title is recorded.
- The result breakdown (`renderResult`) shows the same source link under each
  question's label.
- Links open in a new tab with `rel="noopener noreferrer"`, are only rendered
  for `http(s)` URLs, and are safe-escaped (`sourceLinkHtml` in `public/app.js`).
  Copy lives in `public/i18n.js` (`sourceLabel`: "Source" / "Fuente").
- No "fact-checked" marketing claim is made while the audit still reports
  metadata gaps.

---

## 5. Retirements, archive and challenge links

- Published ids are never renumbered or reused.
- Retiring marks `status: "retired"`, `retiredAt` and `retiredReason`
  (`rework.js --apply --retire id=reason`), logs the action in
  `content/rework-log.json`, excludes the item from future schedules, and keeps
  the payload in `public/questions-legacy.js`.
- Past days in `public/schedule.json` are append-only (`frozenThrough`); the
  runtime resolves scheduled days from the manifest with the frozen item ids
  and phrasing variant indices, falling back to the legacy map for retired
  items. Challenge links encode the item ids (and `@vN` phrasing variant when
  non-zero) and resolve against the live bank first, then the legacy map.

---

## 6. EN/ES parity checks

Parity is authored, not machine-translated, and checked at three levels:

1. **Structurally required bilingual fields** (validator errors, always fail):
   every prompt/question, hint, explanation, unit, option, rarity answer and
   sourceTitle must have non-empty `en` and `es`; options/answers must have the
   same count in both languages because they are bilingual objects.
2. **Parity lint** (`validate.js` `checkParity`, warnings; promoted to errors
   under `--strict` in CI):
   - Spanish `?` must have an opening `¿`; Spanish `!` must have an opening `¡`;
   - Spanish prose must not use a decimal point where a decimal comma is
     expected (thousands separators such as `1.007 km` are allowed);
   - question/prompt/explain must not be identical EN/ES prose (proper nouns
     and short options are exempt);
   - rarity answers without a Spanish name are flagged.
   The current bank passes the parity lint clean (`source-audit` reports 0
   parity warnings).
3. **Human bilingual review**: a fluent Spain-Spanish editor checks semantic
   equivalence (same scope, same correct answer set, same explanation fact, no
   hints added in one language only), punctuation, number formatting (decimal
   comma, thousands dot/space, `%` with space in prose), dates and metric
   units. Record `languageReview: ["en","es"]`; a second reviewer fact-checks
   against the source.

Commands:

```bash
npm run questions:validate -- --strict   # schema + balance + EN/ES lint
npm run questions:sources                # source policy + parity audit
npm run questions:sources -- --strict    # launch gate (fails on gaps until backlog cleared)
```

---

## 7. Editorial checklist before promoting a question

- [ ] Source is Tier 1–3, directly supports the exact fact, opened on review day.
- [ ] `sourceTitle {en,es}`, `sourceAccessedAt`, `factKey`, `reviewedBy`,
      `reviewedAt` present; `source2` for two-source cases.
- [ ] Time-sensitive fact has `asOf` and `reviewAfter`; no expired item queued.
- [ ] Fact verified against the source by reviewer A; language polished by
      reviewer B; `languageReview` recorded.
- [ ] No near-duplicate prompt or reused `factKey`; source URL reused ≤ 2× or
      noted.
- [ ] Both languages semantically equivalent and punctuation/decimal lint clean.
- [ ] Queued with a release date (`releaseDate`) and scheduled via the
      schedule rebuild (never injected into a frozen day).
