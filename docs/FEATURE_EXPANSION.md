# Saber — feature expansion: categories, question types, game modes & presets

Status: **implemented** (all phases below shipped on `main`). This document is the source of
truth for the new data model, scoring rules and UX vocabulary. All copy is bilingual EN/ES
(natural Spain Spanish for ES), all frontend additions stay dependency-free and
static-host friendly, and server persistence uses the custom PostgreSQL backend.

Shipped bank: **122 published prompts** — `mc` 50, `multi` 14, `numeric` 10, `magnitude` 24,
`sizing` 8, `rarity` 16. New banks live in `content/bank/{multi,numeric,sizing}.json` and are
compiled by `npm run questions:build`; `--strict` validation and the rework audit are clean.
Pure logic + engine tests live in `tests/features.test.js`; content/preset coverage is in
`tests/logic.test.js` and `tests/questions.test.js`; UI wiring + copy + migration checks are
in `tests/features.test.js` as well.

## 1. Goals

1. **Categories** — pick a single category (Geography, Science, History, Spain, …) or a mixed
   general round instead of always drawing from the whole bank.
2. **Question types** — keep the classic mix (single-choice trivia, Fermi/estimation, name-one)
   and add multiple-correct, numeric free-entry with closeness feedback, and Magnetoodle-style
   sizing questions.
3. **Opt-in game modes** — appear only when relevant to the chosen round:
   turn-based duels (Trivial Pursuit style), Golden Bullet sudden-death sections and an
   answer-grid/board mode built on prompts with many valid answers.
4. **Accessible presets** — one-tap recipes (General trivia, Geography trivia, Geography classic
   with Fermi + rarity, Full mix, Classic, Naming) plus a future-ready model for custom user
   presets and single-run or multi-day tournaments.

## 2. Question types (data model)

Bank files live in `content/bank/` and are validated/compiled by `scripts/questions/*` into
`public/questions.{js,json}`. Every item keeps the existing editorial fields (`id, category,
status, source, difficulty, addedAt, explain`). Mix entries use the short kind alias in
parentheses; the bank kind is the file name.

| Bank kind (`KINDS`) | Mix alias | Interaction | Scoring (0–5) | Runtime item |
|---|---|---|---|---|
| `mc` | `mc` | Single choice, 4 options, one correct index | +5 if correct, else 0 | existing |
| `multi` (`new`) | `multi` | Select all correct options (4 options, 2–3 correct); must match the exact set | +5 exact set, else 0 | `{id, category, correct:[idx…], question, options, explain}` |
| `numeric` (`new`) | `numeric` | Numeric free entry (number grammar shared with estimates: `48,6 millones`, `203M`, `42.195`) with closeness feedback | relative error: ≤2% 5 · ≤10% 4 · ≤25% 3 · ≤50% 2 · ≤100% 1 · else 0 | `{id, category, answer, unit, [dimension], question, hint, explain}` |
| `magnitude` | `mag` | Fermi / order-of-magnitude estimate, optional convertible units | factor bands: ≤1.15× 5 · ≤1.5× 4 · ≤2.5× 3 · ≤5× 2 · ≤10× 1 | existing |
| `sizing` (`new`) | `sizing` | Magnetoodle-style relative size: a log-scale slider + readout, answer is a positive ratio | factor bands, same as Fermi | `{id, category, answer, min, max, unit, question, hint, explain}` |
| `rarity` | `rarity` | Open name-one prompt with many curated valid answers, tiered by rarity | 2–5 by answer tier | existing |

**Where do population / estimation questions fit?** By *type* they are `numeric` (factual
number with closeness feedback) or `magnitude` (Fermi estimate), never a separate category. By
*topic* they carry the normal category (`geography`, `spain`, `world`, …) so a Geography round
can include “population of Brazil” alongside Geography trivia, Fermi estimates and name-one
prompts. This keeps category = subject and question type = interaction orthogonal and lets
presets mix them freely.

### Numeric vs Fermi (why two kinds)

- `magnitude` / Fermi rewards order-of-magnitude reasoning and keeps the existing factor
  bands (within 1.15× = 5 … within 10× = 1). It can carry convertible units.
- `numeric` rewards factual recall with a reasonable margin of error and uses relative error
  bands instead (so 48.6 M vs 48.6 M is 5 even if the guess is 48 M or 49 M). It shares the
  number parser and unit-conversion helpers (`resolveMagnitudeGuess`) so inputs like
  `48,6 millones` and `42.195 km` work identically.

### Sizing (Magnetoodle-style)

`sizing` asks “how many times bigger/heavier/longer is X than Y?”. The answer is a positive
ratio bounded by the item’s `min`/`max` (e.g. `0.5`–`30`). The UI maps a native range slider
(0–1000) exponentially between min and max, shows a live readout (with the item’s unit, e.g.
`× longer`) and scores with the Fermi factor bands. It is keyboard accessible (arrow keys)
and needs no external assets.

## 3. Categories

Canonical ids (already used by the bank and i18n `cat_*` keys), in picker order:

`geography, science, history, spain, world, space, biology, film, music, sport, landmark, time, everyday`

- A preset declares `categories: ['*']` (general/mixed) or a list of category ids (e.g.
  `['geography']`). The home UI catalog is strictly separated: current presets
  (`PRESET_CATALOG_IDS`: Classic, Full mix, Trivia only, Naming) are all category-agnostic
  (`['*']`), question types are displayed as their own breakdown, and category is a separate
  picker. Only 1–2 presets show on the main screen; the rest live behind **More presets**.
- The home **Category** picker lets a player choose `General` (all categories) or one category.
  A specific category overrides the preset’s default filter for that run (so “Classic” +
  “History” is a History classic round). If a scoped category lacks enough items for the
  requested recipe, remaining slots are filled adaptively from other unused items in that same
  category (never silently pull from unrelated categories); the UI shows the real per-type
  counts and a shorter-round note so it is clear what will play.

## 4. Presets

A preset is a declarative, deterministic recipe of 8 prompts (40 points max, matching the
existing daily/challenge format):

```json
{
  "id": "geo-classic",
  "name": { "en": "Geography classic", "es": "Geografía clásica" },
  "desc": { "en": "…", "es": "…" },
  "categories": ["geography"],
  "counts": { "mc": 3, "numeric": 1, "mag": 2, "rarity": 2 },
  "pattern": ["mc", "numeric", "rarity", "mc", "mag", "mc", "rarity", "mag"],
  "daily": true,
  "builtin": true
}
```

Built-in presets (ids are stable; `classic` and `naming` keep their legacy behaviour and seeds).
The UI catalog (`PRESET_CATALOG_IDS`) hides the two legacy category-baked presets and migrates
old `geo-trivia`/`geo-classic` selections (and synced settings) to `general`/`classic` +
`geography`; legacy ids still resolve for old challenge links and tournaments.

| id | Name (EN / ES) | Categories | Mix | UI |
|---|---|---|---|---|
| `classic` | Classic / Clásica | all | 4 mc · 2 mag · 2 rarity | Featured on home |
| `full` | Full mix / Ronda completa | all | 2 mc · 1 multi · 1 numeric · 1 mag · 1 sizing · 2 rarity | Featured on home |
| `general` | Trivia only / Solo trivia | all | 4 mc · 4 multi | More presets |
| `naming` | Naming / Nombra uno | all | 2 mc · 2 mag · 4 rarity | More presets |
| `geo-trivia` | Geography trivia / Trivia de geografía | geography (legacy) | 4 mc · 4 multi | Legacy alias → Trivia only + Geography |
| `geo-classic` | Geography classic / Geografía clásica | geography (legacy) | 3 mc · 1 numeric · 2 mag · 2 rarity | Legacy alias → Classic + Geography |

Determinism: daily mixes use `saber:daily:<presetId>[:<category>]:<YYYY-MM-DD>`; legacy
`classic`/`naming` general days keep the original `saber:daily:<preset>:<date>` seed and draw
order, so old daily results and archive entries stay reproducible. Practice/Blitz/game modes
draw with the same builder from a random RNG.

### Custom user presets & tournaments (future-ready, locally playable now)

- `validateCustomPreset(raw)` normalises/validates `{ id?, name:{en,es}|string, categories,
  counts|pattern, modes? }`; custom presets are 8-prompt recipes (same max 40 points) so
  challenge links, daily storage and result screens work unchanged.
- `validateTournament(raw, customPresets)` models `{ id, name:{en,es}, presetId, category,
  days (1–14; 1 = single quick run), startDate }`. Day *n* uses
  `startDate + (n-1)` days as the deterministic daily seed, so every participant/device in a
  tournament gets the same round for that day.
- Stored locally in `localStorage` (`saber.v1`: `customPresets`, `tournaments`) for offline play
  and synced to the custom backend when signed in: `src/sync.js` + `GET/POST /api/sync` persist
  them in PostgreSQL tables `user_presets` and `tournaments` (`src/migrations/001_init.sql`,
  owner-scoped by session user). See [BACKEND.md](BACKEND.md).

## 5. Game modes (opt-in, hot-seat, pure engines in `public/logic.js`)

Modes only appear when relevant to the current mix (`modesForMix`):
`turn` and `golden` need ≥2 prompts; `grid` requires at least one `rarity` prompt with ≥5
valid answers.

### Turn-based duel (Trivial Pursuit style)

- Two players alternate turns. On each turn the active player picks one of the remaining
  categories (auto-picked when only one remains), answers one unused prompt from that category,
  scores its points and earns the category **wedge** when `pts ≥ 4` (full/near-full credit).
- After the 8 prompts (or fewer if the mix is shorter), the higher score wins; ties are ties.
- Engine: `createTurnGame(mix, players)`, `turnAvailableCategories`, `turnPickCategory`,
  `turnAutoPick`, `turnAnswer(state, mix, ans)`, `turnContinue(state, mix)`, `gameWinners`.

### Golden Bullet (sudden-death sections)

- The mix is split into 2 sections (or the configured count). One player is the *shooter*:
  they keep answering prompts in the section, banking points into a shared **pot**.
- A correct answer adds its points to the pot; a wrong answer (or skip) ends the section and
  the **other player wins the whole pot**.
- If the shooter clears the last prompt of the section, the shooter keeps the pot.
- Roles swap for the next section; highest total after all sections wins.
- Engine: `createGoldenGame(mix, players, sections)`, `goldenAnswer(state, mix, ans)`,
  `goldenContinue(state, mix)`.

### Answer grid / board

- Uses a `rarity` prompt with many valid answers as a board of hidden tiles (one per valid
  answer, grouped as a grid). Players alternate typing valid answers.
- A valid, not-yet-found answer claims that tile for the player (worth the answer’s rarity
  tier, 2–5), keeps the turn and reveals it on the board. A wrong answer, an already-found
  answer or a pass loses the turn.
- The board ends when every valid answer is found, or when both players fail on consecutive
  turns (both remaining answers are then revealed). Most points/tiles wins.
- Engine: `createGridGame(item, players)`, `gridGuess(state, item, raw)`.

All mode runs are practice-style (they never modify the daily streak) and reuse the same
question input/feedback components as solo play. Mode results show both players’ scores,
wedges/sections/tiles and a rematch button.

## 6. Runtime module map

- `public/logic.js` — kinds registry, categories, preset engine, custom preset/tournament
  validators, new scoring helpers (`multiPoints`, `numericPoints`, `numericError`,
  `sizingPoints`, `sizingValueAt`, `sizingTFor`), mode engines, generalized `simulateDive`.
- `content/bank/{multi,numeric,sizing}.json` + `scripts/questions/*` — schema validation,
  compiler output (`questions.js`/`questions.json`) and rework/audit support.
- `public/app.js`, `public/i18n.js`, `public/styles.css` — preset & category picker, new
  question inputs/feedback, mode setup/play/result screens, custom preset builder and
  tournament cards, all copy in EN/ES.
- `src/groups.js` — live rooms stay on the two 90-prompt legacy presets (`classic`/`naming`);
  new kinds are solo/game-mode only until live-room UI supports them.
- `public/sw.js` — bump cache version; no new runtime files are required.

## 7. Implementation phases (atomic commits)

1. `docs: design categories, question types, game modes and presets` — this document.
2. `feat(logic): add categories, presets, new scoring and game-mode engines` — pure logic +
   `tests/features.test.js` using synthetic fixtures.
3. `feat(content): add multi, numeric and sizing banks with pipeline support` — new bank
   files, validator/compiler/audit changes, compiled runtime data, content/scoring tests.
4. `feat(ui): add category and preset picker, new question types and game modes` — app UI,
   i18n EN/ES, CSS, SW bump, UI tests.
5. `feat(presets): add local custom preset builder and tournaments` — builder/tournament UI,
   local persistence, custom backend sync schema + docs/tests.
6. `docs: document shipped feature expansion` — README/report updates after verification.

All six phases are implemented: custom presets and single-run/multi-day tournaments are
playable locally from the home screen (`My presets & tournaments`), persisted in
`localStorage` (`saber.v1.customPresets` / `saber.v1.tournaments`), and synced to the custom
backend (`user_presets` / `tournaments` tables via `/api/sync`) when signed in. Game modes are
reachable from the home **Game modes · opt-in** cards (only compatible modes are shown for the
chosen preset, e.g. the answer grid appears only when the mix includes a `rarity` prompt).
