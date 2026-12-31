#!/usr/bin/env node
/* Saber — promote a reviewed draft into the published bank (zero dependencies).
   Moves one validated draft from content/drafts/<kind>.json into
   content/bank/<kind>.json with status "published" + reviewedAt/reviewedBy,
   removes it from the draft queue, refreshes REVIEW.md and rebuilds public/.
   CLI: node scripts/questions/promote.js --id mc-draft-xxxxxxxx --reviewer "Name" [--date YYYY-MM-DD] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');
const builder = require('./build');
const generator = require('./generate');

const KINDS = lib.KINDS;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function readDraftFile(file) {
  if (!fs.existsSync(file)) return null;
  const raw = lib.readJson(file);
  if (!raw || !Array.isArray(raw.items)) return null;
  return raw;
}

/**
 * Promote a draft by id. options: { id, reviewer, date, draftsDir, bankDir, publicDir, rebuild }
 * Returns { ok, errors, warnings, kind, item }.
 */
function promote(options) {
  const opts = options || {};
  const errors = [];
  const date = opts.date || today();
  const reviewer = opts.reviewer;
  const id = opts.id;
  const releaseDate = opts.releaseDate;
  if (!id) errors.push('--id is required');
  if (!reviewer || !String(reviewer).trim()) errors.push('--reviewer is required');
  if (!isValidDate(date)) errors.push('--date must be YYYY-MM-DD');
  if (releaseDate !== undefined && releaseDate !== null && releaseDate !== '') {
    if (!isValidDate(releaseDate)) errors.push('--release-date must be YYYY-MM-DD');
  }
  if (errors.length) return { ok: false, errors, warnings: [] };

  const draftsDir = path.resolve(opts.draftsDir || lib.DEFAULT_PATHS.drafts);
  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);

  const draftFiles = {};
  let found = null;
  for (const kind of KINDS) {
    const file = path.join(draftsDir, kind + '.json');
    const data = readDraftFile(file);
    draftFiles[kind] = data;
    if (!data) continue;
    const idx = data.items.findIndex((it) => it && it.id === id);
    if (idx !== -1) {
      if (found) {
        errors.push('draft id ' + id + ' appears in multiple draft files');
      } else {
        found = { kind, file, data, idx, item: data.items[idx] };
      }
    }
  }
  if (!found && !errors.length) {
    errors.push('draft not found: ' + id + ' (looked in ' + draftsDir + '/{' + KINDS.join(',') + '}.json)');
  }
  if (errors.length) return { ok: false, errors, warnings: [] };

  const { kind, file, data, idx, item } = found;
  if (item.status !== 'draft') {
    return { ok: false, errors: ['item ' + id + ' is not a draft (status: ' + JSON.stringify(item.status) + ')'], warnings: [] };
  }
  if (!item.source || !/^https?:\/\/\S+$/i.test(item.source)) {
    return { ok: false, errors: ['draft ' + id + ' has no valid source URL; fact-check and fix the draft before promoting'], warnings: [] };
  }

  const addedAt = item.addedAt || date;
  const effectiveReleaseDate = (releaseDate && String(releaseDate)) || item.releaseDate;
  if (effectiveReleaseDate !== undefined && !isValidDate(effectiveReleaseDate)) {
    return { ok: false, errors: ['releaseDate must be YYYY-MM-DD'], warnings: [] };
  }
  if (effectiveReleaseDate && effectiveReleaseDate < addedAt) {
    return { ok: false, errors: ['releaseDate ' + effectiveReleaseDate + ' cannot be before addedAt ' + addedAt], warnings: [] };
  }
  const published = { id: item.id, category: item.category, status: 'published', source: item.source,
    difficulty: item.difficulty, addedAt, reviewedAt: date, reviewedBy: String(reviewer).trim() };
  if (effectiveReleaseDate) published.releaseDate = effectiveReleaseDate;
  for (const key of Object.keys(item)) {
    if (['id', 'category', 'status', 'source', 'difficulty', 'addedAt', 'reviewedAt', 'reviewedBy', 'releaseDate', 'generatedFrom'].includes(key)) continue;
    published[key] = item[key];
  }

  // Load and validate the whole bank with the promoted item appended.
  const banks = {};
  for (const k of lib.KINDS) {
    const bankPath = lib.bankFile(bankDir, k);
    if (fs.existsSync(bankPath)) {
      try {
        banks[k] = lib.readJson(bankPath);
      } catch (err) {
        return { ok: false, errors: ['invalid bank JSON ' + bankPath + ': ' + err.message], warnings: [] };
      }
    } else {
      banks[k] = { version: 1, kind: k, items: [] };
    }
  }
  if (!banks[kind] || !Array.isArray(banks[kind].items)) {
    return { ok: false, errors: [kind + ': bank has no items array'], warnings: [] };
  }
  banks[kind].items.push(published);
  const validation = validator.validateBanks(banks);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, warnings: validation.warnings };
  }

  // Persist: bank, draft file, REVIEW.md, then rebuild runtime files.
  lib.writeJson(lib.bankFile(bankDir, kind), banks[kind]);

  data.items.splice(idx, 1);
  lib.writeJson(file, data);

  const itemsByKind = {};
  for (const k of KINDS) itemsByKind[k] = [];
  let seedValue = data.seed;
  for (const k of KINDS) {
    const d = readDraftFile(path.join(draftsDir, k + '.json'));
    if (d) {
      itemsByKind[k] = d.items;
      if (seedValue === undefined && d.seed !== undefined) seedValue = d.seed;
    }
  }
  if (seedValue === undefined) seedValue = '2026';
  // renderReviewMarkdown can reference generatedFrom; fall back gracefully if a reviewer edited a draft.
  fs.writeFileSync(path.join(draftsDir, 'REVIEW.md'), generator.renderReviewMarkdown(seedValue, itemsByKind));

  let buildResult = { ok: true, written: [] };
  if (opts.rebuild !== false) {
    buildResult = builder.build({ bankDir, publicDir });
    if (!buildResult.ok) {
      return { ok: false, errors: ['promoted, but rebuild failed: ' + buildResult.errors.join('; ')], warnings: validation.warnings };
    }
  }
  return { ok: true, errors: [], warnings: validation.warnings, kind, item: published };
}

/** Promote all drafts across all kinds in one batch. */
function promoteAll(options) {
  const opts = options || {};
  const draftsDir = path.resolve(opts.draftsDir || lib.DEFAULT_PATHS.drafts);
  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);
  const reviewer = opts.reviewer;
  const date = opts.date || today();
  const releaseDate = opts.releaseDate;
  if (!reviewer || !String(reviewer).trim()) return { ok: false, errors: ['--reviewer is required'], warnings: [], promoted: [] };
  if (!isValidDate(date)) return { ok: false, errors: ['--date must be YYYY-MM-DD'], warnings: [], promoted: [] };
  if (releaseDate !== undefined && releaseDate !== null && releaseDate !== '' && !isValidDate(releaseDate)) {
    return { ok: false, errors: ['--release-date must be YYYY-MM-DD'], warnings: [], promoted: [] };
  }

  const ids = [];
  for (const kind of KINDS) {
    const d = readDraftFile(path.join(draftsDir, kind + '.json'));
    if (d && Array.isArray(d.items)) {
      d.items.forEach((it) => { if (it && it.id && it.status === 'draft') ids.push(it.id); });
    }
  }
  if (!ids.length) return { ok: false, errors: ['no drafts found in ' + draftsDir], warnings: [], promoted: [] };

  const promoted = [];
  const warnings = [];
  for (const id of ids) {
    const res = promote({ id, reviewer, date, releaseDate, draftsDir, bankDir, publicDir, rebuild: false });
    if (!res.ok) return { ok: false, errors: ['failed promoting ' + id + ': ' + res.errors.join('; ')], warnings, promoted };
    promoted.push(res.item);
    if (res.warnings && res.warnings.length) warnings.push.apply(warnings, res.warnings);
  }
  if (opts.rebuild !== false) {
    const buildResult = builder.build({ bankDir, publicDir });
    if (!buildResult.ok) {
      return { ok: false, errors: ['promoted ' + promoted.length + ' items, but rebuild failed: ' + buildResult.errors.join('; ')], warnings, promoted };
    }
  }
  return { ok: true, errors: [], warnings, promoted };
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/promote.js (--id <draft-id> | --all) --reviewer "<name>" [--date YYYY-MM-DD] ' +
      '[--release-date YYYY-MM-DD] [--drafts content/drafts] [--bank content/bank] [--public public] [--no-build]\n');
    return 0;
  }
  if (args.has('all')) {
    const res = promoteAll({
      reviewer: args.get('reviewer'),
      date: args.get('date'),
      releaseDate: args.get('release-date'),
      draftsDir: args.get('drafts', lib.DEFAULT_PATHS.drafts),
      bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
      publicDir: args.get('public', lib.DEFAULT_PATHS.public),
      rebuild: !args.has('no-build')
    });
    if (!res.ok) {
      process.stderr.write('Batch promotion failed:\n');
      res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
      return 1;
    }
    process.stdout.write('ok questions:promote --all — promoted ' + res.promoted.length + ' drafts to content/bank\n');
    return 0;
  }
  const res = promote({
    id: args.get('id'),
    reviewer: args.get('reviewer'),
    date: args.get('date'),
    releaseDate: args.get('release-date'),
    draftsDir: args.get('drafts', lib.DEFAULT_PATHS.drafts),
    bankDir: args.get('bank', lib.DEFAULT_PATHS.bank),
    publicDir: args.get('public', lib.DEFAULT_PATHS.public),
    rebuild: !args.has('no-build')
  });
  if (!res.ok) {
    process.stderr.write('Promotion failed:\n');
    res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    return 1;
  }
  res.warnings.forEach((w) => process.stderr.write('warning: ' + w + '\n'));
  process.stdout.write('ok questions:promote — ' + res.item.id + ' promoted to content/bank with status "published" ' +
    '(reviewedBy ' + res.item.reviewedBy + ', ' + res.item.reviewedAt + ')\n');
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { promote, promoteAll, main };
