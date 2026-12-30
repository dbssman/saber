# Content source bank

This directory holds the editable question pipeline sources:

- `bank/mc.json`, `bank/magnitude.json`, `bank/rarity.json` — **source of truth** for the 90 published bilingual prompts (ids `mc-01..50`, `mag-01..24`, `rar-01..16`) with metadata (`status`, `source`, `difficulty`, `addedAt`). Edit these files, never `public/questions.js`.
- `seeds/*.json` — curated bilingual fact seeds for the deterministic draft generator (6 demo seeds; see `seeds/README.md`).
- `drafts/` — generated, **unpublished** draft questions + `REVIEW.md` checklist. Drafts never ship until a human reviews, fact-checks and promotes them into `bank/`.
- `rework-log.json` — append-only log of rework operations (mc option balancing, retirements).

Runtime files `public/questions.js` and `public/questions.json` are generated from `bank/`:

```bash
npm run questions:validate
npm run questions:build
npm run questions:generate
npm run questions:rework -- --check --strict
npm test
```

See [`docs/QUESTIONS_PIPELINE.md`](../docs/QUESTIONS_PIPELINE.md) for schemas, commands, the seed → draft → review → publish workflow, rework/resize operations and the editorial/fact-check policy.
