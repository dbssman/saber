# Saber — scalable question-sourcing and generation pipeline

Status: **implemented**, 2026-12-31. Complements
[`QUESTION_SOURCE_POLICY.md`](QUESTION_SOURCE_POLICY.md),
[`QUESTION_BANK_EXPANSION.md`](QUESTION_BANK_EXPANSION.md),
[`QUESTIONS_PIPELINE.md`](QUESTIONS_PIPELINE.md) and
[`DAILY_ROTATION.md`](DAILY_ROTATION.md).

This document defines how Saber grows from a few hundred curated prompts to
thousands of vetted bilingual questions **and keeps producing more over time**
without copying encyclopaedia prose or publishing unverified facts.

```
content/sources/registry.json   (licences · terms · tiers · host allowlist · rate limits)
            │
            ▼  scripts/questions/pipeline/fetch.js
content/sources/snapshots/*.json  (auditable snapshots: URL + sha256 + fetchedAt + licence)
            │
            ▼  scripts/questions/pipeline/adapters/*.js
fact extraction  ── cites source URL + licence + accessedAt for every claim
            │
            ▼  scripts/questions/pipeline/core.js + wikidata.js
automated cross-checking (two-source / EN+ES Wikipedia / NASA vs JPL / dual tzdata / derivation)
            ├── verified fact ──▶ multiple kinds · categories · EN/ES phrasings ──▶ content/bank/*.json
            └── uncertain/conflict ──▶ content/review-queue/queue.json + REVIEW.md (never auto-published)
```

## 1. Primary data sources per category

Every network source is registered in `content/sources/registry.json` with its
licence, licence URL, terms link, access method, authority tier (1 primary,
2 encyclopaedic/structured reference, 3 specialist), attribution, allowed hosts,
rate limit, byte cap and refresh TTL. Only registered sources can be fetched.

| Category | Primary sources used | Licence / terms | Access | Cross-check |
|---|---|---|---|---|
| geography, world | REST Countries v3.1 repository export; World Bank Open Data (SP.POP.TOTL population, AG.SRF.TOTL.K2 surface area); Wikidata labels/claims | MPL-2.0 repo (attribution retained); CC BY 4.0 (World Bank); CC0 1.0 (Wikidata) | bulk-download + documented APIs | Population within 20% and area within 5% World Bank vs REST Countries; capitals/currencies/languages by set/name equality REST Countries vs Wikidata |
| science | PubChem Periodic Table JSON (NIH/NLM); Wikidata elements | Public domain (US Gov); CC0 1.0 | documented API | Symbol + atomic number exact match element-by-element; atomic mass agrees within 1%; group membership from PubChem dataset |
| space | NASA NSSDC Planetary Fact Sheet (metric); NASA/JPL Horizons API `OBJ_DATA=YES` | Public domain (NASA / NASA-JPL); public domain | public page (robots.txt checked) + documented API | Diameter within 5%, mass within 3%, orbital period within 3% between NASA NSSDC and JPL Horizons |
| biology | Wikidata species taxonomy; GBIF Species API backbone match | CC0 1.0; CC BY 4.0 | documented APIs | GBIF canonical name equals Wikidata taxon name and GBIF class equals Wikidata class |
| landmark | Wikidata World Heritage Sites (P1435=Q9259) with sitelink counts; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 (corroboration only, original wording) | documented APIs | Both EN and ES Wikipedia intros must mention the country claimed by Wikidata |
| film | Wikidata Academy Award for Best Picture winners; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 | documented APIs | Both EN and ES extracts must mention the Best Picture award; years/titles from Wikidata |
| history | Wikidata Nobel Peace Prize and Nobel Prize in Literature laureates; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 | documented APIs | Both EN and ES extracts must mention the prize |
| sport | Wikidata FIFA World Cup winners and Ballon d'Or winners; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 | documented APIs | EN + ES extracts must mention the cup/winner or Ballon d'Or |
| spain | Wikidata provinces of Spain, capitals, autonomous communities, sitelinks; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 | documented APIs | Both EN and ES extracts of each province must mention its capital and autonomous community |
| music | Wikidata musical works with composer (P86) + sitelinks; Wikipedia EN + ES extracts | CC0 1.0; CC BY-SA 4.0 | documented APIs | Both EN and ES extracts of the work must mention the composer |
| time | IANA Time Zone Database (public domain), computed in two independent tzdata implementations: Node ICU `Intl` and Python `zoneinfo` | Public domain (IANA tzdb) | local runtime | January and July 2027 UTC offsets must agree exactly between ICU and Python zoneinfo |
| everyday | Curated units from NIST SP 811 (public domain) and BIPM SI Brochure 9th ed. (CC BY 4.0) in `content/sources/curated/everyday.json` | Public domain; CC BY 4.0 | curated reference | Each conversion stores a NIST value and an independently derived value; both must agree within 1e-6 relative tolerance |

Deliberately **not** scraped: UNESCO `whc.unesco.org` (Cloudflare 403), Reddit,
BoardGameGeek and other blocked or non-licensed pages. No attempt is made to
bypass access controls; UNESCO facts come from Wikidata (CC0) corroborated by
both Wikipedia languages.

## 2. Safe ingestion path

`scripts/questions/pipeline/fetch.js` enforces:

- **Registry-only allowlist:** unknown source ids fail; each source declares
  `allowedHosts`, and every URL (including redirect targets) must be `https:`
  on an allowed host. No arbitrary URLs.
- **Polite client:** identifying `User-Agent`
  (`SaberQuestionPipeline/1.0 (+https://github.com/dbssman/saber; ...)`), no
  authentication, no cookies, 90 s timeout, per-source `maxBytes` cap and
  `rateLimitMs` throttling (Wikidata 1.5 s, GBIF 150 ms, Wikipedia 400 ms,
  NASA/JPL 0.4–1 s).
- **HTML pages:** `access: "public-page"` sources (NASA fact sheet) are checked
  against `robots.txt` before fetching; a disallow or 5xx robots response aborts
  the fetch. Documented JSON APIs are not treated as HTML scraping.
- **Snapshots for audit and reproducibility:** every response is stored under
  `content/sources/snapshots/<name>.json` with `sourceId`, `url`, `fetchedAt`,
  `license`, `terms`, `contentType`, `bytes` and `sha256`. Generation reads the
  committed snapshots offline; only `--refresh` performs network calls.
- **Licences & attribution:** licence and terms are recorded in the registry,
  on every fact claim, and in each generated item's `provenance.licenseNotes` /
  `provenance.sources`. Wording is original template copy; Wikipedia text is
  never copied — only used as an automated corroboration signal and cited via
  `source2`/provenance links.
- **Refresh cadence:** TTLs are documented per source (statistics 30 days,
  Wikidata/Wikipedia 30 days, science/space/GBIF 180 days, curated references
  365 days). Refresh with `npm run questions:pipeline -- --refresh` and commit
  the updated snapshots + regenerated batch.

## 3. Fact extraction with source citations

Each adapter extracts normalised facts into `content/facts/ledger.json` (and
per-dataset files `content/facts/<dataset>.json`). A fact record carries:

```jsonc
{
  "id": "country:ESP:capital",
  "dataset": "countries",
  "category": "geography",
  "entity": { "en": "Spain", "es": "España" },
  "property": "capital",
  "value": { "en": "Madrid", "es": "Madrid" },
  "sources": [
    { "sourceId": "restcountries", "url": "https://raw.githubusercontent.com/.../countriesV3.1.json", "license": "MPL-2.0" },
    { "sourceId": "wikidata", "url": "https://www.wikidata.org/wiki/Q29", "license": "CC0-1.0" }
  ],
  "crossCheck": { "method": "normalized-exact", "passed": true, "detail": "REST Countries capital \"Madrid\" matches Wikidata capital \"Madrid\"" },
  "accessedAt": "2026-12-31",
  "asOf": "2024"
}
```

Every published sourced item records `source`, `sourceTitle {en,es}`,
`sourceAccessedAt`, optional `source2`, `asOf` + `reviewAfter` for time-sensitive
facts, `factKey`, `reviewedBy`, `reviewedAt`, `languageReview: ["en","es"]` and
a `provenance` block (pipeline version, dataset, fact id, template, generation
date, license notes, cited source URLs with licences, and the cross-check
method/result). `sharedSource: true` marks items citing a shared authoritative
table (e.g. NIST, IANA tzdb, PubChem periodic table, Wikipedia list) for >2
distinct facts; `source-audit.js` reports those separately from unacknowledged
URL reuse.

## 4. Automated cross-checking and human review queue

A fact is **only generated** when its adapter's cross-check passes:

| Check method | Used by | Acceptance rule |
|---|---|---|
| `numeric-relative-20pct` | country population | World Bank 2024 vs REST Countries ≤ 20% |
| `numeric-relative-5pct` | country area, area sizing | World Bank vs REST Countries ≤ 5% |
| `normalized-exact` / `normalized-set-equality` | capitals, currencies, official languages | REST Countries vs Wikidata |
| `exact-match` / `numeric-relative-1pct` | elements identity, atomic masses | PubChem vs Wikidata |
| `internal-consistency` / `bidirectional-symmetry` | landlocked flag vs borders, land borders | self-consistent dataset relation |
| `nasa-factsheet-vs-jpl-horizons` | diameter, mass, orbital period | NASA NSSDC vs JPL Horizons tolerances |
| `gbif-class-match` | species class | GBIF canonical name + class vs Wikidata |
| `wikipedia-en-es-*` | heritage, film, history, sport, spain, music | non-empty EN **and** ES extract mention the claimed country/composer/prize/winner |
| `dual-tzdata-implementation` | time zones | ICU and Python zoneinfo UTC offsets agree exactly |
| `two-reference-exact` | everyday conversions / SI units | NIST value vs independent derivation within 1e-6 |

Anything failing or lacking a second source is written to
`content/review-queue/queue.json` (and `REVIEW.md`) with dataset, category,
reason, detail and source URL. **Queued facts are never published.** Current
batch: **246 pending entries** (18 countries, 13 species, 101 heritage, 41 film,
1 sport, 63 music, 31 history, 8 spain; note duplicate unresolved fact ids are
deduplicated).

Human workflow:

```bash
npm run questions:review-queue -- --list
npm run questions:review-queue -- --approve <id> --reviewer "Name" --note "verified against source"
npm run questions:review-queue -- --reject  <id> --reviewer "Name" --note "conflict confirmed"
npm run questions:review-queue -- --reset   <id> --reviewer "Name"
```

Decisions record `status`, `reviewedBy`, `reviewedAt`, `reviewNote`; the queue
files are updated in place and reviewed entries remain in history.

**Provenance honesty:** items created by this pipeline record
`reviewedBy: "Saber Sourced Pipeline (automated dual-source verification)"` and
`provenance.automated: true`. This is an automated verification sign-off, not a
claim of human review; human editorial spot-checks and the review queue handle
uncertain or disputed facts. Legacy 122 items keep their existing `Saber
Editorial` metadata and partial `sourceTitle`/`factKey` coverage (reported
honestly by `questions:sources`).

## 5. Multiple question types, categories and phrasings from one fact

The same verified fact feeds several generators, each with its own fact key
suffix and rendered bilingual template (so fact keys stay unique and the
scheduler's factKey cooldown works):

- **Element identity** (`element:H:identity`) → symbol-from-name MC,
  name-from-symbol MC, proton-count numeric, atomic-mass magnitude, atomic-mass
  ratio sizing, group-membership multi, and rarity lists (one-letter symbols,
  first 20 elements, discovered before 1800).
- **Country** (`country:ESP:capital`, `:population`, `:area`, `:currency`,
  `:language`) → capital MC + reverse MC, currency MC, language MC,
  population numeric, area magnitude, area-sizing comparisons, landlocked /
  euro / border multi, continent/letter/group rarity.
- **Space body** (`space:mars:physical`) → orbital-period numeric, surface
  gravity numeric, diameter magnitude, mass-ratio sizing, headline MC, property
  multi, planet rarity.
- **World Heritage site** (`heritage:Q…:country`) → country MC (primary category
  distributed across landmark/geography/world), country multi, country rarity.
- Film / Nobel / Ballon d'Or / composer / Spain province facts likewise generate
  two-way MC, numeric, multi and rarity items as applicable.
- **Phrasings:** generated items often carry `variants: [{en,es}, …]` alternate
  prompts that the frozen schedule resolves and freezes per slot.
- **Secondary categories:** items carry `categories` such as
  `["geography","world"]` so category-scoped rounds can include cross-topic
  questions without duplicate ids.

Selection enforces quality/balance automatically: strict per-item validation
(schema, lengths, EN/ES parity lint, dimension/unit compatibility), near-duplicate
Jaccard < 0.65 within a kind, exact cross-kind prompt dedupe, numeric-fact
signature dedupe, source URL reuse cap ≤2 (unless `sharedSource`), and a
**34% max category share per kind** (policy limit 40%, 6-point safety margin).
Correct-option positions are shuffled deterministically; the bank stays near
25/25/25/25.

## 6. Bilingual EN/ES parity

- Every template is authored as a native bilingual pair; no machine translation
  at generation time. Country/element/capital/currency/language/film/work titles
  use Wikidata EN + ES labels or Wikipedia ES titles; common names fall back to
  EN/ES Wikipedia article titles when Wikidata lacks a vernacular label.
- `validateItem` requires non-empty `en` and `es` for every question, option,
  hint, unit, explanation and rarity answer, and identical option/answer counts.
- `checkParity` (warnings → errors under `--strict`) rejects Spanish `?`/`!`
  without `¿`/`¡`, decimal points in Spanish prose (Spanish uses comma),
  identical EN/ES long prose, and missing Spanish rarity names. Numbers use
  locale formatting (`1,609.344` EN / `1.609,344` ES) and dates/units are
  localised per template.
- Generated items record `languageReview: ["en","es"]` for the template/lint
  pass; a fluent human editor can still refine copy in seeds/drafts.

## 7. Commands and batch result

```bash
npm run questions:pipeline               # fetch missing snapshots, verify, generate, balance, validate, write bank/facts/queue, rebuild public/
npm run questions:pipeline:check         # dry run against current bank + strict validation (CI-safe; uses snapshots)
npm run questions:pipeline -- --only countries,elements --dry-run
npm run questions:pipeline -- --refresh  # refresh all source snapshots first (network)
npm run questions:review-queue -- --list
npm run questions:sources                # source/licence/EN-ES audit
npm run questions:schedule               # rebuild frozen 90-day manifest after bank changes
npm run test:pipeline                    # pipeline regression tests (no network)
```

### 2026-12-31 batch report

- **Facts extracted & verified:** 2,391 facts across 12 datasets (971 countries,
  118 elements, 10 space bodies, 40 species, 448 heritage sites, 129 films, 62
  sport facts, 204 musical works, 257 Nobel laureate-years, 86 Spain facts, 34
  timezone cities, 32 everyday conversions).
- **Candidates:** 3,481 generated; 2,881 passed strict item validation;
  **2,770 selected and published** (plus 254 legacy = **3,024 total**).
- **Dropped before publish:** 521 near-duplicate, 48 duplicate numeric
  signature, 29 duplicate id, 2 validation (Spanish `!` in a work title;
  malformed option), 111 category-balance/source-cap/selection leftovers
  (2,881 valid − 2,770 selected).
- **Uncertain queue:** 246 pending human-review entries (not published).
- **Sources:** 32 distinct domains; Wikipedia share 10% overall (all kinds
  <50%); 9 acknowledged shared-table URLs; legacy gaps remain as reported:
  122 legacy items missing `sourceTitle`/`factKey`, 2 legacy cross-kind
  duplicate factKeys, 5 legacy source URLs reused >2×.

Final published counts **per type and category** (includes 254 legacy items;
sourced totals in parentheses where useful):

| Category | mc | multi | numeric | magnitude | sizing | rarity | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| geography | 303 | 14 | 180 | 28 | 18 | 15 | **558** |
| science | 229 | 46 | 120 | 34 | 22 | 7 | **458** |
| history | 389 | 7 | 86 | 2 | 1 | 32 | **517** |
| spain | 84 | 11 | 3 | 4 | 2 | 8 | **112** |
| world | 545 | 5 | 1 | 2 | 1 | 8 | **562** |
| space | 11 | 10 | 19 | 14 | 10 | 5 | **69** |
| biology | 55 | 6 | 2 | 4 | 3 | 4 | **74** |
| film | 72 | 5 | 57 | 2 | 1 | 14 | **151** |
| music | 145 | 14 | 1 | 2 | 1 | 5 | **168** |
| sport | 63 | 4 | 23 | 2 | 2 | 6 | **100** |
| landmark | 111 | 8 | 1 | 2 | 2 | 3 | **127** |
| time | 66 | 3 | 6 | 2 | 1 | 4 | **82** |
| everyday | 3 | 3 | 31 | 3 | 2 | 4 | **46** |
| **All** | **2,076** | **136** | **530** | **101** | **66** | **115** | **3,024** |

Every kind clears the Gate C 28-day pool targets (mc 112, multi 112, numeric
28, magnitude 56, sizing 28, rarity 112); strict validation, strict rework and
the 90-day frozen schedule all pass.

## 8. Extending the pipeline

1. Add a registry entry (licence, terms, tier, allowed hosts, rate limit, TTL).
2. Write an adapter in `scripts/questions/pipeline/adapters/<id>.js` that exports
   `{ id, build(ctx) }` and returns `{ facts, candidates, uncertain }` using
   `core.makeMc/makeMulti/makeNumeric/makeMagnitude/makeSizing/makeRarity`.
   Every fact must carry sources + an automated `crossCheck`; conflicts go to
   `uncertain` with reason/detail/source.
3. Register it in `run.js` `ADAPTERS`/`ADAPTER_ORDER`; add a fixture test to
   `tests/pipeline.test.js`.
4. Run `npm run questions:pipeline -- --refresh` (network), review the diff,
   update the review queue, run `questions:validate -- --strict`,
   `questions:rework -- --check --strict`, `questions:schedule`, and `npm test`.

Scheduling note: new items have `addedAt` equal to the run date and no future
`releaseDate`; the schedule generator freezes past days (`frozenThrough`) and
only changes unfrozen future days, preserving archives and challenge links.
