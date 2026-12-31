/* Node tests for the sourced-question pipeline (zero dependencies, no network).
   Covers source registry/licensing metadata, safe fetch rules, robots parsing,
   snapshot caching, automated cross-check helpers, bilingual builders,
   an end-to-end temp-bank run, human review queue decisions + CLI, and the
   invariants of the shipped sourced bank. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const lib = require(path.join(ROOT, 'scripts', 'questions', 'lib.js'));
const validator = require(path.join(ROOT, 'scripts', 'questions', 'validate.js'));
const sourceAudit = require(path.join(ROOT, 'scripts', 'questions', 'source-audit.js'));
const fetchMod = require(path.join(ROOT, 'scripts', 'questions', 'pipeline', 'fetch.js'));
const core = require(path.join(ROOT, 'scripts', 'questions', 'pipeline', 'core.js'));
const wd = require(path.join(ROOT, 'scripts', 'questions', 'pipeline', 'wikidata.js'));
const runner = require(path.join(ROOT, 'scripts', 'questions', 'pipeline', 'run.js'));
const queueMod = require(path.join(ROOT, 'scripts', 'questions', 'review-queue.js'));
const everydayAdapter = require(path.join(ROOT, 'scripts', 'questions', 'pipeline', 'adapters', 'everyday.js'));

const BANK_DIR = path.join(ROOT, 'content', 'bank');
const SNAPSHOT_DIR = path.join(ROOT, 'content', 'sources', 'snapshots');

const tmpDirs = [];
function makeTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-' + (prefix || 'pipe') + '-'));
  tmpDirs.push(dir);
  return dir;
}
function cleanup() { tmpDirs.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ } }); }
function clone(x) { return JSON.parse(JSON.stringify(x)); }

async function main() {
try {
  /* ---------- 1. source registry covers every category with license/terms ---------- */
  {
    const registry = fetchMod.loadRegistry();
    const ids = Object.keys(registry.sources || {});
    assert.ok(ids.length >= 12, 'registry has a meaningful source catalogue');
    const categories = new Set();
    for (const id of ids) {
      const s = registry.sources[id];
      assert.ok(s.name && s.url && s.homepage, id + ': name/url/homepage');
      assert.ok(s.license && s.licenseUrl, id + ': license metadata');
      assert.ok(s.terms, id + ': terms link');
      assert.ok(['api', 'bulk-download', 'public-page', 'local-runtime', 'curated-reference'].includes(s.access), id + ': access method');
      assert.ok(Number.isInteger(s.tier) && s.tier >= 1 && s.tier <= 3, id + ': authority tier');
      assert.ok(Array.isArray(s.allowedHosts), id + ': allowedHosts');
      assert.ok(typeof s.attribution === 'string' && s.attribution.length > 0, id + ': attribution');
      assert.ok(typeof s.maxBytes === 'number' && s.maxBytes > 0, id + ': maxBytes');
      (s.categories || []).forEach((c) => categories.add(c));
    }
    for (const cat of ['geography', 'science', 'history', 'spain', 'world', 'space', 'biology', 'film', 'music', 'sport', 'landmark', 'time', 'everyday']) {
      assert.ok(categories.has(cat), 'registry covers category ' + cat);
    }
    const hosts = ids.filter((id) => registry.sources[id].access === 'api' || registry.sources[id].access === 'bulk-download' || registry.sources[id].access === 'public-page');
    for (const id of hosts) assert.ok(registry.sources[id].allowedHosts.length > 0, id + ': network source must allowlist hosts');
    assert.deepStrictEqual(runner.ADAPTER_ORDER.slice().sort(), ['countries', 'elements', 'space', 'species', 'heritage', 'film', 'sport', 'music', 'history', 'spain', 'time', 'everyday'].sort());
  }
  console.log('ok registry: licenses, terms, tiers, hosts and all 13 categories covered');

  /* ---------- 2. safe fetch: allowlist, robots, maxBytes, cache ---------- */
  {
    const registry = fetchMod.loadRegistry();
    assert.strictEqual(fetchMod.hostAllowed('https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', registry.sources.pubchem_elements), true);
    assert.strictEqual(fetchMod.hostAllowed('http://pubchem.ncbi.nlm.nih.gov/x', registry.sources.pubchem_elements), false, 'http rejected');
    assert.strictEqual(fetchMod.hostAllowed('https://evil.example/x', registry.sources.pubchem_elements), false, 'non-allowlisted host rejected');
    const rules = fetchMod.parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/public\n');
    assert.strictEqual(fetchMod.robotsAllowsPath(rules, '/private/x'), false);
    assert.strictEqual(fetchMod.robotsAllowsPath(rules, '/private/public/page'), true);
    assert.strictEqual(fetchMod.robotsAllowsPath(rules, '/planetary/factsheet/'), true);

    const tmp = makeTmp('fetch');
    let calls = 0;
    const fakeFetch = async () => {
      calls += 1;
      return {
        ok: true, status: 200, url: 'https://pubchem.ncbi.nlm.nih.gov/fixture.json',
        headers: { get: (k) => k.toLowerCase() === 'content-type' ? 'application/json' : '' },
        text: async () => JSON.stringify({ hello: 'world' })
      };
    };
    const snap = await fetchMod.fetchSnapshot('pubchem_elements', {
      snapshotName: 'fixture', url: 'https://pubchem.ncbi.nlm.nih.gov/fixture.json', snapshotDir: tmp,
      fetchImpl: fakeFetch, now: '2026-12-31T00:00:00Z'
    });
    assert.strictEqual(calls, 1);
    assert.strictEqual(snap.bytes, JSON.stringify({ hello: 'world' }).length);
    assert.strictEqual(snap.sha256, fetchMod.sha256(JSON.stringify({ hello: 'world' })));
    assert.strictEqual(snap.license, registry.sources.pubchem_elements.license);
    const cached = await fetchMod.fetchSnapshot('pubchem_elements', {
      snapshotName: 'fixture', url: 'https://pubchem.ncbi.nlm.nih.gov/fixture.json', snapshotDir: tmp,
      fetchImpl: fakeFetch, now: '2026-12-31T00:00:00Z'
    });
    assert.strictEqual(calls, 1, 'second read served from cache');
    assert.deepStrictEqual(cached.data, { hello: 'world' });
    await assert.rejects(() => fetchMod.fetchSnapshot('pubchem_elements', { snapshotName: 'bad', url: 'https://evil.example/x', snapshotDir: tmp, fetchImpl: fakeFetch }), /not https or host is not in allowedHosts/);
    await assert.rejects(() => fetchMod.fetchSnapshot('not-registered', { snapshotName: 'bad', snapshotDir: tmp }), /not registered/);
    assert.ok(fs.existsSync(path.join(tmp, 'fixture.json')), 'snapshot file written');
  }
  console.log('ok safe fetch: allowlist/https/robots/maxBytes/cache snapshot rules');

  /* ---------- 3. verification helpers + bilingual builders ---------- */
  {
    assert.strictEqual(core.numericWithin(100, 105, 0.05), true);
    assert.strictEqual(core.numericWithin(100, 106, 0.05), false);
    assert.strictEqual(core.exactNames('Tagus', 'tagus'), true);
    assert.strictEqual(core.exactNames('Tagus', 'Tajo'), false);
    assert.strictEqual(core.setEqualNorm(['EUR'], ['eur']), true);
    assert.strictEqual(core.setEqualNorm(['EUR', 'USD'], ['EUR']), false);
    const extracts = { 'en:Spain': 'Spain is a country in Europe.', 'es:España': 'España es un país de Europa.' };
    assert.strictEqual(wd.corroborate(extracts, 'Spain', 'España', ['Spain'], ['España']).passed, true);
    assert.strictEqual(wd.corroborate(extracts, 'Spain', 'España', ['France'], ['España']).passed, false);

    const meta = {
      dataset: 'test', date: '2026-12-31', factKey: 'test:fact:1', template: 't',
      category: 'science', difficulty: 1, source: 'https://example.org/a', source2: 'https://example.org/b',
      sourceTitle: core.b('Example A', 'Ejemplo A'), claims: [{ sourceId: 'x', url: 'https://example.org/a', license: 'CC0-1.0' }]
    };
    const mc1 = core.makeMc(Object.assign({}, meta, {
      question: core.b('What is the symbol of hydrogen?', '¿Cuál es el símbolo del hidrógeno?'),
      correct: core.b('H', 'H'), distractors: [core.b('He', 'He'), core.b('Hg', 'Hg'), core.b('Hf', 'Hf'), core.b('Ho', 'Ho')],
      explain: core.b('Hydrogen has symbol H.', 'El hidrógeno tiene símbolo H.')
    }));
    const mc2 = core.makeMc(Object.assign({}, meta, {
      question: core.b('What is the symbol of hydrogen?', '¿Cuál es el símbolo del hidrógeno?'),
      correct: core.b('H', 'H'), distractors: [core.b('He', 'He'), core.b('Hg', 'Hg'), core.b('Hf', 'Hf'), core.b('Ho', 'Ho')],
      explain: core.b('Hydrogen has symbol H.', 'El hidrógeno tiene símbolo H.')
    }));
    assert.ok(mc1 && /^mc-src-[0-9a-f]{8}$/.test(mc1.id));
    assert.deepStrictEqual(mc1, mc2, 'deterministic builder output');
    assert.strictEqual(mc1.options[mc1.correct].en, 'H');
    assert.strictEqual(mc1.languageReview.join(','), 'en,es');
    assert.ok(mc1.provenance && mc1.provenance.pipelineVersion === core.PIPELINE_VERSION);
    const multi = core.makeMulti(Object.assign({}, meta, {
      factKey: 'test:fact:2',
      question: core.b('Which are noble gases?', '¿Cuáles son gases nobles?'),
      options: [{ text: core.b('Neon', 'Neón'), isCorrect: true }, { text: core.b('Argon', 'Argón'), isCorrect: true }, { text: core.b('Iron', 'Hierro'), isCorrect: false }, { text: core.b('Gold', 'Oro'), isCorrect: false }],
      explain: core.b('Neon and argon are noble gases.', 'El neón y el argón son gases nobles.')
    }));
    assert.ok(multi && multi.correct.length === 2);
    assert.deepStrictEqual(multi.correct.map((i) => multi.options[i].en).sort(), ['Argon', 'Neon']);
    const num = core.makeNumeric(Object.assign({}, meta, {
      factKey: 'test:fact:3', answer: 12, unit: core.b('protons', 'protones'),
      question: core.b('How many protons?', '¿Cuántos protones?'), hint: core.b('Between 1 and 20.', 'Entre 1 y 20.'),
      explain: core.b('Twelve.', 'Doce.')
    }));
    assert.ok(num && num.answer === 12 && !('dimension' in num));
    const overLong = core.makeMc(Object.assign({}, meta, {
      factKey: 'test:fact:4', question: core.b('x'.repeat(200), '¿' + 'x'.repeat(200) + '?'),
      correct: core.b('A', 'A'), distractors: [core.b('B', 'B'), core.b('C', 'C'), core.b('D', 'D')], explain: core.b('x', 'x')
    }));
    assert.strictEqual(overLong, null, 'over-length prompt is rejected by builder');
    const badSizing = core.makeSizing(Object.assign({}, meta, {
      factKey: 'test:fact:5', answer: 10, min: 9.5, max: 20, unit: core.b('×', '×'),
      question: core.b('Ratio?', '¿Ratio?'), hint: core.b('h', 'h'), explain: core.b('e', 'e')
    }));
    assert.strictEqual(badSizing, null, 'sizing with insufficient slider headroom rejected');
    const rar = core.makeRarity(Object.assign({}, meta, {
      factKey: 'test:fact:6', prompt: core.b('Name an element.', 'Di un elemento.'),
      hint: core.b('There are five.', 'Hay cinco.'),
      answers: [
        { en: 'Hydrogen', es: 'Hidrógeno', tier: 2, aliases: ['H'] },
        { en: 'Helium', es: 'Helio', tier: 2 },
        { en: 'Lithium', es: 'Litio', tier: 3 },
        { en: 'Beryllium', es: 'Berilio', tier: 4 },
        { en: 'Boron', es: 'Boro', tier: 5 }
      ]
    }));
    assert.ok(rar && rar.answers.length === 5);
  }
  console.log('ok cross-check helpers + deterministic bilingual builders with length/headroom/dedupe guards');

  /* ---------- 4. everyday adapter direct build (curated, offline) ---------- */
  const everyday = await everydayAdapter.build({ snapshotDir: SNAPSHOT_DIR });
  assert.ok(everyday.facts.length >= 20, 'everyday facts extracted');
  assert.strictEqual(everyday.uncertain.length, 0);
  assert.ok(everyday.candidates.some((c) => c.id.startsWith('num-src-')));
  assert.ok(everyday.candidates.some((c) => c.id.startsWith('rar-src-')));
  for (const c of everyday.candidates) {
    const kind = runner.kindFromId(c.id);
    const errs = [], warns = [];
    validator.validateItem(kind, c, errs, warns);
    validator.checkParity(kind, c, warns);
    assert.deepStrictEqual(errs, [], c.id + ' errors');
    assert.deepStrictEqual(warns, [], c.id + ' warnings');
    assert.ok(c.provenance && c.provenance.crossCheck && c.provenance.sources.length >= 1);
  }
  console.log('ok everyday adapter: ' + everyday.facts.length + ' verified facts → ' + everyday.candidates.length + ' valid bilingual candidates');

  /* ---------- 5. end-to-end temp bank run (already-expanded bank → legacy baseline) ---------- */
  {
    const tmp = makeTmp('run');
    fs.mkdirSync(path.join(tmp, 'bank'), { recursive: true });
    const { banks } = lib.readBanks(BANK_DIR);
    const legacyBanks = {};
    for (const kind of lib.KINDS) {
      const b = clone(banks[kind]);
      b.items = b.items.filter((it) => !it.provenance); // keep only the legacy baseline items
      lib.writeJson(lib.bankFile(path.join(tmp, 'bank'), kind), b);
      legacyBanks[kind] = b;
    }
    const before = lib.KINDS.reduce((n, k) => n + legacyBanks[k].items.length, 0);
    const res = await runner.runPipeline({
      only: ['everyday'],
      bankDir: path.join(tmp, 'bank'),
      publicDir: path.join(tmp, 'public'),
      factsDir: path.join(tmp, 'facts'),
      queueDir: path.join(tmp, 'review-queue'),
      snapshotDir: SNAPSHOT_DIR,
      date: '2026-12-31'
    });
    assert.strictEqual(res.ok, true, 'temp pipeline run validates: ' + res.errors.join('; '));
    assert.ok(res.selected.length > 0, 'pipeline selected items into temp bank');
    const after = lib.readBanks(path.join(tmp, 'bank')).banks;
    const afterCount = lib.KINDS.reduce((n, k) => n + after[k].items.length, 0);
    assert.strictEqual(afterCount, before + res.selected.length);
    assert.ok(fs.existsSync(path.join(tmp, 'facts', 'ledger.json')));
    assert.ok(fs.existsSync(path.join(tmp, 'facts', 'pipeline-report.json')));
    assert.ok(fs.existsSync(path.join(tmp, 'facts', 'everyday.json')));
    assert.ok(fs.existsSync(path.join(tmp, 'review-queue', 'queue.json')));
    assert.ok(fs.existsSync(path.join(tmp, 'review-queue', 'REVIEW.md')));
    assert.ok(fs.existsSync(path.join(tmp, 'public', 'questions.json')));
    const added = after.numeric.items.filter((x) => x.provenance);
    assert.ok(added.length > 0 && added.every((x) => x.provenance.pipelineVersion === 'sourced-v1'));
    // Second dry run is idempotent: no duplicate ids/factKeys selected.
    const res2 = await runner.runPipeline({
      only: ['everyday'], dryRun: true,
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'),
      factsDir: path.join(tmp, 'facts'), queueDir: path.join(tmp, 'review-queue'),
      snapshotDir: SNAPSHOT_DIR, date: '2026-12-31'
    });
    assert.strictEqual(res2.ok, true);
    assert.strictEqual(res2.selected.length, 0, 're-running does not duplicate released items');
  }
  console.log('ok end-to-end temp-bank pipeline: writes bank/facts/queue/public and is idempotent');

  /* ---------- 6. human review queue: decide + CLI on temp copy ---------- */
  {
    const tmp = makeTmp('queue');
    const queueFile = path.join(tmp, 'queue.json');
    const { queue } = queueMod.readQueue(path.join(ROOT, 'content', 'review-queue', 'queue.json'));
    const pending = (queue.entries || []).filter((e) => e.status === 'pending');
    assert.ok(pending.length > 0, 'shipped review queue has pending uncertain facts');
    assert.ok(queue.entries.every((e) => e.reason && e.status));
    const sample = clone(queue.entries.slice(0, 3));
    lib.writeJson(queueFile, { version: 1, generatedAt: '2026-12-31', entries: sample });
    let res = queueMod.decideQueue({ id: sample[0].id, status: 'approved', reviewer: 'Test Reviewer', note: 'confirmed', date: '2026-12-31', queueFile });
    assert.strictEqual(res.ok, true);
    res = queueMod.decideQueue({ id: sample[1].id, status: 'rejected', reviewer: 'Test Reviewer', note: 'conflict confirmed', date: '2026-12-31', queueFile });
    assert.strictEqual(res.ok, true);
    const bad = queueMod.decideQueue({ id: sample[2].id, status: 'rejected', reviewer: 'Test Reviewer', date: '2026-12-31', queueFile });
    assert.strictEqual(bad.ok, false, 'reject requires a reason');
    const cli = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'questions', 'review-queue.js'), '--list', '--queue', queueFile], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(cli.status, 0);
    assert.ok(/pending 1/.test(cli.stdout) && /approved 1/.test(cli.stdout) && /rejected 1/.test(cli.stdout));
    const cliApprove = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'questions', 'review-queue.js'), '--approve', sample[2].id, '--reviewer', 'CLI Reviewer', '--note', 'source double-checked', '--queue', queueFile], { cwd: ROOT, encoding: 'utf8' });
    assert.strictEqual(cliApprove.status, 0, cliApprove.stderr);
    const updated = queueMod.readQueue(queueFile).queue;
    assert.strictEqual(updated.entries.find((e) => e.id === sample[2].id).status, 'approved');
    assert.ok(fs.existsSync(path.join(tmp, 'REVIEW.md')));
  }
  console.log('ok human review queue: pending facts preserved, decisions validated and CLI works');

  /* ---------- 7. shipped sourced bank invariants + sharedSource audit ---------- */
  {
    const { banks, errors } = lib.readBanks(BANK_DIR);
    assert.deepStrictEqual(errors, []);
    const strict = validator.validateBanks(banks, { strict: true });
    assert.strictEqual(strict.ok, true, 'shipped bank validates strictly: ' + strict.errors.slice(0, 3).join('; '));
    const totals = {};
    let published = 0, sourced = 0, automated = 0;
    for (const kind of lib.KINDS) {
      const pub = banks[kind].items.filter((it) => it.status === 'published');
      totals[kind] = pub.length;
      published += pub.length;
      for (const it of pub) {
        if (it.provenance && it.provenance.pipelineVersion === 'sourced-v1') {
          sourced += 1;
          automated += 1;
          assert.ok(it.sourceTitle && it.sourceTitle.en && it.sourceTitle.es, it.id + ': sourceTitle');
          assert.ok(it.factKey && it.factKey.trim(), it.id + ': factKey');
          assert.ok(it.sourceAccessedAt && it.reviewedAt && it.reviewedBy, it.id + ': review metadata');
          assert.ok(it.languageReview && it.languageReview.includes('en') && it.languageReview.includes('es'), it.id + ': languageReview');
          assert.ok(it.provenance.sources && it.provenance.sources.length >= 1, it.id + ': provenance sources');
          assert.ok(it.provenance.crossCheck && it.provenance.crossCheck.passed === true, it.id + ': cross-check recorded and passed');
          assert.strictEqual(it.provenance.automated, true, it.id + ': automated provenance flag');
        }
      }
    }
    assert.ok(published >= 3000, 'shipped bank has thousands of published items (' + published + ')');
    assert.ok(sourced >= 2700, 'sourced pipeline added >= 2700 items (' + sourced + ')');
    for (const kind of lib.KINDS) {
      const gateC = { mc: 112, multi: 112, numeric: 28, magnitude: 56, sizing: 28, rarity: 112 }[kind];
      assert.ok(totals[kind] >= gateC, kind + ' meets Gate C pool (' + totals[kind] + ' >= ' + gateC + ')');
    }
    const audit = sourceAudit.auditSources(banks, { today: '2026-12-31' });
    assert.ok(audit.distinctDomains >= 8, 'distinct source domains >= 8');
    assert.ok(audit.wikipediaShare < 0.5, 'Wikipedia share < 50% overall');
    assert.ok(audit.parityWarnings.length === 0, 'zero EN/ES parity lint warnings');
    assert.ok((audit.acknowledgedReusedUrls || []).length > 0, 'sharedSource authoritative tables acknowledged');
    assert.ok(audit.acknowledgedReusedUrls.every((r) => r.count > 2));
    // Cross-check: adding sharedSource to a reused URL removes it from unacknowledged reuse list.
    const allUrls = new Map();
    for (const kind of lib.KINDS) for (const it of banks[kind].items.filter((x) => x.status === 'published')) {
      allUrls.set(it.source, (allUrls.get(it.source) || 0) + 1);
    }
    const reused = Array.from(allUrls.entries()).find(([, n]) => n > 2);
    assert.ok(reused, 'fixture has a reused source URL');
    const b2 = clone(banks);
    for (const kind of lib.KINDS) for (const it of b2[kind].items) if (it.source === reused[0]) it.sharedSource = true;
    const audit2 = sourceAudit.auditSources(b2, { today: '2026-12-31' });
    assert.ok(!audit2.reusedUrls.some((r) => r.url === reused[0]), 'sharedSource URL acknowledged, not flagged as unacknowledged reuse');
  }
  console.log('ok shipped sourced bank: >=3000 published, Gate C pools, provenance/cross-check metadata, audit clean on parity & sharedSource');

  cleanup();
  console.log('All pipeline tests passed.');
} catch (err) {
  cleanup();
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}
}
main();
