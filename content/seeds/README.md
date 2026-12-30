# Fact seeds

Curated, bilingual fact seeds for `scripts/questions/generate.js`. Seeds are
inputs for **drafts** only — they never ship directly. A human must review and
fact-check each generated draft before promoting it into `content/bank/`.

## File shape

Each `content/seeds/*.json` file may be `{ "version": 1, "seeds": [ ... ] }`,
a bare array of seeds, or a single seed object. The generator reads files in
sorted filename order and requires real `http(s)` source URLs.

## Multiple-choice seed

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

- `distractors`: at least 3 bilingual options; if more are given the generator
  selects 3 deterministically.
- `correct` and `distractors` must be unique after normalization (both
  languages, per option).
- `difficulty` is optional (1–3, default 2).

## Magnitude (estimate) seed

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

- `answer`: positive finite number in the canonical unit.
- `unit`, `hint`, `explain`, `question`: bilingual non-empty `{ en, es }`.

## Running

```bash
node scripts/questions/generate.js --seed 2026 --out content/drafts
node scripts/questions/generate.js --seed 2026 --out content/drafts --check
```

Same seed + same seed files ⇒ byte-identical drafts and `REVIEW.md`.
See [`docs/QUESTIONS_PIPELINE.md`](../../docs/QUESTIONS_PIPELINE.md) for the
review and promotion workflow.
