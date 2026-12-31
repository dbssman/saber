/* Node tests for the feature-expansion pure logic: categories, presets, new
   question-type scoring, custom preset/tournament validation and game engines.
   Uses synthetic fixtures so it runs independently of the content bank.
   Run: node tests/features.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, '..', 'public', 'logic.js'));

function item(id, category, extra) {
  return Object.assign({ id: id, category: category, question: { en: id, es: id } }, extra || {});
}

function makeData() {
  const data = { mc: [], multi: [], numeric: [], magnitude: [], sizing: [], rarity: [] };
  const cats = ['geography', 'science', 'history'];
  cats.forEach((c) => {
    for (let i = 1; i <= 5; i++) data.mc.push(item('mc-' + c + '-' + i, c));
    for (let i = 1; i <= 4; i++) data.multi.push(item('multi-' + c + '-' + i, c, { options: [], correct: [0, 1] }));
    for (let i = 1; i <= 3; i++) data.numeric.push(item('num-' + c + '-' + i, c, { answer: 100 }));
    for (let i = 1; i <= 3; i++) data.magnitude.push(item('mag-' + c + '-' + i, c, { answer: 100 }));
    for (let i = 1; i <= 2; i++) data.sizing.push(item('siz-' + c + '-' + i, c, { answer: 10 }));
  });
  for (let i = 1; i <= 6; i++) {
    data.rarity.push(item('rar-' + i, 'geography', {
      prompt: { en: 'Name one ' + i, es: 'Di uno ' + i },
      answers: [
        { en: 'Alpha' + i, es: 'Alfa' + i, tier: 2 },
        { en: 'Beta' + i, es: 'Beta' + i, tier: 3 },
        { en: 'Gamma' + i, es: 'Gama' + i, tier: 4 },
        { en: 'Delta' + i, es: 'Delta' + i, tier: 5 },
        { en: 'Epsilon' + i, es: 'Épsilon' + i, tier: 5 }
      ]
    }));
  }
  return data;
}

/* ---------- registry + presets ---------- */
assert.deepStrictEqual(L.CATEGORY_IDS, ['geography', 'science', 'history', 'spain', 'world', 'space', 'biology', 'film', 'music', 'sport', 'landmark', 'time', 'everyday']);
assert.strictEqual(L.CATEGORY_IDS.length, 13);
for (const id of L.PRESET_IDS) {
  assert.ok(L.PRESETS[id], 'built-in preset exists: ' + id);
  assert.ok(L.PRESETS[id].name.en && L.PRESETS[id].name.es, id + ' bilingual name');
  assert.ok(Array.isArray(L.PRESETS[id].pattern) && L.PRESETS[id].pattern.length === 8, id + ' 8-prompt pattern');
  assert.deepStrictEqual(L.countPattern(L.PRESETS[id].pattern), Object.assign({ mc: 0, multi: 0, numeric: 0, mag: 0, sizing: 0, rarity: 0 }, L.PRESETS[id].counts), id + ' counts match pattern');
}
assert.strictEqual(L.presetOf('geo-classic'), 'geo-classic');
assert.strictEqual(L.presetOf('nope'), 'classic');
assert.strictEqual(L.presetOf({ id: 'general' }), 'general');
assert.strictEqual(L.resolvePreset('geo-trivia'), L.PRESETS['geo-trivia']);
assert.strictEqual(L.resolvePreset('missing'), L.PRESETS.classic);
assert.deepStrictEqual(L.presetCategories('geo-trivia'), ['geography']);
assert.deepStrictEqual(L.presetCategories('classic'), ['*']);
assert.deepStrictEqual(L.presetCategories('classic', 'history'), ['history']);
assert.deepStrictEqual(L.presetCategories('geo-trivia', 'science'), ['science']);
/* Clean separation: the UI catalog is category-agnostic; category is separate. */
assert.deepStrictEqual(L.PRESET_CATALOG_IDS, ['classic', 'full', 'general', 'naming']);
assert.deepStrictEqual(L.FEATURED_PRESET_IDS, ['classic', 'full']);
assert.deepStrictEqual(L.LEGACY_PRESET_IDS, ['geo-trivia', 'geo-classic']);
for (const id of L.PRESET_CATALOG_IDS) {
  assert.deepStrictEqual(L.PRESETS[id].categories, ['*'], id + ' catalog preset is not category-baked');
  assert.ok(!L.PRESETS[id].legacy, id + ' is current (not legacy)');
}
assert.strictEqual(L.migratePresetSelection('geo-classic', 'all').preset, 'classic');
assert.strictEqual(L.migratePresetSelection('geo-classic', 'all').category, 'geography');
assert.strictEqual(L.migratePresetSelection('geo-trivia', 'all').preset, 'general');
assert.strictEqual(L.migratePresetSelection('geo-trivia', 'all').category, 'geography');
assert.deepStrictEqual(L.migratePresetSelection('geo-classic', 'science'), { preset: 'classic', category: 'science' });
assert.deepStrictEqual(L.migratePresetSelection('classic', 'all'), { preset: 'classic', category: 'all' });
assert.deepStrictEqual(L.migratePresetSelection('custom-x', 'history'), { preset: 'custom-x', category: 'history' });
console.log('ok categories + preset registry/patterns + catalog separation/migration');

const D = makeData();
/* legacy classic/naming exact shape */
assert.deepStrictEqual(L.dailyMix(D, '2026-12-31', 'classic').map((x) => x.kind), ['mc', 'mag', 'rarity', 'mc', 'mc', 'mag', 'rarity', 'mc']);
assert.deepStrictEqual(L.dailyMix(D, '2026-12-31', 'naming').map((x) => x.kind), ['rarity', 'mc', 'rarity', 'mag', 'rarity', 'mc', 'rarity', 'mag']);
assert.strictEqual(L.dailyMix(D, '2026-12-31', 'classic').every((x) => L.bankItems(D, x.kind).indexOf(x.item) !== -1), true);

/* every built-in preset resolves 8 unique prompts from synthetic data */
for (const id of L.PRESET_IDS) {
  const m1 = L.dailyMix(D, '2026-12-31', id);
  const m2 = L.dailyMix(D, '2026-12-31', id);
  assert.deepStrictEqual(m1.map((x) => x.item.id), m2.map((x) => x.item.id), id + ' deterministic');
  assert.strictEqual(m1.length, 8, id + ' length 8 on full synthetic bank');
  assert.strictEqual(new Set(m1.map((x) => x.item.id)).size, 8, id + ' unique ids');
  const pv = L.presetPreview(D, id);
  assert.strictEqual(pv.length, 8);
  assert.strictEqual(Object.values(pv.counts).reduce((a, b) => a + b, 0), 8);
}
/* geo-classic stays within geography and includes Fermi + rarity + numeric */
const geoClassic = L.dailyMix(D, '2026-12-31', 'geo-classic');
assert.ok(geoClassic.every((x) => x.item.category === 'geography'), 'geo-classic scoped to geography');
assert.deepStrictEqual(L.countPattern(geoClassic.map((x) => x.kind)), { mc: 3, multi: 0, numeric: 1, mag: 2, sizing: 0, rarity: 2 });
const geoTrivia = L.dailyMix(D, '2026-12-31', 'geo-trivia');
assert.ok(geoTrivia.every((x) => x.item.category === 'geography'));
assert.deepStrictEqual(L.countPattern(geoTrivia.map((x) => x.kind)), { mc: 4, multi: 4, numeric: 0, mag: 0, sizing: 0, rarity: 0 });
/* category override applies to any preset */
const historyClassic = L.dailyMix(D, '2026-12-31', 'classic', 'history');
assert.ok(historyClassic.every((x) => x.item.category === 'history'), 'classic + history stays in history');
assert.notDeepStrictEqual(historyClassic.map((x) => x.item.id), L.dailyMix(D, '2026-12-31', 'classic').map((x) => x.item.id));
/* adaptive fallback: classic needs 2 rarity in history (none there), fills from history items */
assert.strictEqual(historyClassic.length, 8, 'fills shortfall from same category');
assert.strictEqual(new Set(historyClassic.map((x) => x.item.id)).size, 8);
/* sparse category returns a shorter mix rather than leaking other categories */
const sparse = makeData();
sparse.mc = sparse.mc.filter((x) => x.category === 'science').slice(0, 2);
sparse.multi = []; sparse.numeric = []; sparse.magnitude = []; sparse.sizing = []; sparse.rarity = [];
const shortMix = L.dailyMix(sparse, '2026-12-31', 'classic', 'science');
assert.strictEqual(shortMix.length, 2, 'sparse category degrades to available prompts');
assert.ok(shortMix.every((x) => x.item.category === 'science'));

/* modes appear only when relevant */
assert.deepStrictEqual(L.modesForMix(L.dailyMix(D, '2026-12-31', 'general')), ['blitz', 'turn', 'golden']);
assert.deepStrictEqual(L.modesForMix(L.dailyMix(D, '2026-12-31', 'geo-classic')), ['blitz', 'turn', 'golden', 'grid']);
assert.deepStrictEqual(L.modesForMix([]), []);
console.log('ok preset mixing: legacy compat, scoped categories, overrides, adaptive fallback, modes');

/* ---------- new scoring ---------- */
assert.strictEqual(L.isMultiCorrect([2, 0], [0, 2]), true);
assert.strictEqual(L.isMultiCorrect([0, 2, 2], [0, 2]), true, 'duplicates ignored');
assert.strictEqual(L.isMultiCorrect([0], [0, 2]), false);
assert.strictEqual(L.isMultiCorrect([0, 1], [0, 2]), false);
assert.strictEqual(L.isMultiCorrect([], []), false);
assert.strictEqual(L.multiPoints([1, 0], [0, 1]), 5);
assert.strictEqual(L.multiPoints([0], [0, 1]), 0);
assert.strictEqual(L.multiPoints([0, 1, 2], [0, 1]), 0);

assert.strictEqual(L.numericError(97, 100), 0.03);
assert.ok(Math.abs(L.numericError(120, 100) - 0.2) < 1e-12);
assert.strictEqual(L.numericError(-1, 100), Infinity);
assert.strictEqual(L.numericPoints(100, 100), 5);
assert.strictEqual(L.numericPoints(102, 100), 5);
assert.strictEqual(L.numericPoints(90, 100), 4);
assert.strictEqual(L.numericPoints(75, 100), 3);
assert.strictEqual(L.numericPoints(50, 100), 2);
assert.strictEqual(L.numericPoints(1, 100), 1);
assert.strictEqual(L.numericPoints(201, 100), 0);
assert.strictEqual(L.numericPoints(0, 100), 0);
assert.strictEqual(L.numericPoints(NaN, 100), 0);

const bounds = L.sizingBounds({ answer: 4.4, min: 1, max: 30 });
assert.deepStrictEqual(bounds, { min: 1, max: 30 });
assert.deepStrictEqual(L.sizingBounds({ answer: 5 }), { min: 0.1, max: 100 });
assert.strictEqual(L.sizingValueAt(0, 1, 100), 1);
assert.strictEqual(L.sizingValueAt(1, 1, 100), 100);
assert.ok(Math.abs(L.sizingValueAt(0.5, 1, 100) - 10) < 1e-9, 'log midpoint');
assert.ok(Math.abs(L.sizingTFor(10, 1, 100) - 0.5) < 1e-12);
assert.ok(Math.abs(L.sizingValueAt(L.sizingTFor(4.4, 1, 30), 1, 30) - 4.4) < 1e-9);
assert.strictEqual(L.sizingPoints(4.4, 4.4), 5);
assert.strictEqual(L.sizingPoints(6.6, 4.4), 4);
assert.strictEqual(L.sizingPoints(44, 4.4), 1);
console.log('ok new question-type scoring: multi, numeric, sizing');

/* ---------- custom presets + tournaments ---------- */
const cp = L.validateCustomPreset({
  name: { en: 'My History Night', es: 'Mi noche de historia' },
  categories: ['history', 'spain'],
  counts: { mc: 4, multi: 2, rarity: 2 }
});
assert.strictEqual(cp.ok, true, cp.errors.join('; '));
assert.strictEqual(cp.preset.id, 'custom-my-history-night');
assert.strictEqual(cp.preset.custom, true);
assert.strictEqual(cp.preset.pattern.length, 8);
assert.deepStrictEqual(cp.preset.categories, ['history', 'spain']);
assert.deepStrictEqual(cp.preset.counts, { mc: 4, multi: 2, numeric: 0, mag: 0, sizing: 0, rarity: 2 });
// round-robin pattern spreads kinds
assert.deepStrictEqual(cp.preset.pattern.slice(0, 4), ['mc', 'multi', 'rarity', 'mc']);
const autoId = L.validateCustomPreset({ name: 'Science quick', categories: ['science'], counts: { mc: 8 } });
assert.strictEqual(autoId.ok, true);
assert.strictEqual(autoId.preset.id, 'custom-science-quick');
assert.strictEqual(L.validateCustomPreset({ name: 'X', categories: ['science'], counts: { mc: 4 } }).ok, false, 'sum must be 8');
assert.ok(L.validateCustomPreset({ name: 'X', categories: ['nope'], counts: { mc: 8 } }).errors.some((e) => /unknown category/.test(e)));
assert.ok(L.validateCustomPreset({ name: '', categories: ['*'], counts: { mc: 8 } }).errors.some((e) => /name/.test(e)));
assert.ok(L.validateCustomPreset({ name: 'X', categories: ['*'], pattern: ['mc', 'nope', 'mc'] }).errors.length >= 2);
assert.ok(L.validateCustomPreset({ name: 'X', categories: ['*'], counts: { mc: 4.5, magnitude: 3.5 } }).errors.length >= 1);
const customMix = L.dailyMix(D, '2026-12-31', cp.preset);
assert.strictEqual(customMix.length, 8);
assert.ok(customMix.every((x) => cp.preset.categories.indexOf(x.item.category) !== -1));
assert.strictEqual(new Set(customMix.map((x) => x.item.id)).size, 8);
const exactCustom = L.validateCustomPreset({ name: 'Exact general', categories: ['*'], counts: { mc: 4, multi: 2, rarity: 2 } });
const exactMix = L.dailyMix(D, '2026-12-31', exactCustom.preset);
assert.deepStrictEqual(L.countPattern(exactMix.map((x) => x.kind)), exactCustom.preset.counts);

const rawTour = { name: 'Week of Geography', presetId: 'geo-classic', category: 'geography', days: 7, startDate: '2026-12-31' };
const vt = L.validateTournament(rawTour, [cp.preset]);
assert.strictEqual(vt.ok, true, vt.errors.join('; '));
assert.strictEqual(vt.tournament.days, 7);
assert.strictEqual(vt.tournament.name.es, 'Week of Geography', 'string name fills both languages');
assert.ok(/^tour-/.test(vt.tournament.id));
assert.strictEqual(L.tournamentDayDate('2026-12-31', 0), '2026-12-31');
assert.strictEqual(L.tournamentDayDate('2026-12-31', 1), '2027-01-01');
assert.strictEqual(L.tournamentDayDate('2026-12-31', 6), '2027-01-06');
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { presetId: cp.preset.id }), [cp.preset]).ok, true, 'custom preset tournament');
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { presetId: 'unknown' }), [cp.preset]).ok, false);
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { days: 0 }), []).ok, false);
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { days: 15 }), []).ok, false);
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { days: 1 }), []).ok, true, '1 day = quick run');
assert.strictEqual(L.validateTournament(Object.assign({}, rawTour, { startDate: '2026-13-40' }), []).ok, false);
console.log('ok custom preset + tournament validation');

/* ---------- turn-based engine ---------- */
function ans(pts) { return { pts: pts, max: 5 }; }
const turnMix = [
  { kind: 'mc', item: { id: 'a', category: 'geography' } },
  { kind: 'mc', item: { id: 'b', category: 'geography' } },
  { kind: 'mc', item: { id: 'c', category: 'science' } },
  { kind: 'mc', item: { id: 'd', category: 'history' } }
];
let tg = L.createTurnGame(turnMix, ['Ana', 'Luis']);
assert.strictEqual(tg.players.length, 2);
assert.deepStrictEqual(tg.players.map((p) => p.name), ['Ana', 'Luis']);
assert.strictEqual(tg.phase, 'pick');
assert.strictEqual(tg.active, 0);
assert.deepStrictEqual(L.turnAvailableCategories(tg, turnMix), ['geography', 'science', 'history']);
assert.strictEqual(L.turnAutoPick(tg, turnMix), false, 'multiple categories need a pick');
assert.strictEqual(L.turnPickCategory(tg, turnMix, 'nope'), false);
assert.strictEqual(L.turnPickCategory(tg, turnMix, 'geography'), true);
assert.strictEqual(tg.phase, 'question');
assert.strictEqual(tg.currentIdx, 0);
L.turnAnswer(tg, turnMix, ans(5));
assert.strictEqual(tg.phase, 'feedback');
assert.strictEqual(tg.players[0].score, 5);
assert.deepStrictEqual(tg.players[0].wedges, ['geography']);
assert.strictEqual(tg.last.wedge, true);
L.turnContinue(tg, turnMix);
assert.strictEqual(tg.active, 1, 'turn passes');
assert.strictEqual(tg.phase, 'pick');
assert.strictEqual(L.turnPickCategory(tg, turnMix, 'science'), true);
L.turnAnswer(tg, turnMix, ans(3)); // partial credit -> no wedge
assert.strictEqual(tg.players[1].score, 3);
assert.deepStrictEqual(tg.players[1].wedges, []);
L.turnContinue(tg, turnMix);
assert.strictEqual(tg.active, 0);
L.turnPickCategory(tg, turnMix, 'history');
L.turnAnswer(tg, turnMix, ans(5));
L.turnContinue(tg, turnMix);
assert.strictEqual(tg.active, 1);
assert.deepStrictEqual(L.turnAvailableCategories(tg, turnMix), ['geography'], 'one category left');
assert.strictEqual(L.turnAutoPick(tg, turnMix), true, 'single category auto-picked');
assert.strictEqual(tg.phase, 'question');
assert.strictEqual(tg.currentIdx, 1);
L.turnAnswer(tg, turnMix, ans(0));
L.turnContinue(tg, turnMix);
assert.strictEqual(tg.done, true);
assert.strictEqual(tg.phase, 'done');
assert.deepStrictEqual(L.gameWinners(tg), [0]);
// single-category mix auto picks immediately; tie gives both winners
const singleMix = [{ kind: 'mc', item: { id: 'x', category: 'geography' } }, { kind: 'mc', item: { id: 'y', category: 'geography' } }];
const tg2 = L.createTurnGame(singleMix, ['A', 'B']);
assert.strictEqual(L.turnAutoPick(tg2, singleMix), true);
L.turnAnswer(tg2, singleMix, ans(5)); L.turnContinue(tg2, singleMix);
assert.strictEqual(L.turnAutoPick(tg2, singleMix), true);
L.turnAnswer(tg2, singleMix, ans(5)); L.turnContinue(tg2, singleMix);
assert.strictEqual(tg2.done, true);
assert.deepStrictEqual(L.gameWinners(tg2), [0, 1], 'tie returns both');
console.log('ok turn-based engine: category picks, wedges, alternation, winner/tie');

/* ---------- Golden Bullet engine ---------- */
const gMix = [
  { kind: 'mc', item: { id: 'q0' } }, { kind: 'mc', item: { id: 'q1' } },
  { kind: 'mc', item: { id: 'q2' } }, { kind: 'mc', item: { id: 'q3' } }
];
let gg = L.createGoldenGame(gMix, ['Ana', 'Luis'], 2);
assert.strictEqual(gg.sectionsTotal, 2);
assert.deepStrictEqual(gg.queues, [[0, 1], [2, 3]]);
assert.strictEqual(gg.active, 0);
assert.strictEqual(gg.currentIdx, 0);
// section 1: Ana answers one right (+5 pot), then misses -> Luis wins 5
L.goldenAnswer(gg, gMix, ans(5));
assert.strictEqual(gg.pot, 5);
assert.strictEqual(gg.phase, 'feedback');
assert.strictEqual(gg.lastAward, null);
assert.strictEqual(gg.last.good, true);
L.goldenContinue(gg, gMix);
assert.strictEqual(gg.phase, 'question');
assert.strictEqual(gg.currentIdx, 1, 'shooter keeps answering');
L.goldenAnswer(gg, gMix, ans(0));
assert.strictEqual(gg.phase, 'feedback');
assert.deepStrictEqual(gg.lastAward, { winner: 1, amount: 5, reason: 'missed', section: 0 });
assert.strictEqual(gg.players[0].score, 0);
assert.strictEqual(gg.players[1].score, 5);
assert.strictEqual(gg.pot, 0);
L.goldenContinue(gg, gMix);
assert.strictEqual(gg.done, false);
assert.strictEqual(gg.section, 1);
assert.strictEqual(gg.active, 1, 'roles swap for the next section');
assert.strictEqual(gg.currentIdx, 2);
// section 2: Luis clears both -> keeps pot
L.goldenAnswer(gg, gMix, ans(5));
L.goldenContinue(gg, gMix);
assert.strictEqual(gg.currentIdx, 3);
L.goldenAnswer(gg, gMix, ans(4));
assert.deepStrictEqual(gg.lastAward, { winner: 1, amount: 9, reason: 'cleared', section: 1 });
assert.strictEqual(gg.players[1].score, 14);
L.goldenContinue(gg, gMix);
assert.strictEqual(gg.done, true);
assert.strictEqual(gg.phase, 'done');
assert.deepStrictEqual(L.gameWinners(gg), [1]);
// miss on an empty pot still ends the section and swaps shooter
const gg2 = L.createGoldenGame(gMix, ['A', 'B'], 1);
L.goldenAnswer(gg2, gMix, ans(0));
assert.deepStrictEqual(gg2.lastAward, { winner: 1, amount: 0, reason: 'missed', section: 0 });
L.goldenContinue(gg2, gMix);
assert.strictEqual(gg2.done, true);
assert.deepStrictEqual(L.gameWinners(gg2), [0, 1], '0-0 tie');
// uneven sections split 7 prompts into 4 + 3
assert.deepStrictEqual(L.createGoldenGame(gMix.concat([{ kind: 'mc', item: { id: 'q4' } }, { kind: 'mc', item: { id: 'q5' } }, { kind: 'mc', item: { id: 'q6' } }]), ['A', 'B'], 2).queues, [[0, 1, 2, 3], [4, 5, 6]]);
console.log('ok Golden Bullet engine: pot, miss award, cleared section, swap, tie');

/* ---------- answer grid engine ---------- */
const gridPrompt = {
  id: 'rar-test', category: 'geography',
  answers: [
    { en: 'Brazil', es: 'Brasil', tier: 2 },
    { en: 'Peru', es: 'Perú', tier: 3 },
    { en: 'Ecuador', es: 'Ecuador', tier: 4 },
    { en: 'Guyana', es: 'Guyana', tier: 5 },
    { en: 'Suriname', es: 'Surinam', tier: 5 }
  ]
};
let gr = L.createGridGame(gridPrompt, ['Ana', 'Luis']);
assert.strictEqual(gr.total, 5);
assert.strictEqual(gr.answers.length, 5);
assert.strictEqual(gr.answers[0].found, false);
assert.strictEqual(gr.active, 0);
let res = L.gridGuess(gr, gridPrompt, 'brazil');
assert.strictEqual(res.ok, true);
assert.strictEqual(res.reason, 'found');
assert.strictEqual(res.passes, false, 'valid answer keeps the turn');
assert.strictEqual(gr.active, 0);
assert.strictEqual(gr.foundCount, 1);
assert.strictEqual(gr.answers[0].owner, 0);
assert.strictEqual(gr.players[0].score, 2, 'tier points');
// duplicate loses the turn
res = L.gridGuess(gr, gridPrompt, 'Brasil');
assert.strictEqual(res.ok, false);
assert.strictEqual(res.reason, 'duplicate');
assert.strictEqual(res.passes, true);
assert.strictEqual(gr.active, 1);
assert.strictEqual(gr.consecutiveMisses, 1);
// Luis finds Peru (accent-tolerant matcher) and keeps turn
res = L.gridGuess(gr, gridPrompt, 'peru');
assert.strictEqual(res.ok, true);
assert.strictEqual(gr.answers[1].owner, 1);
assert.strictEqual(gr.consecutiveMisses, 0);
assert.strictEqual(gr.active, 1);
// Luis fails once -> passes to Ana; Ana fails -> both failed, board ends
res = L.gridGuess(gr, gridPrompt, 'Narnia');
assert.strictEqual(res.passes, true);
assert.strictEqual(gr.active, 0);
assert.strictEqual(gr.done, false);
res = L.gridGuess(gr, gridPrompt, '');
assert.strictEqual(res.reason, 'empty');
assert.strictEqual(gr.done, true, 'two consecutive misses end the board');
assert.strictEqual(gr.active, 1);
assert.strictEqual(gr.foundCount, 2);
assert.deepStrictEqual(L.gameWinners(gr), [1], 'Luis tier 3 > Ana tier 2');
// filling every answer ends the board immediately
const smallPrompt = { id: 'rar-small', answers: gridPrompt.answers.slice(0, 2) };
const gr2 = L.createGridGame(smallPrompt, ['A', 'B']);
assert.strictEqual(L.gridGuess(gr2, smallPrompt, 'Brazil').done, false);
res = L.gridGuess(gr2, smallPrompt, 'Peru');
assert.strictEqual(res.done, true);
assert.strictEqual(gr2.done, true);
assert.strictEqual(gr2.foundCount, 2);
assert.deepStrictEqual(L.gridGuess(gr2, smallPrompt, 'Brazil'), { ok: false, reason: 'done', passes: false, done: true, passTo: 0 });
console.log('ok answer-grid engine: claim tiles, duplicates/invalid pass turn, consecutive-miss end, winners');

/* ---------- Dive Log simulation handles new kinds ---------- */
const simMix = [
  { kind: 'multi', item: { id: 'm1' } },
  { kind: 'numeric', item: { id: 'n1', answer: 1000 } },
  { kind: 'sizing', item: { id: 's1', answer: 10 } }
];
const sim = L.simulateDive(simMix, 'feature-test', 400);
assert.strictEqual(sim.scores.length, 400);
assert.strictEqual(sim.perIndex.length, 3);
assert.ok(sim.scores.every((s) => s >= 0 && s <= 15));
assert.ok(sim.perIndex[0].correctPct >= 0 && sim.perIndex[0].correctPct <= 100);
assert.ok(sim.perIndex[1].within2xPct >= 0 && sim.perIndex[1].within2xPct <= 100);
assert.ok(sim.perIndex[2].within2xPct >= 0 && sim.perIndex[2].within2xPct <= 100);
const simA = L.simulateDive([{ kind: 'mc', item: { id: 'a' } }, { kind: 'mag', item: { id: 'b', answer: 100 } }, { kind: 'rarity', item: gridPrompt }], 'seed', 300);
const simB = L.simulateDive([{ kind: 'mc', item: { id: 'a' } }, { kind: 'mag', item: { id: 'b', answer: 100 } }, { kind: 'rarity', item: gridPrompt }], 'seed', 300);
assert.deepStrictEqual(simA.scores, simB.scores, 'legacy simulation still deterministic');
console.log('ok Dive Log simulation supports multi/numeric/sizing');

/* ---------- UI wiring + bilingual copy for the expansion ---------- */
const fs = require('fs');
const I18N = require(path.join(__dirname, '..', 'public', 'i18n.js'));
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'styles.css'), 'utf8');
const requiredUiKeys = [
  'kind_multi', 'kind_numeric', 'kind_sizing',
  'mixName_general', 'mixName_full', 'mixName_geo-trivia', 'mixName_geo-classic',
  'presetDesc_general', 'presetDesc_full', 'presetDesc_geo-trivia', 'presetDesc_geo-classic',
  'presetsTitle', 'categoryTitle', 'categoryAll', 'modesTitle',
  'setupTitle', 'typesTitle', 'presetsMore', 'presetsModalTitle', 'presetsModalSub',
  'roundSummary', 'roundShortNote', 'customPresetDesc', 'customTypesNote',
  'mode_turn_name', 'mode_turn_desc', 'mode_golden_name', 'mode_golden_desc', 'mode_grid_name', 'mode_grid_desc',
  'modeSetupTitle', 'modeP1', 'modeP2', 'modeStart', 'modeGridUses',
  'gameTurnOf', 'gamePickCategory', 'gameTurnRule', 'gameWedge', 'gameNoWedges', 'gamePot', 'gameShooter', 'gameGoldenRule',
  'gameAwardedMiss', 'gameAwardedClear', 'gameContinue', 'gameSeeResult', 'gameRematch',
  'gridLabel', 'gridTurn', 'gridFound', 'gridDuplicate', 'gridInvalid', 'gridEmpty', 'gridInputPh', 'gridSubmit', 'gridPass',
  'gridFindAll', 'gridTileHidden', 'gridSummary', 'resTurn', 'resGolden', 'resGrid', 'resGameSub',
  'gameWinner', 'gameTie', 'gameSectionLog', 'gameSection', 'gameSectionMissed', 'gameSectionCleared', 'gameAllAnswers',
  'mode_turn', 'mode_golden', 'mode_grid', 'mode_tournament',
  'qSubMulti', 'qSubNumeric', 'qSubSizing', 'formErrMulti', 'formErrSelect', 'fbCorrectSet',
  'fbNumOff', 'fbSizingValue', 'fbSizingActual', 'hintMulti',
  'how4t', 'how4d', 'how5t', 'how5d', 'how6t', 'how6d',
  'customTitle', 'customCreate', 'customModalTitle', 'customName', 'customCats', 'customCatAll', 'customTypes',
  'customTotal', 'customSave', 'customDelete', 'customErr',
  'tournamentCreate', 'tournamentModalTitle', 'tournamentEmpty', 'tournamentName', 'tournamentDays',
  'tournamentPresetNote', 'tournamentSave', 'tournamentProgress', 'tournamentPlay', 'tournamentDone',
  'tournamentRoundNote', 'tournamentResTitle', 'tournamentResSub', 'dateLabelTournament',
  'rewardStreak', 'rewardRare5', 'rewardRare4', 'rewardNewBest'
];
for (const key of requiredUiKeys) {
  assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim(), 'EN key present: ' + key);
  assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim(), 'ES key present: ' + key);
}
const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(',');
for (const key of Object.keys(I18N.en)) {
  assert.strictEqual(ph(I18N.es[key]), ph(I18N.en[key]), 'placeholder parity: ' + key);
}
// Natural Spain Spanish: new ES copy avoids literal/English leftovers.
const esCopy = Object.keys(I18N.es).map((k) => I18N.es[k]).join('\n');
for (const banned of ['Mezcla', 'mezcla', 'Mix Lab', 'Dive Log', 'experimento', 'experimentos', 'Jugador 1, elige una categoría']) {
  assert.ok(!esCopy.includes(banned), 'ES copy should not contain "' + banned + '"');
}
assert.ok(I18N.es.mode_golden_name === 'Bala de oro' && I18N.es.mode_turn_name === 'Duelo por turnos' && I18N.es.mode_grid_name === 'Tablero de respuestas', 'ES game-mode names are natural Spain Spanish');
assert.ok(I18N.es.kind_multi === 'Varias correctas' && I18N.es.kind_numeric === 'Número' && I18N.es.kind_sizing === 'Tamaño', 'ES question-type labels');

for (const token of [
  "a === 'start-mode'", "a === 'game-start'", 'function openModeSetup', 'function renderGamePlay', 'function renderGameResult',
  "a === 'game-next'", "a === 'turn-pick'", "a === 'grid-pass'", 'function submitGrid', 'function finishGame',
  'function evaluateAnswer', 'function multiInputHtml', 'function sizingInputHtml', 'function numericInputHtml',
  "a === 'custom-new'", "a === 'tournament-new'", 'function submitCustomPresetForm', 'function submitTournamentForm',
  "a === 'play-tournament'", 'function onPlayTournament', "a === 'custom-delete'", "a === 'tournament-delete'",
  "a === 'game-rematch'", "a === 'category'", "a === 'more-presets'", 'presetObjFor', 'L.validateCustomPreset', 'L.validateTournament',
  'L.turnAutoPick', 'L.goldenAnswer', 'L.gridGuess', 'L.numericPoints', 'L.multiPoints', 'L.sizingValueAt',
  'function renderSetupSection', 'function renderTypesBlock', 'function renderCategoryBlock', 'function openPresetsModal',
  'function homePresetIds', 'L.PRESET_CATALOG_IDS', 'L.FEATURED_PRESET_IDS', 'L.migratePresetSelection',
  'function openCustomPresetModal', 'data-action="more-presets"', 'preset-row'
]) {
  assert.ok(appSrc.includes(token), 'app.js wires ' + token);
}
// Home renders only the featured/active preset cards; the rest live behind More presets.
assert.ok(!/L\.PRESET_IDS\.forEach/.test(appSrc), 'home no longer iterates every built-in preset');
assert.ok(appSrc.includes("categories: ['*'], counts: counts"), 'custom presets are category-agnostic recipes');
assert.ok(!appSrc.includes('name="cp-cat"'), 'custom preset builder does not bake categories into presets');
for (const cls of ['.preset-grid', '.preset-btn', '.cat-chip', '.mode-btn', '.multi-opt', '.sizing-box', '.duel-board', '.grid-board', '.grid-tile', '.duel-final', '.cp-cats', '.tour-row', '.type-chip', '.more-presets', '.preset-row', '.setup-card', '.reward-pill', '.reward-ribbon', '.rare-pulse']) {
  assert.ok(cssSrc.includes(cls), 'styles.css styles ' + cls);
}
assert.ok(cssSrc.includes('prefers-reduced-motion: reduce') && cssSrc.includes('.ans-chip.you.rare-pulse::after'), 'reward micro-animations respect prefers-reduced-motion');
const swSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
assert.ok(/const SW_VERSION = 'v[7-9]'/.test(swSrc) || /const SW_VERSION = 'v\d{2,}'/.test(swSrc), 'service worker cache version bumped for the expansion');
console.log('ok UI wiring + bilingual copy for presets, categories, new question types, game modes, custom presets/tournaments');

/* ---------- custom backend schema for synced presets & tournaments ---------- */
const migrationPath = path.join(__dirname, '..', 'src', 'migrations', '001_init.sql');
assert.ok(fs.existsSync(migrationPath), 'custom backend migration exists');
const sql = fs.readFileSync(migrationPath, 'utf8');
const compactSql = sql.replace(/\s+/g, ' ').toLowerCase();
for (const needle of [
  'create table if not exists users',
  'create table if not exists sessions',
  'create table if not exists oauth_transactions',
  'create table if not exists daily_results',
  'create table if not exists runs',
  'create table if not exists user_settings',
  'create table if not exists question_suggestions',
  'create table if not exists user_presets',
  'create table if not exists tournaments',
  'create table if not exists groups',
  'create table if not exists group_matches',
  'create table if not exists user_presets',
  'categories_json text not null',
  'config_json text not null',
  'days integer not null check (days between 1 and 14)',
  'preset_id text not null',
  'unique (user_id, slug)',
  'primary key (user_id, id)'
]) {
  assert.ok(compactSql.includes(needle), 'migration contains: ' + needle);
}
const legacyProviderName = ['super', 'base'].join('');
assert.ok(!new RegExp('auth\\.users|row level security|' + legacyProviderName, 'i').test(sql), 'custom backend schema has no legacy provider dependencies');
console.log('ok custom backend migration: users/sessions/progress/groups/presets/tournaments schema');

console.log('FEATURES-TESTS-OK');
