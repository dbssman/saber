# Answer units & number formats

Goal 2 of the production readiness plan: estimate questions with convertible
units give players a unit selector next to the answer input and accept natural
EN/ES number formats. Pure logic lives in `public/logic.js` (browser + Node,
zero dependencies); tests are in `tests/units.test.js`.

Count-like estimates (`beats`, `people`, `neurons`, `Earths`, `member states`,
…) have no dimension and keep the previous behaviour: a static unit pill and no
conversion.

## Unit registry

Each dimension has a base unit and a fixed list of canonical unit ids. Every
unit stores an exact factor to the dimension base (`value_in_base = value *
factor`), plus bilingual short labels/symbols and a long name:

```js
L.UNITS.km // { id: 'km', dimension: 'length', factor: 1000,
           //   label: { en: 'km', es: 'km' }, symbol: { en: 'km', es: 'km' },
           //   name: { en: 'kilometre', es: 'kilómetro' } }
L.DIMENSIONS.length // { id: 'length', baseUnit: 'm', base: 'm',
                    //   units: ['mm', 'cm', 'm', 'km', 'mi', 'ft'], ... }
```

| Dimension | Base | Unit ids (display order) | Factors to base | Notes |
|---|---|---|---|---|
| `length` | `m` | `mm`, `cm`, `m`, `km`, `mi`, `ft` | 0.001, 0.01, 1, 1000, 1609.344, 0.3048 | international mile/foot |
| `mass` | `g` | `g`, `kg`, `t`, `lb`, `oz` | 1, 1000, 1 000 000, 453.59237, 28.349523125 | metric tonne = 1000 kg |
| `time` | `s` | `s`, `min`, `h`, `day`, `year` | 1, 60, 3600, 86400, 31 557 600 | year = 365.25 days |
| `volume` | `L` | `mL`, `L`, `m3`, `gal` | 0.001, 1, 1000, 3.785411784 | `gal` is the US liquid gallon, labelled **gal (US)** / **gal (EE. UU.)** |
| `area` | `m²` (`m2`) | `m2`, `km2`, `ha`, `mi2`, `acre` | 1, 1 000 000, 10 000, 2 589 988.110336, 4046.8564224 | international acre/square mile |
| `speed` | `m/s` (`ms`) | `ms`, `kmh`, `mph`, `kn` | 1, 1000/3600, 1609.344/3600, 1852/3600 | labels `m/s`, `km/h`, `mph`, `kn` |

Exports in `public/logic.js`:

- `UNITS`, `DIMENSIONS`, `unitInfo(id)`, `unitLabel(id, lang)`
- `unitsForItem(item)` → array of unit ids in registry order. Optional
  `item.allowedUnits` narrows the list; invalid/empty lists fall back to the
  whole dimension.
- `itemDimension(item)` → dimension id or `null`. Uses `item.dimension` when it
  is a known dimension, otherwise infers from `item.unit.en` / `item.unit.es`
  (`km`, `m`, `litres`/`litros` → `L`, `s`, `km/h`, `min`, `g`, `kg`, `m²`,
  `km²`, …). Count-like units are not in the map and resolve to `null`.
- `itemBaseUnit(item)` → the item's canonical unit id (the unit its `answer` is
  stored in, e.g. `km`, `L`, `kmh`, `km2`), or `null` for count items.
- `convertUnit(value, fromId, toId)` → `value * from.factor / to.factor`;
  returns `NaN` for unknown units, cross-dimension requests or non-finite input.
- `convertToItemUnit(value, fromUnitId, item)` → converts to the item's
  canonical unit; a null/empty `fromUnitId` means the value is already in the
  canonical unit; count items pass values through unchanged.
- `resolveMagnitudeGuess(raw, unitId, item, lang)` → see below.

## Estimate answer flow

`resolveMagnitudeGuess(raw, unitId, item, lang)` parses `raw` with
`parseNumber(raw, lang)` and validates a finite result `> 0`:

```js
// item mag-06: answer 505, unit 'km', dimension 'length'
L.resolveMagnitudeGuess('505,000', 'm', item, 'en')
// {
//   ok: true, value: 505, entered: 505000, unitId: 'm', raw: '505,000'
// }
```

- `value` is always in the item's canonical unit and is what `magPoints(guess,
  answer)` scores — so `2,000 m` and `2 km` score identically on a km question.
- `entered` is the parsed number in the selected unit; `unitId` is the selected
  unit (or the item's canonical unit when the selector is absent/invalid); for
  count items `unitId` is `null`.
- Invalid numbers return `ok: false`, `error: 'formErrMag'`; non-positive
  estimates return `error: 'formErrMagRange'` (both keys are in EN/ES `i18n`).
- `magPoints` itself is unchanged (5 within 1.15×, 4 within 1.5×, 3 within
  2.5×, 2 within 5×, 1 within 10×, else 0).

Stored answers (`run.answers[idx]`) for estimates are:

```js
{ kind: 'mag', id, pts, max: 5, guess /* canonical */, entered, unitId,
  raw /* original input string */ }
```

Blitz timeouts keep the existing shape `{ kind: 'mag', id, pts: 0, max: 5,
guess: null, timeout: true }`, and older saved answers without `entered` /
`unitId` still render (their `guess` is treated as canonical). Challenge and
share links still encode only the score.

## Accepted number formats (`parseNumber`)

Grammar (returns `NaN` for anything else):

- Optional leading `+`/`-` (negatives parse; estimates reject `<= 0`).
  Unicode minus `−` is normalised.
- Plain EN/ES numbers: `384,400`, `384.400`, `2,5`, `2.5`, `1,000,000`,
  `1.234,56`, `1,234.56`, `86.000.000.000`.
  - A single separator with exactly three digits after it and a non-zero
    integer part of 1–3 digits is thousands grouping (`384,400` → 384400,
    `1.000` → 1000); otherwise it is a decimal separator (`2,5` → 2.5,
    `0.500` → 0.5, `1234,567` → 1234.567). Both separators: the last one is
    the decimal separator; grouping groups must be 3 digits.
  - Leading/trailing decimal marks work: `.5` / `,5` → 0.5; `2.` / `2,` → 2.
- Space thousands grouping using regular space, NBSP (`\u00A0`), narrow NBSP
  (`\u202F`), thin space (`\u2009`), etc.: `1 000`, `1 000 000`, `12 345`,
  `1 234,56`. Malformed grouping like `1 2` is rejected.
- Scientific notation: `1e6`, `1.5e6`, `1,5e6`, `2E3`, `1e-6`, plus
  `1.5 × 10^6`, `1.5 x 10^6`, `1.5*10^6`, `1,5 × 10^6`.
- Fractions: `1/2`, `3/4`, mixed `1 1/2`, `2 3/4`, sign `-1 1/2`; vulgar
  fractions `½`, `¼`, `¾`, `⅓`, `⅔` (and `⅕`–`⅞`) alone or mixed (`1½`,
  `1 ½`).
- Suffix multipliers, case-insensitive, attached or separated by a space:

| Suffix | Multiplier | Examples |
|---|---|---|
| `k`, `thousand`, `mil` | ×10³ | `1.5k`, `3 thousand`, `4 mil` |
| `m`, `million`, `millón`, `millones` | ×10⁶ | `2,5 M`, `3 millones`, `1 millón` |
| `bn`, `b`, `billion`, `millardo(s)`, `mil millones` | ×10⁹ | `2b`, `2 bn`, `2 billion`, `1,5 mil millones` |
| `billón`, `billones`, `trillion` | ×10¹² | `2 billones` (ES), `1 trillion` (EN) |

  `billion` (10⁹) and `billón` (10¹²) are kept apart; `mil millones` is 10⁹
  as in Spanish. Unknown suffixes (`12 km`, `2 zillion`) are rejected.

- Rejected: empty/whitespace, `abc`, `NaN`, `Infinity`, `1/0`, `1..2`,
  `1,,2`, `--5`, malformed groups.

## UI behaviour

- In `renderPlay()` an estimate question with a convertible unit renders
  `<select id="mag-unit">` beside `#mag-input`, populated from
  `unitsForItem(item)` and defaulting to `itemBaseUnit(item)`. It has
  `aria-label` from `unitAria` (`Answer unit` / `Unidad de la respuesta`),
  shares the input row height (62 px) and fits at 390 px (the US gallon label
  stays fully readable). Count-like items keep the static `.input-unit` pill
  with no select.
- The selected unit is stored per question in `run._draftUnit`; the draft text
  in `run._draftMag` (existing behaviour). Both reset on the next question /
  new run and survive validation errors, hint reveal, language switches and
  in-place DOM morphs (`render()` syncs the select value after painting).
- When the selected unit differs from the item's canonical unit and the input
  is a valid positive number, `#mag-equiv` shows the live conversion, e.g.
  `= 505 km` (template `magEquiv: '= {value} {unit}'`). It is updated by input
  / change listeners on the text node only, so focus and caret never move;
  empty or invalid input hides it. It is also recalculated after re-renders.
- On submit the app calls `resolveMagnitudeGuess`; failures set `formError`
  (`formErrMag` / `formErrMagRange`) and preserve the input and unit.
- Feedback shows the guess in the unit the player entered plus the canonical
  equivalent when different (`505,000 m (= 505 km)`), and the actual value in
  the item's canonical unit. The Dive Log uses the same display helper for
  `mag` answers. Results, share text and challenge links are unchanged (score
  only).

## Adding dimensions to new estimate questions

1. In `content/bank/magnitude.json`, set `unit` to a recognised unit text
   (prefer symbols such as `km`, `m/s`, `km²`, `litres`, `min`, `kg`, `L`).
2. If the unit is convertible, add `"dimension": "<id>"` with one of
   `length`, `mass`, `time`, `volume`, `area`, `speed`. Count-like items
   (answers that count things) omit `dimension`.
3. Run `npm run questions:build` — the compiler copies `dimension` to
   `public/questions.js` / `public/questions.json` only when present in the
   source item (the exact runtime key order remains `id, category, answer,
   unit, [dimension], question, hint, explain`).
4. Run `npm run questions:validate -- --strict` (or `node
   scripts/questions/validate.js --strict`). The validator:
   - errors on an unknown `dimension` value;
   - warns when a convertible-looking unit (`km`, `litres`, `m²`, …) has no
     `dimension`, or when a declared dimension does not match the unit text;
   - stays clean on the current bank (all 19 convertible estimates declare
     their dimension; the 5 count estimates do not).
5. Run `npm test` (includes `tests/units.test.js`, which checks every bank
   magnitude item with a dimension resolves to a selectable canonical unit and
   validates strictly).
