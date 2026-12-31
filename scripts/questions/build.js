#!/usr/bin/env node
/* Saber — question bank compiler (zero dependencies, Node 18+).
   Reads content/bank/{mc,magnitude,rarity}.json, validates, and emits
   public/questions.js (browser + CommonJS runtime bank) and public/questions.json.
   CLI: node scripts/questions/build.js [--check] [--bank <dir>] [--public <dir>] */
'use strict';

const fs = require('fs');
const path = require('path');
const lib = require('./lib');
const validator = require('./validate');

function renderQuestionsJs(data) {
  return [
    '/* Saber — GENERATED FILE, do not edit by hand.',
    '   Source: content/bank/{mc,magnitude,rarity}.json',
    '   Edit the bank JSON and run `npm run questions:build`. */',
    '(function (root) {',
    "  'use strict';",
    '',
    '  var DATA = ' + JSON.stringify(data, null, 2) + ';',
    '',
    '  root.SABER_DATA = DATA;',
    "  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;",
    "})(typeof window !== 'undefined' ? window : globalThis);",
    ''
  ].join('\n');
}

function renderQuestionsJson(data) {
  const out = { version: 1 };
  for (const kind of lib.KINDS) out[kind] = data[kind];
  return JSON.stringify(out, null, 2) + '\n';
}

function renderLegacyJs(data) {
  return [
    '/* Saber — GENERATED FILE, do not edit by hand.',
    '   Retired items kept only so past archive/challenge links still resolve.',
    '   Source: content/bank/{mc,multi,numeric,magnitude,sizing,rarity}.json (status "retired").',
    '   Run `npm run questions:build`. */',
    '(function (root) {',
    "  'use strict';",
    '',
    '  var DATA = ' + JSON.stringify(data, null, 2) + ';',
    '',
    '  root.SABER_LEGACY_DATA = DATA;',
    "  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;",
    "})(typeof window !== 'undefined' ? window : globalThis);",
    ''
  ].join('\n');
}

/** Compile in-memory banks into the output file payloads. */
function compile(banks) {
  const data = lib.runtimeData(banks);
  const legacy = lib.legacyData(banks);
  return {
    data,
    legacy,
    files: {
      'questions.js': renderQuestionsJs(data),
      'questions.json': renderQuestionsJson(data),
      'questions-legacy.js': renderLegacyJs(legacy)
    }
  };
}

/**
 * Validate + build. options: { bankDir, publicDir, check }
 * Returns { ok, errors, warnings, stale, written, counts }.
 */
function build(options) {
  const opts = options || {};
  const bankDir = path.resolve(opts.bankDir || lib.DEFAULT_PATHS.bank);
  const publicDir = path.resolve(opts.publicDir || lib.DEFAULT_PATHS.public);
  const { banks, errors: readErrors } = lib.readBanks(bankDir);
  if (readErrors.length) {
    return { ok: false, errors: readErrors, warnings: [], stale: [], written: [], counts: {} };
  }
  const validation = validator.validateBanks(banks);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, warnings: validation.warnings, stale: [], written: [], counts: {} };
  }
  const compiled = compile(banks);
  const counts = {};
  for (const kind of lib.KINDS) counts[kind] = compiled.data[kind].length;

  if (opts.check) {
    const stale = [];
    for (const name of Object.keys(compiled.files)) {
      const file = path.join(publicDir, name);
      let current = null;
      try { current = fs.readFileSync(file, 'utf8'); } catch (e) { current = null; }
      if (current !== compiled.files[name]) stale.push(name);
    }
    return {
      ok: stale.length === 0,
      errors: [],
      warnings: validation.warnings,
      stale,
      written: [],
      counts
    };
  }

  const written = [];
  for (const name of Object.keys(compiled.files)) {
    const file = path.join(publicDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, compiled.files[name]);
    written.push(name);
  }
  return { ok: true, errors: [], warnings: validation.warnings, stale: [], written, counts };
}

function main(argv) {
  const args = lib.parseArgs(argv || process.argv.slice(2));
  if (args.has('help')) {
    process.stdout.write('Usage: node scripts/questions/build.js [--check] [--bank <dir>] [--public <dir>]\n');
    return 0;
  }
  const bankDir = args.get('bank', lib.DEFAULT_PATHS.bank);
  const publicDir = args.get('public', lib.DEFAULT_PATHS.public);
  const check = args.has('check');
  const res = build({ bankDir, publicDir, check });
  if (!res.ok) {
    if (res.errors.length) {
      process.stderr.write('Question bank validation failed:\n');
      res.errors.forEach((e) => process.stderr.write('  ✗ ' + e + '\n'));
    }
    if (res.stale.length) {
      process.stderr.write('Generated files are stale: ' + res.stale.join(', ') + '\n');
      process.stderr.write('Run `npm run questions:build` to regenerate them.\n');
    }
    return 1;
  }
  res.warnings.forEach((w) => process.stderr.write('warning: ' + w + '\n'));
  const summary = lib.KINDS.map((k) => k + ' ' + res.counts[k]).join(' · ');
  if (check) {
    process.stdout.write('ok questions:build --check — generated files match the bank (' + summary + ')\n');
  } else {
    process.stdout.write('ok questions:build — wrote ' + res.written.join(', ') + ' (' + summary + ')\n');
  }
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  renderQuestionsJs,
  renderQuestionsJson,
  renderLegacyJs,
  compile,
  build,
  main
};
