#!/usr/bin/env node
/* Saber — deterministic question draft generator (zero dependencies, Node 18+).
   Reads curated bilingual fact seeds from content/seeds/*.json and writes
   reviewable drafts to content/drafts/<kind>.json plus REVIEW.md.
   Drafts never ship until reviewed and promoted into content/bank/.
   CLI: node scripts/questions/generate.js --seed 2026 --out content/drafts [--seeds content/seeds] [--check] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');

const GENERATOR_VERSION = 1;
const SUPPORTED_KINDS = ['mc', 'magnitude'];

function nonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isBilingual(v) {
  return v && typeof v === 'object' && nonEmptyString(v.en) && nonEmptyString(v.es);
}

function normalizeSeed(raw, fileLabel, index) {
  const errors = [];
  const where = fileLabel + ' seed[' + index + ']';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { errors: [where + ': seed is not an object'] };
  }
  const kind = raw.kind;
  if (!SUPPORTED_KINDS.includes(kind)) {
    return { errors: [where + ': unsupported kind ' + JSON.stringify(kind) + ' (supported: ' + SUPPORTED_KINDS.join(', ') + ')'] };
  }
  if (!nonEmptyString(raw.category)) errors.push(where + ': missing category');
  if (!nonEmptyString(raw.source) || !/^https?:\/\/\S+$/i.test(raw.source)) {
    errors.push(where + ': source must be a real http(s) URL');
  }
  if (raw.difficulty !== undefined && (!Number.isInteger(raw.difficulty) || raw.difficulty < 1 || raw.difficulty > 3)) {
    errors.push(where + ': difficulty must be an integer 1-3 when present');
  }
  if (!isBilingual(raw.question)) errors.push(where + ': question must have non-empty en and es');
  if (!isBilingual(raw.explain)) errors.push(where + ': explain must have non-empty en and es');

  const seed = {
    kind,
    category: raw.category,
    source: raw.source,
    difficulty: raw.difficulty === undefined ? 2 : raw.difficulty,
    question: raw.question,
    explain: raw.explain,
    file: fileLabel,
    index
  };

  if (kind === 'mc') {
    if (!isBilingual(raw.correct)) errors.push(where + ': correct must have non-empty en and es');
    if (!Array.isArray(raw.distractors) || raw.distractors.length < 3) {
      errors.push(where + ': distractors must be an array of at least 3 bilingual options');
    } else {
      raw.distractors.forEach((d, di) => {
        if (!isBilingual(d)) errors.push(where + ': distractor[' + di + '] must have non-empty en and es');
      });
      // Normalized uniqueness across correct + distractors (both languages, per option).
      const seen = new Map();
      const candidates = [raw.correct].concat(raw.distractors);
      candidates.forEach((opt, oi) => {
        if (!isBilingual(opt)) return;
        const own = new Set();
        for (const lang of ['en', 'es']) {
          const norm = lib.normalizeText(opt[lang]);
          if (!norm) errors.push(where + ': option[' + oi + '] ' + lang + ' normalizes to empty');
          else own.add(norm);
        }
        own.forEach((norm) => {
          if (seen.has(norm) && seen.get(norm) !== oi) {
            errors.push(where + ': duplicate normalized option "' + norm + '" (options ' + seen.get(norm) + ' and ' + oi + ')');
          } else if (!seen.has(norm)) {
            seen.set(norm, oi);
          }
        });
      });
    }
    seed.correct = raw.correct;
    seed.distractors = raw.distractors;
  } else {
    if (typeof raw.answer !== 'number' || !isFinite(raw.answer) || raw.answer <= 0) {
      errors.push(where + ': answer must be a positive finite number');
    }
    if (!isBilingual(raw.unit)) errors.push(where + ': unit must have non-empty en and es');
    if (!isBilingual(raw.hint)) errors.push(where + ': hint must have non-empty en and es');
    seed.answer = raw.answer;
    seed.unit = raw.unit;
    seed.hint = raw.hint;
  }

  return errors.length ? { errors } : { seed };
}

/** Read all seeds from `seedsDir/*.json` (sorted by filename). Returns `{ seeds, errors, files }`. */
function loadSeeds(seedsDir) {
  const dir = path.resolve(seedsDir);
  const errors = [];
  const seeds = [];
  if (!fs.existsSync(dir)) {
    return { seeds, errors: ['Seeds directory not found: ' + dir], files: [] };
  }
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  if (!names.length) errors.push('No seed JSON files found in ' + dir);
  for (const name of names) {
    let data;
    try {
      data = lib.readJson(path.join(dir, name));
    } catch (err) {
      errors.push(name + ': invalid JSON — ' + err.message);
      continue;
    }
    let list;
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.seeds)) list = data.seeds;
    else if (data && typeof data === 'object' && data.kind) list = [data];
    else {
      errors.push(name + ': expected {version, seeds:[...]}, an array of seeds, or a single seed object');
      continue;
    }
    list.forEach((raw, idx) => {
      const res = normalizeSeed(raw, name, idx);
      if (res.errors) errors.push.apply(errors, res.errors);
      else seeds.push(res.seed);
    });
  }
  return { seeds, errors, files: names };
}

function parseSeed(seedRaw) {
  return /^-?\d+$/.test(String(seedRaw)) ? Number(seedRaw) : String(seedRaw);
}

/** Expand one validated seed into a draft item using a deterministic PRNG. */
function expandSeed(seed, seedValue) {
  const identity = [seed.kind, seed.category, lib.normalizeText(seed.question.en), lib.normalizeText(seed.question.es)].join('|');
  const idHash = lib.hash8(identity);
  const idPrefix = seed.kind === 'mc' ? 'mc' : 'mag';
  const id = idPrefix + '-draft-' + idHash;
  const rng = lib.seededRng(String(seedValue) + ':' + seed.kind + ':' + idHash);
  const generatedFrom = {
    seed: seedValue,
    file: seed.file,
    index: seed.index,
    seedHash: idHash
  };

  if (seed.kind === 'mc') {
    // Deterministic distractor selection (keeps 3 if more provided) then option shuffle.
    const pool = lib.shuffle(seed.distractors, rng).slice(0, 3);
    const entries = [seed.correct].concat(pool).map((text, i) => ({
      isCorrect: i === 0,
      text: { en: text.en, es: text.es }
    }));
    const shuffled = lib.shuffle(entries, rng);
    const correct = shuffled.findIndex((e) => e.isCorrect);
    return {
      id,
      category: seed.category,
      status: 'draft',
      source: seed.source,
      difficulty: seed.difficulty,
      correct,
      question: { en: seed.question.en, es: seed.question.es },
      options: shuffled.map((e) => e.text),
      explain: { en: seed.explain.en, es: seed.explain.es },
      generatedFrom
    };
  }

  return {
    id,
    category: seed.category,
    status: 'draft',
    source: seed.source,
    difficulty: seed.difficulty,
    answer: seed.answer,
    unit: { en: seed.unit.en, es: seed.unit.es },
    question: { en: seed.question.en, es: seed.question.es },
    hint: { en: seed.hint.en, es: seed.hint.es },
    explain: { en: seed.explain.en, es: seed.explain.es },
    generatedFrom
  };
}

function renderDraftBank(kind, seedValue, items) {
  return JSON.stringify({
    version: 1,
    kind,
    generatedBy: 'scripts/questions/generate.js',
    seed: seedValue,
    items
  }, null, 2) + '\n';
}

function bulletList(options) {
  return options.map((o) => '“' + o.en + '” / “' + o.es + '”').join(' · ');
}

function renderReviewMarkdown(seedValue, itemsByKind) {
  const lines = [];
  lines.push('# Question drafts — review checklist');
  lines.push('');
  lines.push('Generated by `node scripts/questions/generate.js --seed ' + seedValue + '`.');
  lines.push('Deterministic output: re-running with the same seed and seed files reproduces this file byte-for-byte.');
  lines.push('');
  lines.push('**Drafts never ship.** Every draft must be reviewed by a human, fact-checked against its source,');
  lines.push('copy-edited in both EN and ES, then promoted to `content/bank/` with `scripts/questions/promote.js`');
  lines.push('and rebuilt with `npm run questions:build`. Do not edit `public/questions.js` directly.');
  lines.push('');
  const kinds = KINDS_IN_ORDER.filter((k) => itemsByKind[k] && itemsByKind[k].length);
  for (const kind of kinds) {
    const items = itemsByKind[kind];
    lines.push('## ' + kind + ' (' + items.length + ' draft' + (items.length === 1 ? '' : 's') + ')');
    lines.push('');
    for (const item of items) {
      lines.push('### ' + item.id);
      lines.push('');
      lines.push('- [ ] Fact verified against the source: ' + item.source);
      lines.push('- [ ] English copy reviewed (clear, concise, ≤ 160 chars for the prompt)');
      lines.push('- [ ] Spanish copy reviewed (idiomatic, not a literal translation)');
      if (kind === 'mc') {
        lines.push('- [ ] Distractors plausible and unambiguous; exactly one correct answer: “' +
          item.options[item.correct].en + '” / “' + item.options[item.correct].es + '”');
      } else {
        lines.push('- [ ] Numeric answer and unit checked: ' + item.answer + ' ' +
          item.unit.en + ' / ' + item.unit.es);
        lines.push('- [ ] Hint range brackets the answer without giving it away');
      }
      lines.push('- [ ] Difficulty (' + item.difficulty + ') and category (`' + item.category + '`) confirmed');
      lines.push('- [ ] Promote: `node scripts/questions/promote.js --id ' + item.id + ' --reviewer "Your Name"`');
      lines.push('');
      lines.push('**Question (EN):** ' + item.question.en);
      lines.push('');
      lines.push('**Question (ES):** ' + item.question.es);
      lines.push('');
      if (kind === 'mc') {
        lines.push('**Correct:** “' + item.options[item.correct].en + '” / “' + item.options[item.correct].es + '”');
        lines.push('');
        lines.push('**Options:** ' + bulletList(item.options));
      } else {
        lines.push('**Answer:** ' + item.answer + ' ' + item.unit.en + ' / ' + item.unit.es);
        lines.push('');
        lines.push('**Hint (EN):** ' + item.hint.en);
        lines.push('');
        lines.push('**Hint (ES):** ' + item.hint.es);
      }
      lines.push('');
      lines.push('**Explain (EN):** ' + item.explain.en);
      lines.push('');
      lines.push('**Explain (ES):** ' + item.explain.es);
      lines.push('');
      const from = item.generatedFrom
        ? 'from seed file `' + item.generatedFrom.file + '` #' + item.generatedFrom.index
        : 'manually authored draft';
      lines.push('_Meta: category `' + item.category + '` · difficulty ' + item.difficulty + ' · ' + from + '_');
      lines.push('');
    }
  }
  if (!kinds.length) {
    lines.push('_No drafts generated._');
    lines.push('');
  }
  return lines.join('\n');
}

const KINDS_IN_ORDER = ['mc', 'magnitude'];

/** Generate drafts in memory. Returns `{ ok, errors, seed, itemsByKind, files }`. */
function generateDrafts(options) {
  const opts = options || {};
  const seedValue = parseSeed(opts.seed === undefined ? '2026' : opts.seed);
  const seedsDir = path.resolve(opts.seedsDir || lib.DEFAULT_PATHS.seeds);
  const loaded = loadSeeds(seedsDir);
  const errors = loaded.errors.slice();
  const itemsByKind = { mc: [], magnitude: [] };
  const seenIds = new Map();

  for (const seed of loaded.seeds) {
    const item = expandSeed(seed, seedValue);
    if (seenIds.has(item.id)) {
      errors.push('duplicate draft id ' + item.id + ' (same question in ' + seenIds.get(item.id) + ' and ' + seed.file + ')');
      continue;
    }
    seenIds.set(item.id, seed.file);
    const itemErrors = [];
    validator.validateItem(seed.kind, item, itemErrors, []);
    // Drafts are intentionally not published yet; check only the content fields we can validate now.
    const structural = itemErrors.filter((e) => !/requires a source|requires integer difficulty|requires addedAt/.test(e));
    if (structural.length) {
      structural.forEach((e) => errors.push(seed.file + ' seed[' + seed.index + ']: ' + e));
      continue;
    }
    itemsByKind[seed.kind].push(item);
  }

  const files = {};
  if (!errors.length) {
    for (const kind of KINDS_IN_ORDER) {
      if (itemsByKind[kind].length) {
        files[kind + '.json'] = renderDraftBank(kind, seedValue, itemsByKind[kind]);
      }
    }
    files['REVIEW.md'] = renderReviewMarkdown(seedValue, itemsByKind);
  }
  return { ok: errors.length === 0, errors, seed: seedValue, itemsByKind, files };
}

function writeDraftFiles(files, outDir) {
  const dir = path.resolve(outDir);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of Object.keys(files).sort()) {
    fs.writeFileSync(path.join(dir, name), files[name]);
  }
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/generate.js [--seed 2026] [--seeds content/seeds] [--out content/drafts] [--check]\n');
    return 0;
  }
  const seed = args.get('seed', '2026');
  const seedsDir = args.get('seeds', lib.DEFAULT_PATHS.seeds);
  const outDir = args.get('out', lib.DEFAULT_PATHS.drafts);
  const check = args.has('check');
  const gen = generateDrafts({ seed, seedsDir, outDir });
  if (!gen.ok) {
    process.stderr.write('Draft generation failed:\n');
    gen.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  const counts = KINDS_IN_ORDER.filter((k) => gen.itemsByKind[k].length)
    .map((k) => k + ' ' + gen.itemsByKind[k].length).join(' · ');
  if (check) {
    const dir = path.resolve(outDir);
    const stale = [];
    for (const name of Object.keys(gen.files).sort()) {
      let cur = null;
      try { cur = fs.readFileSync(path.join(dir, name), 'utf8'); } catch (e) { cur = null; }
      if (cur !== gen.files[name]) stale.push(name);
    }
    if (stale.length) {
      process.stderr.write('Draft files are stale: ' + stale.join(', ') + '\nRun `npm run questions:generate` to regenerate.\n');
      return 1;
    }
    process.stdout.write('ok questions:generate --check — drafts match seeds (' + counts + ')\n');
    return 0;
  }
  writeDraftFiles(gen.files, outDir);
  process.stdout.write('ok questions:generate — wrote ' + Object.keys(gen.files).sort().join(', ') +
    ' to ' + path.relative(process.cwd(), path.resolve(outDir)) + ' (' + counts + ')\n');
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  GENERATOR_VERSION,
  SUPPORTED_KINDS,
  loadSeeds,
  normalizeSeed,
  expandSeed,
  renderDraftBank,
  renderReviewMarkdown,
  generateDrafts,
  writeDraftFiles,
  main
};
