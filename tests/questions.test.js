/* Node tests for the Saber question pipeline (zero dependencies).
   Run: node tests/questions.test.js
   Covers validator, compiler (--check), deterministic draft generator + seeds,
   promote helper, and rework/resize tooling. Temp dirs only — repo files are never mutated. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const lib = require(path.join(ROOT, 'scripts', 'questions', 'lib.js'));
const validator = require(path.join(ROOT, 'scripts', 'questions', 'validate.js'));
const builder = require(path.join(ROOT, 'scripts', 'questions', 'build.js'));
const generator = require(path.join(ROOT, 'scripts', 'questions', 'generate.js'));
const promoter = require(path.join(ROOT, 'scripts', 'questions', 'promote.js'));
const rework = require(path.join(ROOT, 'scripts', 'questions', 'rework.js'));

const BANK_DIR = path.join(ROOT, 'content', 'bank');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SEEDS_DIR = path.join(ROOT, 'content', 'seeds');
const DRAFTS_DIR = path.join(ROOT, 'content', 'drafts');

const tmpDirs = [];
function makeTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-' + (prefix || 'q') + '-'));
  tmpDirs.push(dir);
  return dir;
}
function cleanup() {
  tmpDirs.forEach((dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ } });
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }
function readBanksFrom(dir) {
  const { banks, errors } = lib.readBanks(dir);
  assert.deepStrictEqual(errors, [], 'bank dir readable: ' + dir);
  return banks;
}
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}
function node(script, args) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'questions', script)].concat(args || []), {
    cwd: ROOT,
    encoding: 'utf8'
  });
}
function hasError(res, re) {
  return res.errors.some((e) => re.test(e));
}

function forceCorrectZero(bank) {
  bank.items.forEach((it) => {
    if (it.status !== 'published') return;
    const c = it.correct;
    it.options = it.options.slice(c).concat(it.options.slice(0, c));
    it.correct = 0;
  });
}

try {
  /* ---------- 1. validator accepts current bank ---------- */
  const baseBanks = readBanksFrom(BANK_DIR);
  const baseRes = validator.validateBankDir(BANK_DIR);
  assert.strictEqual(baseRes.ok, true, 'current bank must validate: ' + baseRes.errors.join('; '));
  assert.deepStrictEqual(baseRes.errors, []);
  assert.ok(baseRes.report.counts.mc.published >= 56, 'mc >= 56');
  assert.ok(baseRes.report.counts.multi.published >= 56, 'multi >= 56');
  assert.ok(baseRes.report.counts.numeric.published >= 14, 'numeric >= 14');
  assert.ok(baseRes.report.counts.magnitude.published >= 28, 'magnitude >= 28');
  assert.ok(baseRes.report.counts.sizing.published >= 14, 'sizing >= 14');
  assert.ok(baseRes.report.counts.rarity.published >= 56, 'rarity >= 56');
  const strictRes = validator.validateBankDir(BANK_DIR, { strict: true });
  assert.strictEqual(strictRes.ok, true, 'current bank must pass --strict: ' + strictRes.errors.join('; '));
  const cliValidate = node('validate.js', []);
  assert.strictEqual(cliValidate.status, 0, 'validate CLI exit 0: ' + cliValidate.stderr);
  assert.ok(cliValidate.stdout.includes('OK'), 'validate CLI prints OK');
  // expected original ids preserved
  assert.deepStrictEqual(baseBanks.mc.items.slice(0, 50).map((x) => x.id),
    Array.from({ length: 50 }, (_, i) => 'mc-' + String(i + 1).padStart(2, '0')));
  assert.deepStrictEqual(baseBanks.magnitude.items.slice(0, 24).map((x) => x.id),
    Array.from({ length: 24 }, (_, i) => 'mag-' + String(i + 1).padStart(2, '0')));
  assert.deepStrictEqual(baseBanks.multi.items.slice(0, 14).map((x) => x.id),
    Array.from({ length: 14 }, (_, i) => 'mul-' + String(i + 1).padStart(2, '0')));
  assert.deepStrictEqual(baseBanks.numeric.items.slice(0, 10).map((x) => x.id),
    Array.from({ length: 10 }, (_, i) => 'num-' + String(i + 1).padStart(2, '0')));
  assert.deepStrictEqual(baseBanks.sizing.items.slice(0, 8).map((x) => x.id),
    Array.from({ length: 8 }, (_, i) => 'siz-' + String(i + 1).padStart(2, '0')));
  assert.deepStrictEqual(baseBanks.rarity.items.slice(0, 16).map((x) => x.id),
    Array.from({ length: 16 }, (_, i) => 'rar-' + String(i + 1).padStart(2, '0')));
  console.log('ok validator accepts current 122-item bank (default + strict)');

  /* ---------- 2. validator rejects malformed fixtures ---------- */
  {
    const b = clone(baseBanks);
    b.mc.items[0].question.es = '   ';
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /missing or empty "es"/), 'missing es rejected');
  }
  {
    const b = clone(baseBanks);
    b.mc.items[0].options[1] = clone(b.mc.items[0].options[0]);
    const r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /duplicate normalized option/), 'duplicate option rejected');
  }
  {
    const b = clone(baseBanks);
    b.mc.items[0].options = b.mc.items[0].options.slice(0, 3);
    const r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /exactly 4 options/), 'option count rejected');
  }
  {
    const b = clone(baseBanks);
    b.mc.items[0].correct = 4;
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /out of bounds/), 'bad correct index rejected');
    b.mc.items[0].correct = -1;
    r = validator.validateBanks(b);
    assert.ok(hasError(r, /out of bounds/), 'negative correct index rejected');
    b.mc.items[0].correct = 1.5;
    r = validator.validateBanks(b);
    assert.ok(hasError(r, /correct must be an integer/), 'non-integer correct index rejected');
  }
  {
    const b = clone(baseBanks);
    delete b.mc.items[0].source;
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /requires a source/), 'missing source rejected');
    b.mc.items[0].source = '   ';
    r = validator.validateBanks(b);
    assert.ok(hasError(r, /requires a source/), 'blank source rejected');
  }
  {
    const b = clone(baseBanks);
    b.magnitude.items[0].id = 'mc-01';
    const r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /duplicate id "mc-01"/), 'id collision across kinds rejected');
  }
  {
    const b = clone(baseBanks);
    // normalized duplicate across different rarity answers: 'BRAZIL' vs 'Brazil'
    b.rarity.items[0].answers[1].en = 'BRAZIL';
    const r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /duplicate normalized answer "brazil"/), 'duplicate normalized rarity answer rejected');
  }
  {
    const b = clone(baseBanks);
    b.rarity.items[2].answers[0].tier = 6;
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /tier must be an integer 2-5/), 'bad tier rejected');
    const b2 = clone(baseBanks);
    b2.rarity.items[2].answers = b2.rarity.items[2].answers.slice(0, 4);
    r = validator.validateBanks(b2);
    assert.ok(hasError(r, /at least 5 answers/), 'too few rarity answers rejected');
  }
  {
    const b = clone(baseBanks);
    b.magnitude.items[0].answer = 0;
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /positive finite number/), 'non-positive magnitude answer rejected');
    b.magnitude.items[0].answer = '384400';
    r = validator.validateBanks(b);
    assert.ok(hasError(r, /positive finite number/), 'string magnitude answer rejected');
  }
  {
    // optional dimension enum + convertible-unit compatibility warnings
    const b = clone(baseBanks);
    const mag13 = b.magnitude.items.find((it) => it.id === 'mag-13');
    mag13.dimension = 'temperature';
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /invalid dimension/), 'invalid dimension enum rejected');
    mag13.dimension = 'length';
    r = validator.validateBanks(b);
    assert.strictEqual(r.ok, true);
    assert.ok(!r.warnings.some((w) => /mag-13/.test(w)), 'valid dimension has no warning');

    const b2 = clone(baseBanks);
    delete b2.magnitude.items.find((it) => it.id === 'mag-13').dimension;
    const relaxed = validator.validateBanks(b2);
    assert.strictEqual(relaxed.ok, true);
    assert.ok(relaxed.warnings.some((w) => /mag-13.*dimension/.test(w)), 'missing dimension warning');
    const strictDim = validator.validateBanks(b2, { strict: true });
    assert.strictEqual(strictDim.ok, false);
    assert.ok(strictDim.errors.some((e) => /^strict:.*mag-13.*dimension/.test(e)));

    const b3 = clone(baseBanks);
    b3.magnitude.items.find((it) => it.id === 'mag-13').dimension = 'mass';
    const mismatch = validator.validateBanks(b3);
    assert.strictEqual(mismatch.ok, true);
    assert.ok(mismatch.warnings.some((w) => /mag-13.*belongs to "length"/.test(w)), 'dimension mismatch warning');

    const b4 = clone(baseBanks);
    b4.magnitude.items.find((it) => it.id === 'mag-02').dimension = 'length';
    const countMismatch = validator.validateBanks(b4);
    assert.ok(countMismatch.warnings.some((w) => /mag-02.*not a recognised unit/.test(w)), 'unknown unit with dimension warns');
  }
  {
    const b = clone(baseBanks);
    b.mc.items[0].status = 'archived';
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /invalid status/), 'invalid status rejected');
    const b2 = clone(baseBanks);
    delete b2.mc.items[0].source;
    b2.mc.items[0].status = 'published';
    r = validator.validateBanks(b2);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /published item requires a source/), 'published item requires source');
  }
  {
    // balance warning: non-strict ok, strict fails
    const b = clone(baseBanks);
    b.mc.items.forEach((it) => { it.correct = 0; });
    const relaxed = validator.validateBanks(b);
    assert.strictEqual(relaxed.ok, true, 'balance issue is a warning by default');
    assert.ok(relaxed.warnings.some((w) => /correct-answer index 0/.test(w)), 'balance warning reported');
    const strict = validator.validateBanks(b, { strict: true });
    assert.strictEqual(strict.ok, false, 'balance issue fails under --strict');
    assert.ok(strict.errors.some((e) => /^strict:.*correct-answer index 0/.test(e)));
  }
  {
    // length warning + strict promotion
    const b = clone(baseBanks);
    b.mc.items[0].question.en = 'x'.repeat(200);
    const relaxed = validator.validateBanks(b);
    assert.strictEqual(relaxed.ok, true);
    assert.ok(relaxed.warnings.some((w) => /exceeds 160/.test(w)), 'long question warning');
    const strict = validator.validateBanks(b, { strict: true });
    assert.strictEqual(strict.ok, false);
    assert.ok(strict.errors.some((e) => /exceeds 160/.test(e)));
  }
  {
    // near-duplicate detection
    const b = clone(baseBanks);
    b.mc.items[1].question = clone(b.mc.items[0].question);
    const r = validator.validateBanks(b);
    assert.ok(r.report.nearDuplicates.length >= 1, 'near-duplicate reported');
    assert.ok(r.warnings.some((w) => /near-duplicate mc questions/.test(w)));
  }
  {
    // new kinds: multi-correct validation
    const b = clone(baseBanks);
    b.multi.items[0].correct = [0];
    let r = validator.validateBanks(b);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /at least 2 correct/), 'single correct multi rejected');
    const b2 = clone(baseBanks);
    b2.multi.items[0].correct = [0, 0, 1];
    r = validator.validateBanks(b2);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /duplicate correct index/), 'duplicate multi index rejected');
    const b3 = clone(baseBanks);
    b3.multi.items[0].correct = [0, 1, 2, 3];
    r = validator.validateBanks(b3);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /at least one incorrect/), 'all-correct multi rejected');
    const b4 = clone(baseBanks);
    b4.multi.items[0].correct = 1;
    r = validator.validateBanks(b4);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /correct must be an array/), 'scalar correct rejected for multi');
    const b5 = clone(baseBanks);
    b5.multi.items[0].options[1] = clone(b5.multi.items[0].options[0]);
    r = validator.validateBanks(b5);
    assert.ok(hasError(r, /duplicate normalized option/), 'duplicate multi option rejected');
    // numeric validation reuses estimate rules
    const b6 = clone(baseBanks);
    b6.numeric.items[0].answer = 0;
    r = validator.validateBanks(b6);
    assert.strictEqual(r.ok, false);
    assert.ok(hasError(r, /answer must be a positive finite number/), 'numeric answer must be positive');
    const b7 = clone(baseBanks);
    b7.numeric.items[0].unit = { en: '', es: '' };
    r = validator.validateBanks(b7);
    assert.ok(hasError(r, /missing or empty "en"/), 'numeric bilingual unit required');
    // sizing bounds validation
    const b8 = clone(baseBanks);
    b8.sizing.items[0].min = 0;
    r = validator.validateBanks(b8);
    assert.ok(hasError(r, /min must be a positive finite number/), 'sizing min > 0');
    const b9 = clone(baseBanks);
    b9.sizing.items[0].max = b9.sizing.items[0].min;
    r = validator.validateBanks(b9);
    assert.ok(hasError(r, /max must be greater than min/), 'sizing max > min');
    const b10 = clone(baseBanks);
    b10.sizing.items[0].answer = 999;
    r = validator.validateBanks(b10);
    assert.ok(hasError(r, /answer must lie between min and max/), 'sizing answer within bounds');
  }
  {
    // CLI exit codes on a malformed temp bank
    const tmp = makeTmp('validate-cli');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    const b = readBanksFrom(path.join(tmp, 'bank'));
    b.mc.items.forEach((it) => { it.correct = 0; });
    lib.writeJson(path.join(tmp, 'bank', 'mc.json'), b.mc);
    const relaxed = node('validate.js', ['--bank', path.join(tmp, 'bank')]);
    assert.strictEqual(relaxed.status, 0, 'non-strict validator exits 0 on warnings');
    const strict = node('validate.js', ['--strict', '--bank', path.join(tmp, 'bank')]);
    assert.strictEqual(strict.status, 1, 'strict validator exits 1 on warnings');
  }
  console.log('ok validator rejects malformed fixtures and reports warnings/strict');

  /* ---------- 3. compiler: build --check, output matches runtime ---------- */
  {
    const check = builder.build({ bankDir: BANK_DIR, publicDir: PUBLIC_DIR, check: true });
    assert.strictEqual(check.ok, true, 'build --check must pass');
    const cliCheck = node('build.js', ['--check']);
    assert.strictEqual(cliCheck.status, 0, 'build --check CLI exit 0: ' + cliCheck.stderr);
    const compiled = builder.compile(baseBanks);
    const pubJs = fs.readFileSync(path.join(PUBLIC_DIR, 'questions.js'), 'utf8');
    const pubJsonRaw = fs.readFileSync(path.join(PUBLIC_DIR, 'questions.json'), 'utf8');
    assert.strictEqual(compiled.files['questions.js'], pubJs, 'public/questions.js matches compiler output');
    assert.strictEqual(compiled.files['questions.json'], pubJsonRaw, 'public/questions.json matches compiler output');
    const runtime = require(path.join(PUBLIC_DIR, 'questions.js'));
    const runtimeJson = JSON.parse(pubJsonRaw);
    assert.deepStrictEqual(runtime, compiled.data, 'runtime JS exports compiled data');
    assert.strictEqual(runtimeJson.version, 1);
    assert.deepStrictEqual({
      mc: runtimeJson.mc, multi: runtimeJson.multi, numeric: runtimeJson.numeric,
      magnitude: runtimeJson.magnitude, sizing: runtimeJson.sizing, rarity: runtimeJson.rarity
    }, runtime);
    assert.deepStrictEqual(Object.keys(runtime), lib.KINDS);
    assert.deepStrictEqual(lib.KINDS, ['mc', 'multi', 'numeric', 'magnitude', 'sizing', 'rarity']);
    assert.strictEqual(runtime.mc.length, baseRes.report.counts.mc.published);
    assert.strictEqual(runtime.multi.length, baseRes.report.counts.multi.published);
    assert.strictEqual(runtime.numeric.length, baseRes.report.counts.numeric.published);
    assert.strictEqual(runtime.magnitude.length, baseRes.report.counts.magnitude.published);
    assert.strictEqual(runtime.sizing.length, baseRes.report.counts.sizing.published);
    assert.strictEqual(runtime.rarity.length, baseRes.report.counts.rarity.published);
    const OPT_META = ['categories', 'factKey', 'variants', 'source', 'sourceTitle'];
    function stripOptMeta(keys) { return keys.filter((k) => !OPT_META.includes(k)); }
    runtime.mc.forEach((q) => {
      assert.deepStrictEqual(stripOptMeta(Object.keys(q)), ['id', 'category', 'correct', 'question', 'options', 'explain', 'difficulty']);
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime mc difficulty 1-3');
    });
    runtime.multi.forEach((q) => {
      assert.deepStrictEqual(stripOptMeta(Object.keys(q)), ['id', 'category', 'correct', 'question', 'options', 'explain', 'difficulty']);
      assert.ok(Array.isArray(q.correct) && q.correct.length >= 2 && q.correct.length < q.options.length);
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime multi difficulty 1-3');
    });
    runtime.magnitude.forEach((q) => {
      const keys = ['id', 'category', 'answer', 'unit'];
      if (q.dimension !== undefined) keys.push('dimension');
      keys.push('question', 'hint', 'explain', 'difficulty');
      assert.deepStrictEqual(stripOptMeta(Object.keys(q)), keys);
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime magnitude difficulty 1-3');
    });
    runtime.numeric.forEach((q) => {
      const keys = ['id', 'category', 'answer', 'unit'];
      if (q.dimension !== undefined) keys.push('dimension');
      keys.push('question', 'hint', 'explain', 'difficulty');
      assert.deepStrictEqual(stripOptMeta(Object.keys(q)), keys);
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime numeric difficulty 1-3');
    });
    runtime.sizing.forEach((q) => {
      assert.deepStrictEqual(stripOptMeta(Object.keys(q)), ['id', 'category', 'answer', 'min', 'max', 'unit', 'question', 'hint', 'explain', 'difficulty']);
      assert.ok(q.answer >= q.min && q.answer <= q.max);
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime sizing difficulty 1-3');
    });
    const runtimeMag = {};
    runtime.magnitude.forEach((q) => { runtimeMag[q.id] = q; });
    assert.strictEqual(runtimeMag['mag-01'].dimension, 'length');
    assert.strictEqual(runtimeMag['mag-09'].dimension, 'speed');
    assert.strictEqual(runtimeMag['mag-16'].dimension, 'area');
    assert.strictEqual(runtimeMag['mag-24'].dimension, 'volume');
    assert.strictEqual('dimension' in runtimeMag['mag-02'], false, 'count unit has no dimension');
    assert.strictEqual('dimension' in runtimeMag['mag-19'], false, 'count unit has no dimension');
    runtime.rarity.forEach((q) => {
      assert.ok(!('status' in q) && !('addedAt' in q));
      assert.ok(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 3, 'runtime rarity difficulty 1-3');
    });
    const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    assert.ok(html.includes('questions.js'), 'app still loads questions.js');

    // stale detection + rebuild in a temp copy
    const tmp = makeTmp('build');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    copyDir(PUBLIC_DIR, path.join(tmp, 'public'));
    const tb = readBanksFrom(path.join(tmp, 'bank'));
    tb.mc.items[0].question.en += ' (edited)';
    lib.writeJson(path.join(tmp, 'bank', 'mc.json'), tb.mc);
    const stale = builder.build({ bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), check: true });
    assert.strictEqual(stale.ok, false);
    assert.ok(stale.stale.includes('questions.js'));
    const staleCli = node('build.js', ['--check', '--bank', path.join(tmp, 'bank'), '--public', path.join(tmp, 'public')]);
    assert.strictEqual(staleCli.status, 1, 'stale --check exits 1');
    const rebuilt = builder.build({ bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(rebuilt.ok, true);
    assert.strictEqual(builder.build({ bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), check: true }).ok, true);
    const newJs = fs.readFileSync(path.join(tmp, 'public', 'questions.js'), 'utf8');
    assert.ok(newJs.includes('(edited)'));
    // build refuses invalid banks
    tb.mc.items[0].source = '';
    lib.writeJson(path.join(tmp, 'bank', 'mc.json'), tb.mc);
    const bad = builder.build({ bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), check: true });
    assert.strictEqual(bad.ok, false);
    assert.ok(bad.errors.some((e) => /requires a source/.test(e)));
  }
  console.log('ok compiler: public/questions.js + questions.json match bank, --check detects drift');

  /* ---------- 4. draft generator: determinism, schema, review checklist ---------- */
  const mcDraftId = (() => {
    const tmpA = makeTmp('genA');
    const tmpB = makeTmp('genB');
    const tmpC = makeTmp('genC');
    const resA = generator.generateDrafts({ seed: '2026', seedsDir: SEEDS_DIR });
    const resB = generator.generateDrafts({ seed: '2026', seedsDir: SEEDS_DIR });
    assert.strictEqual(resA.ok, true, 'generation succeeds: ' + resA.errors.join('; '));
    assert.deepStrictEqual(Object.keys(resA.files).sort(), ['REVIEW.md', 'magnitude.json', 'mc.json']);
    assert.deepStrictEqual(resA.files, resB.files, 'same seed + seeds => identical in-memory output');
    generator.writeDraftFiles(resA.files, tmpA);
    generator.writeDraftFiles(resB.files, tmpB);
    for (const name of Object.keys(resA.files)) {
      assert.strictEqual(
        fs.readFileSync(path.join(tmpA, name), 'utf8'),
        fs.readFileSync(path.join(tmpB, name), 'utf8'),
        'byte-identical across runs: ' + name
      );
    }
    const resC = generator.generateDrafts({ seed: '7', seedsDir: SEEDS_DIR });
    assert.strictEqual(resC.ok, true);
    const idsA = resA.itemsByKind.mc.map((x) => x.id).join(',');
    const idsC = resC.itemsByKind.mc.map((x) => x.id).join(',');
    assert.strictEqual(idsA, idsC, 'draft ids are stable across seeds');
    assert.notStrictEqual(resA.files['mc.json'], resC.files['mc.json'], 'option order varies with seed');

    // Draft schema + validator item checks
    assert.ok(resA.itemsByKind.mc.length >= 4, 'mc drafts generated');
    assert.ok(resA.itemsByKind.magnitude.length >= 2, 'magnitude drafts generated');
    const seenIds = new Set();
    resA.itemsByKind.mc.forEach((item) => {
      assert.ok(/^mc-draft-[0-9a-f]{8}$/.test(item.id), 'mc draft id format: ' + item.id);
      assert.strictEqual(item.status, 'draft');
      assert.ok(/^https?:\/\//.test(item.source));
      assert.ok(Number.isInteger(item.difficulty) && item.difficulty >= 1 && item.difficulty <= 3);
      assert.strictEqual(item.options.length, 4);
      assert.ok(item.correct >= 0 && item.correct < 4);
      assert.strictEqual(item.generatedFrom.seed, 2026);
      assert.ok(/\.json$/.test(item.generatedFrom.file));
      assert.ok(item.question.en && item.question.es && item.explain.en && item.explain.es);
      const seenOpts = new Set();
      item.options.forEach((o) => {
        const own = new Set([lib.normalizeText(o.en), lib.normalizeText(o.es)]);
        own.forEach((n) => {
          assert.ok(!seenOpts.has(n), 'draft options unique after normalization');
          seenOpts.add(n);
        });
      });
      assert.ok(!seenIds.has(item.id)); seenIds.add(item.id);
      const errs = [];
      validator.validateItem('mc', item, errs, []);
      assert.deepStrictEqual(errs, [], 'draft mc passes structural validation');
      assert.ok(!require(path.join(PUBLIC_DIR, 'questions.js')).mc.some((q) => q.id === item.id), 'drafts not published');
    });
    resA.itemsByKind.magnitude.forEach((item) => {
      assert.ok(/^mag-draft-[0-9a-f]{8}$/.test(item.id), 'magnitude draft id format: ' + item.id);
      assert.strictEqual(item.status, 'draft');
      assert.ok(typeof item.answer === 'number' && item.answer > 0);
      assert.ok(item.unit.en && item.unit.es && item.hint.en && item.hint.es);
      const errs = [];
      validator.validateItem('magnitude', item, errs, []);
      assert.deepStrictEqual(errs, [], 'draft magnitude passes structural validation');
    });
    const review = resA.files['REVIEW.md'];
    resA.itemsByKind.mc.concat(resA.itemsByKind.magnitude).forEach((item) => {
      assert.ok(review.includes('### ' + item.id), 'REVIEW lists draft ' + item.id);
      assert.ok(review.includes(item.source), 'REVIEW includes source for ' + item.id);
    });
    assert.ok(review.includes('- [ ]'), 'REVIEW has checklist items');

    // Committed drafts are up to date with committed seeds
    const committedCheck = node('generate.js', ['--seed', '2026', '--out', DRAFTS_DIR, '--check']);
    assert.strictEqual(committedCheck.status, 0, 'committed drafts match seeds: ' + committedCheck.stderr);

    // CLI determinism into temp dirs; --check works there too
    const cliA = node('generate.js', ['--seed', '2026', '--seeds', SEEDS_DIR, '--out', tmpA]);
    assert.strictEqual(cliA.status, 0, cliA.stderr);
    const cliCheck = node('generate.js', ['--seed', '2026', '--seeds', SEEDS_DIR, '--out', tmpA, '--check']);
    assert.strictEqual(cliCheck.status, 0, cliCheck.stderr);

    // Invalid seed rejected without writing files
    const badSeeds = makeTmp('badseeds');
    const badOut = makeTmp('badout');
    lib.writeJson(path.join(badSeeds, 'bad.json'), {
      version: 1,
      seeds: [{
        kind: 'mc', category: 'science', source: 'https://example.org/x',
        question: { en: 'Only English here', es: '' },
        correct: { en: 'A', es: 'A' },
        distractors: [{ en: 'B', es: 'B' }, { en: 'C', es: 'C' }],
        explain: { en: 'e', es: 'e' }
      }]
    });
    const badGen = generator.generateDrafts({ seed: '1', seedsDir: badSeeds });
    assert.strictEqual(badGen.ok, false);
    assert.ok(badGen.errors.some((e) => /question must have non-empty en and es/.test(e)));
    assert.ok(badGen.errors.some((e) => /at least 3 bilingual options/.test(e)));
    const badCli = node('generate.js', ['--seed', '1', '--seeds', badSeeds, '--out', badOut]);
    assert.strictEqual(badCli.status, 1, 'invalid seeds exit 1');
    assert.strictEqual(fs.existsSync(path.join(badOut, 'mc.json')), false, 'no drafts written on error');
    return resA.itemsByKind.mc[0].id;
  })();
  console.log('ok draft generator: deterministic, bilingual schema, review checklist, validation');

  /* ---------- 5. promote helper: moves validated draft into bank ---------- */
  {
    const tmp = makeTmp('promote');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    copyDir(DRAFTS_DIR, path.join(tmp, 'drafts'));
    // Use the legacy baseline for the promote fixture so the demo draft cannot
    // collide with a sourced-bank item (the expanded bank intentionally rejects
    // near-duplicate prompts at promotion time).
    const tmpBanks = readBanksFrom(path.join(tmp, 'bank'));
    for (const kind of lib.KINDS) {
      tmpBanks[kind].items = tmpBanks[kind].items.filter((it) => !it.provenance);
      lib.writeJson(lib.bankFile(path.join(tmp, 'bank'), kind), tmpBanks[kind]);
    }
    fs.mkdirSync(path.join(tmp, 'public'), { recursive: true });
    fs.copyFileSync(path.join(PUBLIC_DIR, 'questions.js'), path.join(tmp, 'public', 'questions.js'));
    fs.copyFileSync(path.join(PUBLIC_DIR, 'questions.json'), path.join(tmp, 'public', 'questions.json'));

    // missing reviewer / unknown id / draft without source are rejected
    let r = promoter.promote({ id: mcDraftId, draftsDir: path.join(tmp, 'drafts'), bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(r.ok, false);
    r = promoter.promote({ id: 'mc-draft-00000000', reviewer: 'Test Editor', date: '2026-12-30',
      draftsDir: path.join(tmp, 'drafts'), bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(r.ok, false);
    const drafts = lib.readJson(path.join(tmp, 'drafts', 'mc.json'));
    const srcBackup = drafts.items.find((it) => it.id === mcDraftId).source;
    drafts.items.find((it) => it.id === mcDraftId).source = '';
    lib.writeJson(path.join(tmp, 'drafts', 'mc.json'), drafts);
    r = promoter.promote({ id: mcDraftId, reviewer: 'Test Editor', date: '2026-12-30',
      draftsDir: path.join(tmp, 'drafts'), bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(r.ok, false);
    assert.ok(r.errors.some((e) => /source/.test(e)), 'promote requires valid source');
    drafts.items.find((it) => it.id === mcDraftId).source = srcBackup;
    lib.writeJson(path.join(tmp, 'drafts', 'mc.json'), drafts);

    const before = readBanksFrom(path.join(tmp, 'bank'));
    r = promoter.promote({ id: mcDraftId, reviewer: 'Test Editor', date: '2026-12-30',
      draftsDir: path.join(tmp, 'drafts'), bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(r.ok, true, 'promote succeeds: ' + r.errors.join('; '));
    assert.strictEqual(r.kind, 'mc');
    const after = readBanksFrom(path.join(tmp, 'bank'));
    assert.strictEqual(after.mc.items.length, before.mc.items.length + 1);
    const promoted = after.mc.items.find((it) => it.id === mcDraftId);
    assert.ok(promoted, 'promoted item in bank');
    assert.strictEqual(promoted.status, 'published');
    assert.strictEqual(promoted.reviewedBy, 'Test Editor');
    assert.strictEqual(promoted.reviewedAt, '2026-12-30');
    assert.strictEqual(promoted.addedAt, '2026-12-30');
    assert.strictEqual(promoted.source, srcBackup);
    assert.ok(!('generatedFrom' in promoted), 'draft-only metadata stripped');
    const draftAfter = lib.readJson(path.join(tmp, 'drafts', 'mc.json'));
    assert.ok(!draftAfter.items.some((it) => it.id === mcDraftId), 'draft removed from queue');
    const reviewAfter = fs.readFileSync(path.join(tmp, 'drafts', 'REVIEW.md'), 'utf8');
    assert.ok(!reviewAfter.includes('### ' + mcDraftId));
    const runtime = JSON.parse(fs.readFileSync(path.join(tmp, 'public', 'questions.json'), 'utf8'));
    assert.ok(runtime.mc.some((it) => it.id === mcDraftId), 'rebuilt runtime includes promoted item');
    const val = validator.validateBankDir(path.join(tmp, 'bank'), { strict: true });
    assert.strictEqual(val.ok, true, 'bank still valid after promotion: ' + val.errors.join('; '));
  }
  console.log('ok promote: validates, sets published + reviewedAt/reviewedBy, removes draft, rebuilds');

  /* ---------- 6. rework: --check, --resize, --strict ---------- */
  {
    const checkCli = node('rework.js', ['--check']);
    assert.strictEqual(checkCli.status, 0, 'rework --check exit 0: ' + checkCli.stderr);
    assert.ok(checkCli.stdout.includes('counts vs target'));
    assert.ok(checkCli.stdout.includes('correct-index balance'));
    assert.ok(checkCli.stdout.includes('long items'));
    const strictCli = node('rework.js', ['--check', '--strict']);
    assert.strictEqual(strictCli.status, 0, 'rework --check --strict exit 0 on balanced bank: ' + strictCli.stderr);

    const checkRes = rework.rework({ check: true });
    assert.strictEqual(checkRes.ok, true);
    const mcPub = baseRes.report.counts.mc.published;
    const magPub = baseRes.report.counts.magnitude.published;
    const rarPub = baseRes.report.counts.rarity.published;
    assert.strictEqual(checkRes.report.counts.mc.target, mcPub);
    assert.strictEqual(checkRes.report.counts.magnitude.target, magPub);
    assert.strictEqual(checkRes.report.counts.rarity.target, rarPub);
    assert.strictEqual(checkRes.report.breaches.length, 0);

    // --resize + --target reports gaps honestly
    const mcTarget = mcPub + 6;
    const targetSpec = 'mc=' + mcTarget + ',magnitude=' + magPub + ',rarity=' + rarPub;
    const resizeRes = rework.rework({ target: [targetSpec], resize: true });
    assert.strictEqual(resizeRes.ok, true, 'non-strict resize report exits 0');
    assert.strictEqual(resizeRes.report.resize.mc.gap, 6);
    assert.strictEqual(resizeRes.report.resize.magnitude.gap, 0);
    assert.ok(resizeRes.report.breaches.some((b) => b.includes('mc: ' + mcPub + ' published items, target is ' + mcTarget)));
    const resizeStrict = rework.rework({ target: ['mc=' + mcTarget], strict: true });
    assert.strictEqual(resizeStrict.ok, false, 'strict target shortfall fails');
    const resizeCli = node('rework.js', ['--resize', '--target', targetSpec]);
    assert.strictEqual(resizeCli.status, 0);
    assert.ok(resizeCli.stdout.includes('add 6 to reach target ' + mcTarget), 'resize plan printed');
    const resizeCliStrict = node('rework.js', ['--resize', '--strict', '--target', 'mc=' + mcTarget]);
    assert.strictEqual(resizeCliStrict.status, 1, 'strict resize exits 1 on shortfall');
    const badTarget = rework.rework({ target: ['nope=5'] });
    assert.strictEqual(badTarget.ok, false);
    assert.ok(badTarget.errors.some((e) => /unknown --target kind/.test(e)));

    // auditBanks reports long items/category spread without mutating copy
    const auditBanks = clone(baseBanks);
    auditBanks.mc.items[0].explain.en = 'y'.repeat(300);
    auditBanks.rarity.items.forEach((it) => { it.category = 'world'; });
    const auditRes = rework.rework({ check: true, bankDir: BANK_DIR });
    assert.strictEqual(auditRes.ok, true);
    const prevBanks = readBanksFrom(BANK_DIR);
    const auditReport = rework.auditBanks(auditBanks, { target: [] });
    assert.strictEqual(auditReport.longItems.length, 1);
    assert.strictEqual(auditReport.longItems[0].id, 'mc-01');
    assert.ok(auditReport.breaches.some((b) => /mc-01 explain\.en: 300 chars/.test(b)));
    assert.ok(auditReport.breaches.some((b) => /rarity: category "world" is 100%/.test(b)));
    assert.strictEqual(auditBanks.mc.items[0].explain.en.length, 300, 'copy never trimmed by audit');
    assert.deepStrictEqual(prevBanks.mc, readBanksFrom(BANK_DIR).mc, 'repo bank untouched by audit');
  }
  console.log('ok rework audit: --check, --strict, --resize/--target, long items reported');

  /* ---------- 7. rework --apply: deterministic balance, content preserved, retire/log ---------- */
  {
    function setupUnbalanced(label) {
      const tmp = makeTmp(label);
      const banks = clone(baseBanks);
      forceCorrectZero(banks.mc);
      for (const kind of lib.KINDS) lib.writeJson(path.join(tmp, 'bank', kind + '.json'), banks[kind]);
      fs.mkdirSync(path.join(tmp, 'public'), { recursive: true });
      return tmp;
    }
    const tA = setupUnbalanced('reworkA');
    const tB = setupUnbalanced('reworkB');
    const origBanks = readBanksFrom(path.join(tB, 'bank'));
    const rA = rework.rework({ apply: true, date: '2026-12-30', seed: '2026',
      bankDir: path.join(tA, 'bank'), publicDir: path.join(tA, 'public'), logFile: path.join(tA, 'rework-log.json') });
    assert.strictEqual(rA.ok, true, 'apply A ok: ' + rA.errors.join('; '));
    const rB = rework.rework({ apply: true, date: '2026-12-30', seed: '2026',
      bankDir: path.join(tB, 'bank'), publicDir: path.join(tB, 'public'), logFile: path.join(tB, 'rework-log.json') });
    assert.strictEqual(rB.ok, true, 'apply B ok: ' + rB.errors.join('; '));
    assert.ok(rA.actions.some((a) => a.action === 'rebalance-mc' && a.moved.length > 0));
    // deterministic across independent temp dirs
    for (const rel of ['bank/mc.json', 'bank/multi.json', 'bank/numeric.json', 'bank/magnitude.json', 'bank/sizing.json', 'bank/rarity.json', 'public/questions.js', 'public/questions.json', 'rework-log.json']) {
      assert.strictEqual(
        fs.readFileSync(path.join(tA, rel), 'utf8'),
        fs.readFileSync(path.join(tB, rel), 'utf8'),
        'deterministic apply output: ' + rel
      );
    }
    // balanced + strict passes
    const balanced = readBanksFrom(path.join(tA, 'bank'));
    const counts = [0, 0, 0, 0];
    balanced.mc.items.filter((it) => it.status === 'published').forEach((it) => { counts[it.correct] += 1; });
    const mcPub6 = balanced.mc.items.filter((it) => it.status === 'published').length;
    const baseShare = Math.floor(mcPub6 / 4);
    const remShare = mcPub6 % 4;
    const expectedBalanced = [0, 1, 2, 3].map((i) => baseShare + (i < remShare ? 1 : 0));
    assert.deepStrictEqual(counts, expectedBalanced, 'balanced mc correct-index distribution');
    assert.strictEqual(validator.validateBankDir(path.join(tA, 'bank'), { strict: true }).ok, true);
    assert.strictEqual(rework.rework({ check: true, strict: true, bankDir: path.join(tA, 'bank') }).ok, true);
    assert.strictEqual(builder.build({ bankDir: path.join(tA, 'bank'), publicDir: path.join(tA, 'public'), check: true }).ok, true);

    // content preserved: same ids/metadata/text; options are a rotation with the same correct answer
    const origMc = origBanks.mc.items;
    const newMc = balanced.mc.items;
    assert.strictEqual(newMc.length, origMc.length);
    const rotationOffsets = [];
    newMc.forEach((item, idx) => {
      const orig = origMc[idx];
      assert.strictEqual(item.id, orig.id);
      assert.strictEqual(item.status, orig.status);
      assert.strictEqual(item.category, orig.category);
      assert.strictEqual(item.source, orig.source);
      assert.strictEqual(item.difficulty, orig.difficulty);
      assert.strictEqual(item.addedAt, orig.addedAt);
      assert.deepStrictEqual(item.question, orig.question);
      assert.deepStrictEqual(item.explain, orig.explain);
      // same multiset of option texts (EN + ES)
      const key = (o) => JSON.stringify([o.en, o.es]);
      assert.deepStrictEqual(item.options.map(key).sort(), orig.options.map(key).sort(), 'option content preserved ' + item.id);
      // correct answer object unchanged
      assert.strictEqual(key(item.options[item.correct]), key(orig.options[0]), 'correct option preserved ' + item.id);
      // options are a cyclic rotation of the original list
      const origKeys = orig.options.map(key);
      const newKeys = item.options.map(key);
      const shift = ((orig.correct - item.correct) % 4 + 4) % 4;
      const expected = origKeys.slice(shift).concat(origKeys.slice(0, shift));
      assert.deepStrictEqual(newKeys, expected, 'options rotated deterministically ' + item.id);
      rotationOffsets.push(item.correct);
    });
    assert.ok(rotationOffsets.every((c) => c >= 0 && c <= 3));

    // log entry shape + no absolute paths leaking into deterministic log
    const logA = lib.readJson(path.join(tA, 'rework-log.json'));
    assert.strictEqual(logA.version, 1);
    assert.strictEqual(logA.entries.length, 1);
    assert.strictEqual(logA.entries[0].action, 'rebalance-mc');
    assert.deepStrictEqual(logA.entries[0].before, [mcPub6, 0, 0, 0]);
    assert.deepStrictEqual(logA.entries[0].after, expectedBalanced);
    assert.ok(!JSON.stringify(logA).includes(tA), 'log contains no absolute temp paths');

    // idempotent: second apply is a no-op
    const mcBefore = fs.readFileSync(path.join(tA, 'bank', 'mc.json'), 'utf8');
    const logBefore = fs.readFileSync(path.join(tA, 'rework-log.json'), 'utf8');
    const rAgain = rework.rework({ apply: true, date: '2027-01-01', seed: '2026',
      bankDir: path.join(tA, 'bank'), publicDir: path.join(tA, 'public'), logFile: path.join(tA, 'rework-log.json') });
    assert.strictEqual(rAgain.ok, true);
    assert.strictEqual(rAgain.actions.length, 0, 'second apply makes no changes');
    assert.strictEqual(fs.readFileSync(path.join(tA, 'bank', 'mc.json'), 'utf8'), mcBefore);
    assert.strictEqual(fs.readFileSync(path.join(tA, 'rework-log.json'), 'utf8'), logBefore);
  }
  {
    // retire operation records status, reason, log entry and rebuilds without the item
    const tmp = makeTmp('retire');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    fs.mkdirSync(path.join(tmp, 'public'), { recursive: true });
    const noApply = rework.rework({ retire: ['rar-07=replaced'], bankDir: path.join(tmp, 'bank') });
    assert.strictEqual(noApply.ok, false);
    assert.ok(noApply.errors.some((e) => /requires --apply/.test(e)));
    const badId = rework.rework({ apply: true, retire: ['nope-99=no such item'], date: '2026-12-30',
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), logFile: path.join(tmp, 'log.json') });
    assert.strictEqual(badId.ok, false);
    assert.ok(badId.errors.some((e) => /id not found: nope-99/.test(e)));
    const res = rework.rework({ apply: true, retire: ['rar-07=Replaced by a sharper prompt'], date: '2026-12-30',
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), logFile: path.join(tmp, 'log.json') });
    assert.strictEqual(res.ok, true, res.errors.join('; '));
    assert.ok(res.actions.some((a) => a.action === 'retire' && a.id === 'rar-07'));
    const banks = readBanksFrom(path.join(tmp, 'bank'));
    const retired = banks.rarity.items.find((it) => it.id === 'rar-07');
    assert.strictEqual(retired.status, 'retired');
    assert.strictEqual(retired.retiredAt, '2026-12-30');
    assert.strictEqual(retired.retiredReason, 'Replaced by a sharper prompt');
    assert.strictEqual(res.report.counts.rarity.published, baseRes.report.counts.rarity.published - 1);
    const runtime = JSON.parse(fs.readFileSync(path.join(tmp, 'public', 'questions.json'), 'utf8'));
    assert.ok(!runtime.rarity.some((it) => it.id === 'rar-07'), 'retired item excluded from runtime');
    assert.strictEqual(runtime.rarity.length, baseRes.report.counts.rarity.published - 1);
    const log = lib.readJson(path.join(tmp, 'log.json'));
    const entry = log.entries.find((e) => e.action === 'retire');
    assert.ok(entry && entry.id === 'rar-07' && entry.reason === 'Replaced by a sharper prompt' && entry.date === '2026-12-30');
    assert.ok(!JSON.stringify(log).includes(tmp), 'retire log contains no absolute paths');
    // retire again is rejected
    const again = rework.rework({ apply: true, retire: ['rar-07=again'], date: '2026-12-30',
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'), logFile: path.join(tmp, 'log.json') });
    assert.strictEqual(again.ok, false);
    assert.ok(again.errors.some((e) => /already retired/.test(e)));
    // CLI flag handling for --retire
    const cliRetire = node('rework.js', ['--retire', 'rar-06=needs update', '--bank', path.join(tmp, 'bank')]);
    assert.strictEqual(cliRetire.status, 1, '--retire without --apply fails');
  }
  console.log('ok rework --apply: deterministic balance, content/rotation preserved, retire + rework log, idempotent');

  /* ---------- 8. package scripts exist ---------- */
  {
    const pkg = lib.readJson(path.join(ROOT, 'package.json'));
    ['questions:build', 'questions:validate', 'questions:generate', 'questions:rework', 'test:questions'].forEach((name) => {
      assert.ok(pkg.scripts && pkg.scripts[name], 'package.json script present: ' + name);
    });
    assert.ok(pkg.scripts.test.includes('tests/questions.test.js'), 'npm test includes questions tests');
    assert.deepStrictEqual(Object.keys(pkg.dependencies || {}), ['pg'], 'only the PostgreSQL driver is a runtime dependency');
  }
  console.log('ok package scripts wired');

  console.log('QUESTIONS-TESTS-OK');
} finally {
  cleanup();
}
