/* Node tests for the ahead-of-time daily schedule, cooldown gates, release
   calendar/queue pipeline, legacy retired map, source policy and EN/ES parity.
   Run: node tests/schedule.test.js */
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
const scheduleLib = require(path.join(ROOT, 'scripts', 'questions', 'schedule.js'));
const queueLib = require(path.join(ROOT, 'scripts', 'questions', 'queue.js'));
const sourceAudit = require(path.join(ROOT, 'scripts', 'questions', 'source-audit.js'));
const L = require(path.join(ROOT, 'public', 'logic.js'));

const BANK_DIR = path.join(ROOT, 'content', 'bank');
const PUBLIC_DIR = path.join(ROOT, 'public');
const CONFIG_FILE = path.join(ROOT, 'content', 'schedule-config.json');

const tmpDirs = [];
function makeTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-' + (prefix || 'sched') + '-'));
  tmpDirs.push(dir);
  return dir;
}
function cleanup() {
  tmpDirs.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ } });
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }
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
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'questions', script)].concat(args || []), { cwd: ROOT, encoding: 'utf8' });
}

try {
  const { banks } = lib.readBanks(BANK_DIR);
  const schedule = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'schedule.json'), 'utf8'));
  const scheduleGlobal = require(path.join(PUBLIC_DIR, 'schedule.js'));
  const runtime = require(path.join(PUBLIC_DIR, 'questions.js'));
  const legacyRuntime = require(path.join(PUBLIC_DIR, 'questions-legacy.js'));
  const config = scheduleLib.readConfig(CONFIG_FILE);

  /* ---------- 1. shipped manifest exists, matches generator and validates ---------- */
  assert.strictEqual(scheduleGlobal.days && typeof scheduleGlobal.days, 'object');
  assert.deepStrictEqual(scheduleGlobal, schedule, 'schedule.js and schedule.json carry the same manifest');
  const built = scheduleLib.buildSchedule({ bankDir: BANK_DIR, publicDir: PUBLIC_DIR, configFile: CONFIG_FILE, check: true });
  assert.strictEqual(built.ok, true, 'schedule --check passes: ' + built.errors.concat(built.stale).join('; '));
  const valid = scheduleLib.validateSchedule(schedule, banks, {});
  assert.strictEqual(valid.ok, true, 'schedule validates: ' + valid.errors.slice(0, 5).join('; '));
  assert.strictEqual(schedule.version, 1);
  assert.strictEqual(schedule.cooldownDays, 14);
  assert.ok(schedule.bufferTargetDays >= 28, 'buffer target >= 28 days');
  assert.ok(schedule.futureDaysQueued >= schedule.bufferTargetDays, 'at least bufferTargetDays future days queued');
  assert.ok(schedule.futureDaysQueued >= 28, 'at least 28 future days queued');
  assert.strictEqual(schedule.meetsBufferTarget, true);
  assert.strictEqual(schedule.horizonDays, 90);
  assert.strictEqual(schedule.startDate, '2026-12-24');
  assert.strictEqual(schedule.endDate, '2027-03-23');
  assert.deepStrictEqual(schedule.presets, ['classic', 'full', 'general', 'naming']);
  assert.strictEqual(Object.keys(schedule.days).length, 90);
  for (const date of Object.keys(schedule.days)) {
    for (const preset of schedule.presets) {
      const slots = schedule.days[date][preset].all;
      assert.strictEqual(slots.length, 8, date + ' ' + preset + ' has 8 prompts');
      assert.strictEqual(new Set(slots.map((s) => s.id)).size, 8, date + ' ' + preset + ' unique');
      assert.ok(slots.every((s) => Number.isInteger(s.variant) && s.variant >= 0), 'slot variant recorded');
    }
  }
  // release-calendar.json is derived from the manifest and has the buffer summary.
  const calendarFile = lib.readJson(path.join(ROOT, 'content', 'release-calendar.json'));
  assert.strictEqual(calendarFile.version, 1);
  assert.strictEqual(calendarFile.bufferTargetDays, schedule.bufferTargetDays);
  assert.strictEqual(calendarFile.futureDaysQueued, schedule.futureDaysQueued);
  assert.strictEqual(calendarFile.meetsBufferTarget, true);
  assert.strictEqual(Object.keys(calendarFile.days).length, 90);
  assert.deepStrictEqual(calendarFile.queued, schedule.releaseCalendar);
  const cliCheck = node('schedule.js', ['--check']);
  assert.strictEqual(cliCheck.status, 0, 'schedule --check CLI exit 0: ' + cliCheck.stderr);
  const cliValidate = node('schedule.js', ['--validate']);
  assert.strictEqual(cliValidate.status, 0, 'schedule --validate CLI exit 0: ' + cliValidate.stderr);
  console.log('ok shipped schedule: 90 days, 4 presets, 8 prompts/day, buffer ' + schedule.futureDaysQueued + '/' + schedule.bufferTargetDays + ' days');

  /* ---------- 2. manifest-first resolution: ids, order and phrasing variants ---------- */
  let variantSlot = null;
  for (const date of Object.keys(schedule.days).sort()) {
    for (const preset of schedule.presets) {
      for (const slot of schedule.days[date][preset].all) {
        if (slot.variant > 0 && !variantSlot) variantSlot = { date, preset, slot };
      }
    }
  }
  assert.ok(variantSlot, 'manifest exercises at least one alternate phrasing variant');
  for (const date of ['2026-12-24', '2026-12-31', '2027-01-01', '2027-02-14', '2027-03-23']) {
    for (const preset of schedule.presets) {
      const mix = L.dailyPresetMix(runtime, date, preset, 'all', schedule);
      const slots = schedule.days[date][preset].all;
      assert.deepStrictEqual(mix.map((x) => x.item.id), slots.map((s) => s.id), date + ' ' + preset + ' ids come from manifest');
      assert.deepStrictEqual(mix.map((x) => x.kind), slots.map((s) => s.kind), date + ' ' + preset + ' kinds come from manifest');
      assert.deepStrictEqual(mix.map((x) => x.variant), slots.map((s) => s.variant), date + ' ' + preset + ' variants come from manifest');
      assert.deepStrictEqual(mix.map((x) => x.item.id).sort(), L.dailyMix(runtime, date, preset).map((x) => x.item.id).sort());
    }
    // App calls dailyPresetMix with a preset object (PRESETS.classic), not a string id.
    const classicObjMix = L.dailyPresetMix(runtime, date, L.PRESETS.classic, 'all', schedule);
    assert.deepStrictEqual(classicObjMix.map((x) => x.item.id), schedule.days[date].classic.all.map((s) => s.id), 'preset objects resolve the manifest too');
  }
  {
    const item = runtime.mc.find((x) => Array.isArray(x.variants) && x.variants.length) ||
      runtime.multi.find((x) => Array.isArray(x.variants) && x.variants.length) ||
      runtime.numeric.find((x) => Array.isArray(x.variants) && x.variants.length);
    assert.ok(item && item.variants.length, 'bank has an item with variants');
    const kind = runtime.mc.includes(item) ? 'mc' : (runtime.multi.includes(item) ? 'multi' : 'numeric');
    const copied = L.resolveScheduledVariant(kind, item, 1);
    assert.ok(copied && copied.id === item.id);
    assert.deepStrictEqual(copied.question, item.variants[0], 'scheduled variant wording is applied');
    assert.ok(L.resolveScheduledVariant(kind, item, 0) === item, 'variant 0 keeps base wording');
    assert.strictEqual(L.resolveScheduledVariant(kind, item, 99), null, 'out-of-range variant rejected');
    const mix = L.dailyPresetMix(runtime, variantSlot.date, variantSlot.preset, 'all', schedule);
    const bound = mix.find((x) => x.item.id === variantSlot.slot.id);
    assert.ok(bound, 'variant slot resolves in mix');
    const bankKind = variantSlot.slot.kind === 'mag' ? 'magnitude' : variantSlot.slot.kind;
    const raw = runtime[bankKind].find((x) => x.id === variantSlot.slot.id);
    assert.deepStrictEqual(bound.item.question, raw.variants[variantSlot.slot.variant - 1], 'scheduled phrasing matches stored variant');
  }
  console.log('ok manifest-first resolution: ids/order/phrasing variants (including ' + variantSlot.date + ' ' + variantSlot.preset + ')');

  /* ---------- 3. adding/retiring questions cannot rewrite scheduled archive ---------- */
  {
    const date = '2026-12-30';
    const before = L.dailyPresetMix(runtime, date, 'classic', 'all', schedule);
    // Add a brand-new published item: frozen dates must stay identical.
    const grown = clone(runtime);
    grown.mc.push(Object.assign({}, clone(runtime.mc[0]), { id: 'mc-added-later', question: { en: 'Added later?', es: '¿Añadida después?' } }));
    const afterAdd = L.dailyPresetMix(grown, date, 'classic', 'all', schedule);
    assert.deepStrictEqual(afterAdd.map((x) => [x.item.id, x.variant, x.item.question]), before.map((x) => [x.item.id, x.variant, x.item.question]), 'adding an item leaves frozen archive mix unchanged');

    // Retire one item used on that day: runtime publishes without it, legacy map keeps it.
    const retiredId = before[0].item.id;
    const kind = before[0].kind === 'mag' ? 'magnitude' : before[0].kind;
    const retiredItem = clone(runtime[kind].find((x) => x.id === retiredId));
    const trimmed = clone(runtime);
    trimmed[kind] = trimmed[kind].filter((x) => x.id !== retiredId);
    const legacy = { mc: [], multi: [], numeric: [], magnitude: [], sizing: [], rarity: [] };
    legacy[kind].push(retiredItem);
    const afterRetire = L.dailyPresetMix(trimmed, date, 'classic', 'all', schedule, legacy);
    assert.deepStrictEqual(afterRetire.map((x) => [x.item.id, x.variant, x.item.question]), before.map((x) => [x.item.id, x.variant, x.item.question]), 'retiring an item keeps archived day + phrasing via legacy map');
  }
  {
    // Rebuild with an existing manifest: frozen days are copied verbatim even
    // after bank additions/retirements; future days regenerate and validate.
    const dateRange = scheduleLib.dateRange(schedule.startDate, schedule.endDate);
    const original = scheduleLib.generateSchedule(banks, config, { existing: schedule }).schedule;
    assert.deepStrictEqual(original.days, schedule.days, 'regeneration from unchanged bank is byte-identical');
    const changed = clone(banks);
    changed.mc.items.push(Object.assign(clone(banks.mc.items[0]), {
      id: 'mc-queued-test', releaseDate: '2027-02-10', addedAt: '2026-12-31',
      question: { en: 'Queued test question?', es: '¿Pregunta en cola?' }, factKey: 'test:queued:mc'
    }));
    // Keep the rarity pool at 56 active items by adding a replacement before retiring one.
    changed.rarity.items.push(Object.assign(clone(banks.rarity.items[0]), {
      id: 'rar-queued-replacement', releaseDate: '2026-12-31', addedAt: '2026-12-31',
      prompt: { en: 'Name a replacement test prompt.', es: 'Di un enunciado de prueba.' },
      factKey: 'test:queued:rarity-replacement'
    }));
    const retired = changed.rarity.items.find((x) => x.status === 'published');
    retired.status = 'retired';
    retired.retiredAt = '2027-01-20';
    retired.retiredReason = 'test retirement';
    const gen2 = scheduleLib.generateSchedule(changed, config, { existing: schedule });
    assert.strictEqual(gen2.ok, true, gen2.errors.join('; '));
    for (const d of dateRange) {
      if (d <= schedule.frozenThrough) {
        assert.deepStrictEqual(gen2.schedule.days[d], schedule.days[d], 'frozen day ' + d + ' is never rewritten');
      }
    }
    const val2 = scheduleLib.validateSchedule(gen2.schedule, changed, {});
    assert.strictEqual(val2.ok, true, 'regenerated schedule validates: ' + val2.errors.slice(0, 5).join('; '));
    // Retired item no longer appears after its retirement date.
    for (const d of dateRange) {
      if (d < '2027-01-20') continue;
      for (const p of changed && schedule.presets) {
        const slots = gen2.schedule.days[d][p].all;
        assert.ok(!slots.some((s) => s.id === retired.id), 'retired item not scheduled on/after retiredAt (' + d + ' ' + p + ')');
      }
    }
    // Queued item appears from its releaseDate onward and is in the release calendar.
    const queuedEntry = gen2.schedule.releaseCalendar.find((r) => r.id === 'mc-queued-test');
    assert.ok(queuedEntry && queuedEntry.releaseDate === '2027-02-10', 'queued release date recorded in release calendar');
    assert.ok(queuedEntry.firstScheduledDate === null || queuedEntry.firstScheduledDate >= '2027-02-10', 'queued item never scheduled before releaseDate');
    for (const d of dateRange) {
      if (d >= '2027-02-10') continue;
      for (const p of schedule.presets) {
        assert.ok(!gen2.schedule.days[d][p].all.some((s) => s.id === 'mc-queued-test'), 'queued item excluded before releaseDate');
      }
    }
  }
  console.log('ok immutability: frozen days preserved; additions/retirements/queued release dates respected');

  /* ---------- 4. validator catches schedule integrity breaches ---------- */
  {
    function errorsFor(mutator) {
      const s = clone(schedule);
      mutator(s);
      return scheduleLib.validateSchedule(s, banks, {}).errors;
    }
    assert.ok(errorsFor((s) => { delete s.days['2027-01-05']; }).some((e) => /missing schedule day 2027-01-05/.test(e)), 'missing day');
    assert.ok(errorsFor((s) => { s.days['2027-01-05'].classic.all.pop(); }).some((e) => /expected 8 prompts/.test(e)), 'short day');
    assert.ok(errorsFor((s) => { s.days['2027-01-05'].classic.all[0].kind = 'multi'; }).some((e) => /does not match pattern/.test(e)), 'wrong kind');
    assert.ok(errorsFor((s) => { s.days['2027-01-05'].classic.all[1] = clone(s.days['2027-01-05'].classic.all[0]); }).some((e) => /duplicate id|cooldown/.test(e)), 'duplicate inside day');
    // same-day cross-preset reuse
    const errsCross = errorsFor((s) => {
      const slot = clone(s.days['2027-01-05'].classic.all[0]);
      const targetPreset = 'general';
      s.days['2027-01-05'][targetPreset].all[0] = slot;
    });
    assert.ok(errsCross.some((e) => /already used on 2027-01-05/.test(e)), 'cross-preset same-day reuse rejected');
    assert.ok(errorsFor((s) => { s.days['2027-01-05'].classic.all[0].id = 'does-not-exist'; }).some((e) => /unknown item/.test(e)), 'unknown item id rejected');
    assert.ok(errorsFor((s) => { s.days['2027-01-05'].classic.all[0].variant = 99; }).some((e) => /variant .* out of range/.test(e)), 'bad variant rejected');
    assert.ok(errorsFor((s) => { s.bufferTargetDays = s.futureDaysQueued + 5; s.meetsBufferTarget = true; }).some((e) => /below bufferTargetDays|meetsBufferTarget/.test(e)), 'buffer shortfall rejected');
    // cooldown: repeat an item 3 days later in the same preset (id + variant gates)
    const errsCool = errorsFor((s) => {
      const first = s.days['2027-01-05'].classic.all[0];
      s.days['2027-01-08'].classic.all[0] = clone(first);
    });
    assert.ok(errsCool.some((e) => /item .* repeats within 14-day cooldown/.test(e)), 'item cooldown gate');
    assert.ok(errsCool.some((e) => /variant .* repeats within 14-day cooldown/.test(e)), 'variant cooldown gate');
    // releaseDate violation: find an item with explicit releaseDate in changed bank test fixture
    const activeCheck = scheduleLib.itemActiveOnDate({ status: 'published', addedAt: '2026-12-31', releaseDate: '2027-02-10' }, '2027-01-15', schedule);
    assert.strictEqual(activeCheck, false, 'item not active before releaseDate');
    assert.strictEqual(scheduleLib.itemActiveOnDate({ status: 'published', addedAt: '2026-12-31', releaseDate: '2027-02-10' }, '2027-02-10', schedule), true, 'active on releaseDate');
    assert.strictEqual(scheduleLib.itemActiveOnDate({ status: 'published', addedAt: '2026-12-31', reviewAfter: '2027-01-10' }, '2027-01-11', schedule), false, 'expired reviewAfter excluded');
    assert.strictEqual(scheduleLib.itemActiveOnDate({ status: 'retired', addedAt: '2026-12-01', retiredAt: '2026-12-20' }, '2026-12-15', schedule), true, 'retired item valid before retiredAt');
    assert.strictEqual(scheduleLib.itemActiveOnDate({ status: 'retired', addedAt: '2026-12-01', retiredAt: '2026-12-20' }, '2026-12-20', schedule), false, 'retired item invalid on retiredAt');
  }
  console.log('ok schedule validator rejects missing days, bad patterns/ids/variants, cross-preset reuse, item/variant cooldown and buffer shortfall');

  /* ---------- 5. pipeline queues future questions with a release date ---------- */
  {
    const tmp = makeTmp('queue');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    copyDir(PUBLIC_DIR, path.join(tmp, 'public'));
    const tb = lib.readBanks(path.join(tmp, 'bank')).banks;
    const cloneItem = clone(tb.mc.items[0]);
    cloneItem.id = 'mc-queue-01';
    cloneItem.question = { en: 'Queued future question?', es: '¿Pregunta futura en cola?' };
    cloneItem.factKey = 'test:queue:future';
    delete cloneItem.releaseDate;
    cloneItem.addedAt = '2026-12-31';
    tb.mc.items.push(cloneItem);
    lib.writeJson(path.join(tmp, 'bank', 'mc.json'), tb.mc);
    // Build baseline schedule for the temp bank so queue can reschedule it.
    const baseBuild = scheduleLib.buildSchedule({
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'),
      configFile: CONFIG_FILE, calendarFile: path.join(tmp, 'calendar.json')
    });
    assert.strictEqual(baseBuild.ok, true, baseBuild.errors.join('; '));
    const queueRes = queueLib.queueItem({
      id: 'mc-queue-01', releaseDate: '2027-02-10', date: '2026-12-31',
      bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public'),
      logFile: path.join(tmp, 'rework-log.json'), configFile: CONFIG_FILE,
      calendarFile: path.join(tmp, 'calendar.json')
    });
    assert.strictEqual(queueRes.ok, true, 'queue succeeds: ' + queueRes.errors.join('; '));
    const queuedBank = lib.readBanks(path.join(tmp, 'bank')).banks;
    assert.strictEqual(queuedBank.mc.items.find((x) => x.id === 'mc-queue-01').releaseDate, '2027-02-10');
    const log = lib.readJson(path.join(tmp, 'rework-log.json'));
    assert.ok(log.entries.some((e) => e.action === 'queue' && e.id === 'mc-queue-01' && e.releaseDate === '2027-02-10'));
    const tmpSchedule = lib.readJson(path.join(tmp, 'public', 'schedule.json'));
    const tmpCal = lib.readJson(path.join(tmp, 'calendar.json'));
    const queuedCal = tmpCal.queued.find((q) => q.id === 'mc-queue-01');
    assert.ok(queuedCal && queuedCal.releaseDate === '2027-02-10', 'calendar lists queued release date');
    assert.ok(tmpSchedule.releaseCalendar.some((q) => q.id === 'mc-queue-01' && q.releaseDate === '2027-02-10'));
    const tmpVal = scheduleLib.validateSchedule(tmpSchedule, queuedBank, {});
    assert.strictEqual(tmpVal.ok, true, 'schedule stays valid after queue: ' + tmpVal.errors.slice(0, 5).join('; '));
    // Before releaseDate (and outside frozen Jan 1), queued item is not scheduled.
    for (const date of scheduleLib.dateRange('2027-01-02', '2027-02-09')) {
      for (const p of tmpSchedule.presets) {
        assert.ok(!tmpSchedule.days[date][p].all.some((s) => s.id === 'mc-queue-01'), 'queued item absent before releaseDate on ' + date);
      }
    }
    const queuedCalEntry = tmpCal.queued.find((q) => q.id === 'mc-queue-01');
    assert.ok(tmpSchedule.days['2027-02-10'] && Object.values(tmpSchedule.days['2027-02-10']).some((p) => p.all.some((s) => s.id === 'mc-queue-01')) ||
      queuedCalEntry.firstScheduledDate === null || queuedCalEntry.firstScheduledDate >= '2027-02-10', 'queued item scheduled no earlier than releaseDate');
    // Queue rejects invalid cases.
    assert.strictEqual(queueLib.queueItem({ id: 'nope', releaseDate: '2027-02-10', bankDir: path.join(tmp, 'bank') }).ok, false);
    assert.strictEqual(queueLib.queueItem({ id: 'mc-queue-01', releaseDate: 'not-a-date', bankDir: path.join(tmp, 'bank') }).ok, false);
    assert.strictEqual(queueLib.queueItem({ id: 'mc-queue-01', releaseDate: '2026-01-01', bankDir: path.join(tmp, 'bank') }).ok, false, 'releaseDate before addedAt rejected');
    const cliHelp = node('queue.js', ['--help']);
    assert.strictEqual(cliHelp.status, 0);
  }
  console.log('ok queue pipeline: releaseDate set, log appended, release calendar updated, schedule valid, invalid queues rejected');

  /* ---------- 6. retired items compile into legacy map for old links ---------- */
  {
    const tmp = makeTmp('legacy');
    copyDir(BANK_DIR, path.join(tmp, 'bank'));
    fs.mkdirSync(path.join(tmp, 'public'), { recursive: true });
    const tb = lib.readBanks(path.join(tmp, 'bank')).banks;
    const target = tb.mc.items.find((x) => x.id === 'mc-01');
    target.status = 'retired';
    target.retiredAt = '2027-01-05';
    target.retiredReason = 'test';
    lib.writeJson(path.join(tmp, 'bank', 'mc.json'), tb.mc);
    const res = builder.build({ bankDir: path.join(tmp, 'bank'), publicDir: path.join(tmp, 'public') });
    assert.strictEqual(res.ok, true, res.errors.join('; '));
    const json = lib.readJson(path.join(tmp, 'public', 'questions.json'));
    assert.ok(!json.mc.some((x) => x.id === 'mc-01'), 'retired item excluded from live runtime');
    const legacySrc = fs.readFileSync(path.join(tmp, 'public', 'questions-legacy.js'), 'utf8');
    assert.ok(legacySrc.includes('SABER_LEGACY_DATA') && legacySrc.includes('"mc-01"'), 'legacy bundle retains retired item');
    // Scheduling existing manifest with retired item retiredAt after past dates still validates.
    const vm = require('vm');
    const sandbox = { window: {} };
    sandbox.window = sandbox;
    vm.runInNewContext(legacySrc, sandbox);
    assert.ok(sandbox.SABER_LEGACY_DATA.mc.some((x) => x.id === 'mc-01'), 'legacy global exposes retired payload');
    // app.js finds legacy items and preserves variants in challenge links.
    const appSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'app.js'), 'utf8');
    assert.ok(appSrc.includes('SABER_LEGACY_DATA') && appSrc.includes('function sourceLinkHtml') && appSrc.includes('@v'));
  }
  console.log('ok legacy map: retired items excluded from live bank but retained for archive/challenge links');

  /* ---------- 7. source policy audit + EN/ES parity lint ---------- */
  {
    const audit = sourceAudit.auditSources(banks, { today: '2026-12-31' });
    const expectedPublished = lib.KINDS.reduce((n, k) => n + banks[k].items.filter((it) => it.status === 'published').length, 0);
    assert.strictEqual(audit.total, expectedPublished);
    assert.ok(audit.total >= 3000, 'expanded bank has thousands of published items');
    assert.ok(audit.distinctDomains >= 8);
    assert.ok(audit.wikipediaShare < 0.5, 'Wikipedia share below 50% overall');
    assert.ok(audit.topDomains[0].count > 0);
    assert.ok(audit.metadata.reviewedBy === audit.total && audit.metadata.reviewedAt === audit.total && audit.metadata.sourceAccessedAt === audit.total);
    assert.ok(audit.missing.some((m) => m.field === 'sourceTitle' || m.field === 'factKey'), 'audit reports legacy metadata gaps honestly');
    assert.strictEqual(audit.parityWarnings.length, 0, 'current bank is parity-lint clean');
    assert.ok((audit.acknowledgedReusedUrls || []).length > 0, 'shared authoritative tables acknowledged');
    const strictAudit = sourceAudit.auditSources(banks, { today: '2026-12-31' });
    assert.ok(strictAudit.breaches.length > 0);
    // EN/ES parity lint catches Spanish punctuation and identical prose.
    const bad = clone(banks);
    bad.mc.items[0].question.es = 'Cual es el rio mas largo?';
    bad.mc.items[1].explain = { en: 'This is an identical English explanation.', es: 'This is an identical English explanation.' };
    const val = validator.validateBanks(bad);
    assert.ok(val.warnings.some((w) => /mc-01.*opening "¿"/.test(w)), 'missing Spanish ¿ is flagged');
    assert.ok(val.warnings.some((w) => /identical/.test(w)), 'identical EN/ES prose is flagged');
    const strict = validator.validateBanks(bad, { strict: true });
    assert.strictEqual(strict.ok, false, 'parity lint fails under --strict');
    // New metadata fields validate.
    const ok = clone(banks);
    Object.assign(ok.mc.items[0], {
      releaseDate: '2027-02-10', source2: 'https://www.ine.es/', sourceSnapshotUrl: 'https://web.archive.org/web/2026/https://example.org',
      languageReview: ['en', 'es']
    });
    delete ok.mc.items[0].retiredAt;
    assert.strictEqual(validator.validateBanks(ok).ok, true);
    ok.mc.items[0].releaseDate = '10-02-2027';
    ok.mc.items[0].source2 = 'not a url';
    ok.mc.items[0].languageReview = ['fr'];
    const badMeta = validator.validateBanks(ok);
    assert.ok(badMeta.errors.some((e) => /releaseDate must be YYYY-MM-DD/.test(e)));
    assert.ok(badMeta.errors.some((e) => /source2 must be an http\(s\) URL/.test(e)));
    assert.ok(badMeta.errors.some((e) => /languageReview/.test(e)));
  }
  console.log('ok source policy audit + EN/ES parity lint + queue metadata validation');

  /* ---------- 8. scripts wired and docs present ---------- */
  {
    const pkg = lib.readJson(path.join(ROOT, 'package.json'));
    for (const name of ['questions:schedule', 'questions:schedule:check', 'questions:schedule:validate', 'questions:queue', 'questions:sources']) {
      assert.ok(pkg.scripts[name], 'package script present: ' + name);
    }
    assert.ok(pkg.scripts.test.includes('tests/schedule.test.js'), 'npm test includes schedule tests');
    const policyDoc = path.join(ROOT, 'docs', 'QUESTION_SOURCE_POLICY.md');
    assert.ok(fs.existsSync(policyDoc) && fs.readFileSync(policyDoc, 'utf8').length > 1500, 'source policy doc exists');
    const rotationDoc = fs.readFileSync(path.join(ROOT, 'docs', 'DAILY_ROTATION.md'), 'utf8');
    assert.ok(/frozen|schedule/i.test(rotationDoc) && /cooldown/i.test(rotationDoc) && /release calendar/i.test(rotationDoc));
  }
  console.log('ok package scripts + docs present');

  console.log('SCHEDULE-TESTS-OK');
} finally {
  cleanup();
}
