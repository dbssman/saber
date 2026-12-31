#!/usr/bin/env node
/* Saber — deterministic question draft generator (zero dependencies, Node 18+).
   Reads curated bilingual fact seeds from content/seeds/*.json and writes
   reviewable drafts to content/drafts/<kind>.json plus REVIEW.md.
   Supports all 6 question kinds: mc, multi, numeric, magnitude, sizing, rarity.
   Drafts never ship until reviewed and promoted into content/bank/.
   CLI: node scripts/questions/generate.js --seed 2026 --out content/drafts [--seeds content/seeds] [--check] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');

const GENERATOR_VERSION = 2;
const SUPPORTED_KINDS = lib.KINDS.slice();
const KINDS_IN_ORDER = lib.KINDS.slice();
const ID_PREFIX = {
  mc: 'mc',
  multi: 'mul',
  numeric: 'num',
  magnitude: 'mag',
  sizing: 'siz',
  rarity: 'rar'
};

function nonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isBilingual(v) {
  return v && typeof v === 'object' && nonEmptyString(v.en) && nonEmptyString(v.es);
}

function checkUniqueOptions(options, where, errors) {
  const seen = new Map();
  options.forEach((opt, oi) => {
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

  const seed = {
    kind,
    category: raw.category,
    source: raw.source,
    difficulty: raw.difficulty === undefined ? 2 : raw.difficulty,
    file: fileLabel,
    index
  };

  if (raw.categories !== undefined) {
    if (!Array.isArray(raw.categories) || !raw.categories.length) {
      errors.push(where + ': categories must be a non-empty array when present');
    } else {
      seed.categories = raw.categories.slice();
    }
  }
  if (raw.factKey !== undefined) {
    if (!nonEmptyString(raw.factKey)) errors.push(where + ': factKey must be a non-empty string when present');
    else seed.factKey = raw.factKey.trim();
  }
  if (raw.variants !== undefined) {
    if (!Array.isArray(raw.variants)) {
      errors.push(where + ': variants must be an array of bilingual {en, es} prompts');
    } else {
      raw.variants.forEach((v, vi) => {
        if (!isBilingual(v)) errors.push(where + ': variant[' + vi + '] must have non-empty en and es');
      });
      seed.variants = raw.variants.map((v) => ({ en: v.en, es: v.es }));
    }
  }
  if (raw.sourceTitle !== undefined) {
    if (!isBilingual(raw.sourceTitle)) errors.push(where + ': sourceTitle must have non-empty en and es');
    else seed.sourceTitle = { en: raw.sourceTitle.en, es: raw.sourceTitle.es };
  }
  if (raw.sourceAccessedAt !== undefined) seed.sourceAccessedAt = raw.sourceAccessedAt;
  if (raw.asOf !== undefined) seed.asOf = raw.asOf;
  if (raw.reviewAfter !== undefined) seed.reviewAfter = raw.reviewAfter;
  if (raw.releaseDate !== undefined) {
    if (typeof raw.releaseDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.releaseDate)) {
      errors.push(where + ': releaseDate must be YYYY-MM-DD');
    } else seed.releaseDate = raw.releaseDate;
  }
  if (raw.source2 !== undefined) {
    if (typeof raw.source2 !== 'string' || !/^https?:\/\/\S+$/i.test(raw.source2)) errors.push(where + ': source2 must be an http(s) URL');
    else seed.source2 = raw.source2;
  }
  if (raw.sourceSnapshotUrl !== undefined) {
    if (typeof raw.sourceSnapshotUrl !== 'string' || !/^https?:\/\/\S+$/i.test(raw.sourceSnapshotUrl)) errors.push(where + ': sourceSnapshotUrl must be an http(s) URL');
    else seed.sourceSnapshotUrl = raw.sourceSnapshotUrl;
  }
  if (raw.languageReview !== undefined) {
    if (!Array.isArray(raw.languageReview) || !raw.languageReview.length || raw.languageReview.some((l) => l !== 'en' && l !== 'es')) {
      errors.push(where + ': languageReview must be an array containing only "en"/"es"');
    } else seed.languageReview = raw.languageReview.slice();
  }

  if (kind === 'mc') {
    if (!isBilingual(raw.question)) errors.push(where + ': question must have non-empty en and es');
    if (!isBilingual(raw.explain)) errors.push(where + ': explain must have non-empty en and es');
    if (!isBilingual(raw.correct)) errors.push(where + ': correct must have non-empty en and es');
    if (!Array.isArray(raw.distractors) || raw.distractors.length < 3) {
      errors.push(where + ': distractors must be an array of at least 3 bilingual options');
    } else {
      raw.distractors.forEach((d, di) => {
        if (!isBilingual(d)) errors.push(where + ': distractor[' + di + '] must have non-empty en and es');
      });
      checkUniqueOptions([raw.correct].concat(raw.distractors), where, errors);
    }
    seed.question = raw.question;
    seed.explain = raw.explain;
    seed.correct = raw.correct;
    seed.distractors = raw.distractors;
  } else if (kind === 'multi') {
    if (!isBilingual(raw.question)) errors.push(where + ': question must have non-empty en and es');
    if (!isBilingual(raw.explain)) errors.push(where + ': explain must have non-empty en and es');
    const opts = Array.isArray(raw.options) ? raw.options : null;
    const correctIdx = Array.isArray(raw.correctIndexes) ? raw.correctIndexes : (Array.isArray(raw.correct) ? raw.correct : null);
    if (!opts || opts.length !== 4) {
      errors.push(where + ': multi seed requires exactly 4 bilingual options');
    } else {
      opts.forEach((o, oi) => {
        if (!isBilingual(o)) errors.push(where + ': option[' + oi + '] must have non-empty en and es');
      });
      checkUniqueOptions(opts, where, errors);
    }
    if (!correctIdx || correctIdx.length < 2 || correctIdx.length > 3) {
      errors.push(where + ': multi seed requires correctIndexes array with 2 or 3 indices');
    } else {
      const seenC = new Set();
      correctIdx.forEach((ci) => {
        if (!Number.isInteger(ci) || ci < 0 || ci > 3) errors.push(where + ': invalid correct index ' + ci);
        else if (seenC.has(ci)) errors.push(where + ': duplicate correct index ' + ci);
        else seenC.add(ci);
      });
    }
    seed.question = raw.question;
    seed.explain = raw.explain;
    seed.options = opts;
    seed.correctIndexes = correctIdx;
  } else if (kind === 'magnitude' || kind === 'numeric') {
    if (!isBilingual(raw.question)) errors.push(where + ': question must have non-empty en and es');
    if (!isBilingual(raw.explain)) errors.push(where + ': explain must have non-empty en and es');
    if (typeof raw.answer !== 'number' || !isFinite(raw.answer) || raw.answer <= 0) {
      errors.push(where + ': answer must be a positive finite number');
    }
    if (!isBilingual(raw.unit)) errors.push(where + ': unit must have non-empty en and es');
    if (!isBilingual(raw.hint)) errors.push(where + ': hint must have non-empty en and es');
    seed.question = raw.question;
    seed.explain = raw.explain;
    seed.answer = raw.answer;
    seed.unit = raw.unit;
    seed.hint = raw.hint;
    if (raw.dimension !== undefined && raw.dimension !== null) seed.dimension = raw.dimension;
  } else if (kind === 'sizing') {
    if (!isBilingual(raw.question)) errors.push(where + ': question must have non-empty en and es');
    if (!isBilingual(raw.explain)) errors.push(where + ': explain must have non-empty en and es');
    if (typeof raw.answer !== 'number' || !isFinite(raw.answer) || raw.answer <= 0) {
      errors.push(where + ': answer must be a positive finite number');
    }
    if (typeof raw.min !== 'number' || !isFinite(raw.min) || raw.min <= 0) {
      errors.push(where + ': min must be a positive finite number');
    }
    if (typeof raw.max !== 'number' || !isFinite(raw.max) || raw.max <= raw.min) {
      errors.push(where + ': max must be a finite number greater than min');
    }
    if (typeof raw.answer === 'number' && typeof raw.min === 'number' && typeof raw.max === 'number' &&
        (raw.answer < raw.min || raw.answer > raw.max)) {
      errors.push(where + ': answer must lie between min and max');
    }
    if (!isBilingual(raw.unit)) errors.push(where + ': unit must have non-empty en and es');
    if (!isBilingual(raw.hint)) errors.push(where + ': hint must have non-empty en and es');
    seed.question = raw.question;
    seed.explain = raw.explain;
    seed.answer = raw.answer;
    seed.min = raw.min;
    seed.max = raw.max;
    seed.unit = raw.unit;
    seed.hint = raw.hint;
  } else if (kind === 'rarity') {
    if (!isBilingual(raw.prompt)) errors.push(where + ': prompt must have non-empty en and es');
    if (!isBilingual(raw.hint)) errors.push(where + ': hint must have non-empty en and es');
    if (!Array.isArray(raw.answers) || raw.answers.length < 5) {
      errors.push(where + ': rarity seed requires at least 5 answers');
    } else {
      raw.answers.forEach((a, ai) => {
        if (!isBilingual(a)) errors.push(where + ': answer[' + ai + '] must have non-empty en and es');
        if (!Number.isInteger(a && a.tier) || a.tier < 2 || a.tier > 5) {
          errors.push(where + ': answer[' + ai + '] tier must be an integer 2-5');
        }
      });
    }
    seed.prompt = raw.prompt;
    seed.hint = raw.hint;
    seed.answers = raw.answers;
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

function attachMeta(item, seed) {
  if (seed.categories) item.categories = seed.categories.slice();
  if (seed.factKey) item.factKey = seed.factKey;
  if (seed.variants) item.variants = seed.variants.map((v) => ({ en: v.en, es: v.es }));
  if (seed.sourceTitle) item.sourceTitle = { en: seed.sourceTitle.en, es: seed.sourceTitle.es };
  if (seed.sourceAccessedAt) item.sourceAccessedAt = seed.sourceAccessedAt;
  if (seed.asOf) item.asOf = seed.asOf;
  if (seed.reviewAfter !== undefined) item.reviewAfter = seed.reviewAfter;
  if (seed.releaseDate) item.releaseDate = seed.releaseDate;
  if (seed.source2) item.source2 = seed.source2;
  if (seed.sourceSnapshotUrl) item.sourceSnapshotUrl = seed.sourceSnapshotUrl;
  if (seed.languageReview) item.languageReview = seed.languageReview.slice();
  return item;
}

/** Expand one validated seed into a draft item using a deterministic PRNG. */
function expandSeed(seed, seedValue) {
  const promptObj = seed.kind === 'rarity' ? seed.prompt : seed.question;
  const identity = [seed.kind, seed.category, lib.normalizeText(promptObj.en), lib.normalizeText(promptObj.es)].join('|');
  const idHash = lib.hash8(identity);
  const id = ID_PREFIX[seed.kind] + '-draft-' + idHash;
  const rng = lib.seededRng(String(seedValue) + ':' + seed.kind + ':' + idHash);
  const generatedFrom = {
    seed: seedValue,
    file: seed.file,
    index: seed.index,
    seedHash: idHash
  };

  if (seed.kind === 'mc') {
    const pool = lib.shuffle(seed.distractors, rng).slice(0, 3);
    const entries = [seed.correct].concat(pool).map((text, i) => ({
      isCorrect: i === 0,
      text: { en: text.en, es: text.es }
    }));
    const shuffled = lib.shuffle(entries, rng);
    const correct = shuffled.findIndex((e) => e.isCorrect);
    return attachMeta({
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
    }, seed);
  }

  if (seed.kind === 'multi') {
    const correctSet = new Set(seed.correctIndexes);
    const entries = seed.options.map((text, i) => ({
      isCorrect: correctSet.has(i),
      text: { en: text.en, es: text.es }
    }));
    const shuffled = lib.shuffle(entries, rng);
    const correct = [];
    shuffled.forEach((e, i) => { if (e.isCorrect) correct.push(i); });
    return attachMeta({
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
    }, seed);
  }

  if (seed.kind === 'magnitude' || seed.kind === 'numeric') {
    const out = {
      id,
      category: seed.category,
      status: 'draft',
      source: seed.source,
      difficulty: seed.difficulty,
      answer: seed.answer,
      unit: { en: seed.unit.en, es: seed.unit.es }
    };
    if (seed.dimension !== undefined) out.dimension = seed.dimension;
    out.question = { en: seed.question.en, es: seed.question.es };
    out.hint = { en: seed.hint.en, es: seed.hint.es };
    out.explain = { en: seed.explain.en, es: seed.explain.es };
    out.generatedFrom = generatedFrom;
    return attachMeta(out, seed);
  }

  if (seed.kind === 'sizing') {
    return attachMeta({
      id,
      category: seed.category,
      status: 'draft',
      source: seed.source,
      difficulty: seed.difficulty,
      answer: seed.answer,
      min: seed.min,
      max: seed.max,
      unit: { en: seed.unit.en, es: seed.unit.es },
      question: { en: seed.question.en, es: seed.question.es },
      hint: { en: seed.hint.en, es: seed.hint.es },
      explain: { en: seed.explain.en, es: seed.explain.es },
      generatedFrom
    }, seed);
  }

  // rarity
  const answers = seed.answers.map((a) => {
    const copy = { en: a.en, es: a.es, tier: a.tier };
    if (Array.isArray(a.aliases) && a.aliases.length) copy.aliases = a.aliases.slice();
    if (Array.isArray(a.synonyms) && a.synonyms.length) copy.synonyms = a.synonyms.slice();
    return copy;
  });
  return attachMeta({
    id,
    category: seed.category,
    status: 'draft',
    source: seed.source,
    difficulty: seed.difficulty,
    prompt: { en: seed.prompt.en, es: seed.prompt.es },
    hint: { en: seed.hint.en, es: seed.hint.es },
    answers,
    generatedFrom
  }, seed);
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
      } else if (kind === 'multi') {
        const correctLabels = item.correct.map((ci) => '“' + item.options[ci].en + '”').join(', ');
        lines.push('- [ ] Multiple-correct set verified (' + item.correct.length + '/4): ' + correctLabels);
      } else if (kind === 'rarity') {
        lines.push('- [ ] Valid answer list complete (' + item.answers.length + ' answers) with EN/ES aliases and calibrated tiers 2–5');
      } else if (kind === 'sizing') {
        lines.push('- [ ] Relative ratio and bounds checked: ' + item.answer + ' ' + item.unit.en + ' (range ' + item.min + '–' + item.max + ')');
      } else {
        lines.push('- [ ] Numeric answer and unit checked: ' + item.answer + ' ' +
          item.unit.en + ' / ' + item.unit.es);
        lines.push('- [ ] Hint range brackets the answer without giving it away');
      }
      const catLabel = Array.isArray(item.categories) && item.categories.length > 1
        ? item.categories.join(', ')
        : item.category;
      lines.push('- [ ] Difficulty (' + item.difficulty + ') and category (`' + catLabel + '`) confirmed');
      lines.push('- [ ] Promote: `node scripts/questions/promote.js --id ' + item.id + ' --reviewer "Your Name"`');
      lines.push('');
      if (kind === 'rarity') {
        lines.push('**Prompt (EN):** ' + item.prompt.en);
        lines.push('');
        lines.push('**Prompt (ES):** ' + item.prompt.es);
        lines.push('');
        lines.push('**Hint (EN):** ' + item.hint.en);
        lines.push('');
        lines.push('**Hint (ES):** ' + item.hint.es);
        lines.push('');
        lines.push('**Answers (' + item.answers.length + '):** ' + item.answers.slice(0, 8).map((a) => a.en + ' (T' + a.tier + ')').join(', ') +
          (item.answers.length > 8 ? ', …' : ''));
      } else {
        lines.push('**Question (EN):** ' + item.question.en);
        lines.push('');
        lines.push('**Question (ES):** ' + item.question.es);
        lines.push('');
        if (kind === 'mc') {
          lines.push('**Correct:** “' + item.options[item.correct].en + '” / “' + item.options[item.correct].es + '”');
          lines.push('');
          lines.push('**Options:** ' + bulletList(item.options));
        } else if (kind === 'multi') {
          lines.push('**Correct:** ' + item.correct.map((ci) => '“' + item.options[ci].en + '” / “' + item.options[ci].es + '”').join(' · '));
          lines.push('');
          lines.push('**Options:** ' + bulletList(item.options));
        } else if (kind === 'sizing') {
          lines.push('**Answer:** ' + item.answer + ' ' + item.unit.en + ' / ' + item.unit.es + ' (bounds ' + item.min + '–' + item.max + ')');
          lines.push('');
          lines.push('**Hint (EN):** ' + item.hint.en);
          lines.push('');
          lines.push('**Hint (ES):** ' + item.hint.es);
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
      }
      lines.push('');
      const from = item.generatedFrom
        ? 'from seed file `' + item.generatedFrom.file + '` #' + item.generatedFrom.index
        : 'manually authored draft';
      lines.push('_Meta: category `' + catLabel + '` · difficulty ' + item.difficulty +
        (item.factKey ? ' · factKey `' + item.factKey + '`' : '') + ' · ' + from + '_');
      lines.push('');
    }
  }
  if (!kinds.length) {
    lines.push('_No drafts generated._');
    lines.push('');
  }
  return lines.join('\n');
}

/** Generate drafts in memory. Returns `{ ok, errors, seed, itemsByKind, files }`. */
function generateDrafts(options) {
  const opts = options || {};
  const seedValue = parseSeed(opts.seed === undefined ? '2026' : opts.seed);
  const seedsDir = path.resolve(opts.seedsDir || lib.DEFAULT_PATHS.seeds);
  const loaded = loadSeeds(seedsDir);
  const errors = loaded.errors.slice();
  const itemsByKind = {};
  for (const k of KINDS_IN_ORDER) itemsByKind[k] = [];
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
  KINDS_IN_ORDER,
  ID_PREFIX,
  loadSeeds,
  normalizeSeed,
  expandSeed,
  renderDraftBank,
  renderReviewMarkdown,
  generateDrafts,
  writeDraftFiles,
  main
};
