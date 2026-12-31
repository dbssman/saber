/* Node test for Saber PoC pure logic + content integrity.  Run: node tests/logic.test.js */
const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, '..', 'public', 'logic.js'));
const D = require(path.join(__dirname, '..', 'public', 'questions.js'));

/* ---------- content integrity ---------- */
assert.ok(D.mc.length >= 10, 'need >= 10 trivia questions');
assert.ok(D.magnitude.length >= 8, 'need >= 8 estimate questions');
assert.ok(D.rarity.length >= 6, 'need >= 6 name-one prompts');

const ids = new Set();
function checkBilingual(obj, what) {
  assert.ok(obj && typeof obj.en === 'string' && obj.en.length > 0, what + ': missing en');
  assert.ok(obj && typeof obj.es === 'string' && obj.es.length > 0, what + ': missing es');
}
D.mc.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.question, q.id + ' question');
  checkBilingual(q.explain, q.id + ' explain');
  assert.strictEqual(q.options.length, 4, q.id + ' options');
  q.options.forEach((o, i) => checkBilingual(o, q.id + ' option ' + i));
  assert.ok(q.correct >= 0 && q.correct < 4, q.id + ' correct index');
  assert.ok(q.category, q.id + ' category');
});
D.magnitude.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.question, q.id + ' question');
  checkBilingual(q.hint, q.id + ' hint');
  checkBilingual(q.explain, q.id + ' explain');
  checkBilingual(q.unit, q.id + ' unit');
  assert.ok(typeof q.answer === 'number' && q.answer > 0, q.id + ' answer');
});
D.rarity.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.prompt, q.id + ' prompt');
  checkBilingual(q.hint, q.id + ' hint');
  assert.ok(q.answers.length >= 5, q.id + ' answers');
  const seen = new Set();
  q.answers.forEach((a) => {
    checkBilingual(a, q.id + ' answer');
    assert.ok(a.tier >= 2 && a.tier <= 5, q.id + ' tier ' + a.tier);
    const own = new Set();
    [a.en, a.es].concat(a.aliases || []).concat(a.synonyms || []).forEach((nm) => { own.add(L.normalizeText(nm)); });
    own.forEach((n) => {
      assert.ok(!seen.has(n), q.id + ' duplicate answer "' + n + '"');
      seen.add(n);
    });
  });
});
console.log('ok content integrity:', D.mc.length, 'trivia,', D.magnitude.length, 'estimates,', D.rarity.length, 'name-one');

/* ---------- expanded question types (multi, numeric, sizing) ---------- */
assert.ok(Array.isArray(D.multi) && D.multi.length >= 8, 'need >= 8 multiple-correct questions');
assert.ok(Array.isArray(D.numeric) && D.numeric.length >= 6, 'need >= 6 numeric questions');
assert.ok(Array.isArray(D.sizing) && D.sizing.length >= 6, 'need >= 6 sizing questions');
D.multi.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.question, q.id + ' question');
  checkBilingual(q.explain, q.id + ' explain');
  assert.strictEqual(q.options.length, 4, q.id + ' options');
  q.options.forEach((o, i) => checkBilingual(o, q.id + ' option ' + i));
  assert.ok(Array.isArray(q.correct) && q.correct.length >= 2 && q.correct.length < 4, q.id + ' multiple correct');
  assert.strictEqual(new Set(q.correct).size, q.correct.length, q.id + ' unique correct indices');
  q.correct.forEach((ci) => assert.ok(Number.isInteger(ci) && ci >= 0 && ci < 4, q.id + ' correct index'));
  assert.ok(q.category, q.id + ' category');
});
D.numeric.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.question, q.id + ' question');
  checkBilingual(q.hint, q.id + ' hint');
  checkBilingual(q.explain, q.id + ' explain');
  checkBilingual(q.unit, q.id + ' unit');
  assert.ok(typeof q.answer === 'number' && isFinite(q.answer) && q.answer > 0, q.id + ' answer');
  assert.ok(q.category, q.id + ' category');
});
D.sizing.forEach((q) => {
  assert.ok(!ids.has(q.id)); ids.add(q.id);
  checkBilingual(q.question, q.id + ' question');
  checkBilingual(q.hint, q.id + ' hint');
  checkBilingual(q.explain, q.id + ' explain');
  checkBilingual(q.unit, q.id + ' unit');
  assert.ok(typeof q.answer === 'number' && q.answer > 0, q.id + ' answer');
  assert.ok(q.min > 0 && q.max > q.min && q.answer >= q.min && q.answer <= q.max, q.id + ' sizing bounds');
  assert.ok(q.category, q.id + ' category');
});
// Population / numeric recall items live in geography/spain, not a separate category.
const populationQuestions = D.numeric.filter((q) => /people|population|inhabitants|residents/i.test(q.question.en));
assert.ok(populationQuestions.length >= 3, 'population numeric questions present');
assert.ok(populationQuestions.every((q) => ['geography', 'spain', 'world'].includes(q.category)), 'population sits in geography-family categories');
console.log('ok expanded content:', D.multi.length, 'multi-correct,', D.numeric.length, 'numeric,', D.sizing.length, 'sizing; bank total', D.mc.length + D.multi.length + D.numeric.length + D.magnitude.length + D.sizing.length + D.rarity.length);

/* ---------- presets on the real 122-prompt bank ---------- */
for (const pid of L.PRESET_IDS) {
  const a = L.dailyMix(D, '2026-12-31', pid);
  const b = L.dailyMix(D, '2026-12-31', pid);
  assert.strictEqual(a.length, 8, pid + ' yields 8 prompts on the real bank: got ' + a.length);
  assert.strictEqual(new Set(a.map((x) => x.item.id)).size, 8, pid + ' no duplicate prompts');
  assert.deepStrictEqual(a.map((x) => x.item.id), b.map((x) => x.item.id), pid + ' deterministic');
  const expected = L.countPattern(L.PRESETS[pid].pattern);
  assert.deepStrictEqual(L.countPattern(a.map((x) => x.kind)), expected, pid + ' composition matches recipe');
}
const realGeoClassic = L.dailyMix(D, '2026-12-31', 'geo-classic');
assert.ok(realGeoClassic.every((x) => L.itemMatchesCategories(x.item, ['geography'])), 'geo-classic all geography');
assert.ok(realGeoClassic.some((x) => x.kind === 'mag') && realGeoClassic.some((x) => x.kind === 'rarity') && realGeoClassic.some((x) => x.kind === 'numeric'), 'geo-classic includes Fermi, rarity and numeric');
const realGeoTrivia = L.dailyMix(D, '2026-12-31', 'geo-trivia');
assert.ok(realGeoTrivia.every((x) => L.itemMatchesCategories(x.item, ['geography'])), 'geo-trivia all geography');
assert.ok(realGeoTrivia.every((x) => x.kind === 'mc' || x.kind === 'multi'), 'geo-trivia only trivia/multi');
const realFull = L.dailyMix(D, '2026-12-31', 'full');
const fullKinds = new Set(realFull.map((x) => x.kind));
['mc', 'multi', 'numeric', 'mag', 'sizing', 'rarity'].forEach((k) => assert.ok(fullKinds.has(k), 'full mix includes ' + k));
// Single-category overrides work on the real bank for well-stocked categories.
const sciClassic = L.dailyMix(D, '2026-12-31', 'classic', 'science');
assert.strictEqual(sciClassic.length, 8, 'science classic fills 8 from science');
assert.ok(sciClassic.every((x) => L.itemMatchesCategories(x.item, ['science'])), 'science classic stays in science');
const historyGeneral = L.dailyMix(D, '2026-12-31', 'general', 'history');
assert.strictEqual(historyGeneral.length, 8, 'history general fills 8 from history');
assert.ok(historyGeneral.every((x) => L.itemMatchesCategories(x.item, ['history'])));
// Daily variation across days and 30-day full coverage of new kinds via full mix
const fullSeen = new Set();
for (let i = 0; i < 30; i++) {
  const key = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
  L.dailyMix(D, key, 'full').forEach((x) => fullSeen.add(x.item.id));
}
assert.ok(fullSeen.size >= 60, 'full mix varies across 30 days');
console.log('ok real-bank presets: all 6 built-ins 8 prompts, scoped geo/science/history coverage, all 6 types in full mix');

/* ---------- daily mix ---------- */
const m1 = L.dailyMix(D, '2026-12-30');
const m2 = L.dailyMix(D, '2026-12-30');
assert.deepStrictEqual(m1.map((x) => x.item.id), m2.map((x) => x.item.id), 'daily mix must be deterministic');
function counts(mix) {
  const c = { mc: 0, mag: 0, rarity: 0 };
  mix.forEach((x) => { c[x.kind]++; });
  return c;
}
assert.deepStrictEqual(counts(m1), { mc: 4, mag: 2, rarity: 2 }, '4/2/2 format');
assert.strictEqual(new Set(m1.map((x) => x.item.id)).size, 8, 'no duplicate ids in a mix');
// 120 days: all valid, no repeated mix, every bank item eventually appears (90-prompt bank)
const sigs = new Set();
const used = new Set();
for (let i = 0; i < 365; i++) {
  const d = new Date(Date.UTC(2026, 11, 1 + i));
  const key = d.toISOString().slice(0, 10);
  const mix = L.dailyMix(D, key);
  assert.strictEqual(mix.length, 8);
  assert.deepStrictEqual(counts(mix), { mc: 4, mag: 2, rarity: 2 });
  assert.strictEqual(new Set(mix.map((x) => x.item.id)).size, 8);
  sigs.add(mix.map((x) => x.item.id).join('|'));
  mix.forEach((x) => used.add(x.item.id));
}
assert.ok(sigs.size >= 300, 'daily mixes should vary across days');
const usedByKind = { mc: new Set(), mag: new Set(), rarity: new Set() };
for (let i = 0; i < 365; i++) {
  const key = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
  L.dailyMix(D, key).forEach((x) => usedByKind[x.kind].add(x.item.id));
}
assert.ok(usedByKind.mag.size >= Math.ceil(D.magnitude.length * 0.95), 'classic covers >=95% of estimates in 365 days');
assert.ok(usedByKind.rarity.size >= Math.ceil(D.rarity.length * 0.95), 'classic covers >=95% of rarity prompts in 365 days');
assert.ok(usedByKind.mc.size >= 500, 'classic rotates a large share of the expanded mc pool (' + usedByKind.mc.size + ')');
assert.ok(used.size >= 1000, '365 days of classic draw on 1000+ distinct items');
console.log('ok daily mix: deterministic, 4/2/2, varied, full mag/rarity coverage + broad mc coverage over 365 days');

const pm = L.practiceMix(D, L.mulberry32(7));
assert.deepStrictEqual(counts(pm), { mc: 4, mag: 2, rarity: 2 });

/* ---------- Mix Lab presets (A/B) ---------- */
const n1 = L.dailyMix(D, '2026-12-30', 'naming');
const n2 = L.dailyMix(D, '2026-12-30', 'naming');
assert.deepStrictEqual(n1.map((x) => x.item.id), n2.map((x) => x.item.id), 'naming daily deterministic');
assert.deepStrictEqual(counts(n1), { mc: 2, mag: 2, rarity: 4 }, 'naming preset = 2 trivia / 2 estimate / 4 name-one');
assert.strictEqual(new Set(n1.map((x) => x.item.id)).size, 8);
assert.notDeepStrictEqual(n1.map((x) => x.item.id), m1.map((x) => x.item.id), 'presets produce different mixes');
assert.deepStrictEqual(counts(L.practiceMix(D, L.mulberry32(3), 'naming')), { mc: 2, mag: 2, rarity: 4 });
// 365 days of naming: every bank item appears (expanded bank)
const usedN = new Set(); const usedRar = new Set(); const usedMag = new Set();
for (let i = 0; i < 365; i++) {
  const key = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
  L.dailyMix(D, key, 'naming').forEach((x) => {
    usedN.add(x.item.id);
    if (x.kind === 'rarity') usedRar.add(x.item.id);
    if (x.kind === 'mag') usedMag.add(x.item.id);
  });
}
assert.ok(usedRar.size >= Math.ceil(D.rarity.length * 0.95), 'naming covers >=95% of rarity prompts in 365 days');
assert.ok(usedMag.size >= Math.ceil(D.magnitude.length * 0.95), 'naming covers >=95% of estimates in 365 days');
assert.ok(usedN.size >= 700, 'naming draws on a broad set of items (' + usedN.size + ') in 365 days');
console.log('ok mix presets: classic 4/2/2 · naming 2/2/4, deterministic, rarity/estimate coverage');

/* ---------- number parsing (EN + ES formats) ---------- */
assert.strictEqual(L.parseNumber('384,400'), 384400);
assert.strictEqual(L.parseNumber('384.400'), 384400);
assert.strictEqual(L.parseNumber('2,5'), 2.5);
assert.strictEqual(L.parseNumber('2.5'), 2.5);
assert.strictEqual(L.parseNumber('86.000.000.000'), 86e9);
assert.strictEqual(L.parseNumber('1,000,000'), 1e6);
assert.strictEqual(L.parseNumber(' 12 345 '), 12345);
assert.strictEqual(L.parseNumber('2.500.000'), 2500000);
assert.strictEqual(L.parseNumber('0.500'), 0.5, 'leading-zero decimal is not thousands');
assert.strictEqual(L.parseNumber('0,500'), 0.5, 'leading-zero ES decimal is not thousands');
assert.strictEqual(L.parseNumber('0.505'), 0.505);
assert.strictEqual(L.parseNumber('1e6'), 1e6, 'scientific notation');
assert.strictEqual(L.parseNumber('1.5e6'), 1.5e6);
assert.strictEqual(L.parseNumber('1,5e6'), 1.5e6);
assert.strictEqual(L.parseNumber('2E3'), 2000);
assert.ok(isNaN(L.parseNumber('abc')));
assert.ok(isNaN(L.parseNumber('')));
console.log('ok parseNumber');

/* ---------- Fermi scoring ---------- */
assert.strictEqual(L.magPoints(100, 100), 5);
assert.strictEqual(L.magPoints(114, 100), 5);
assert.strictEqual(L.magPoints(130, 100), 4);
assert.strictEqual(L.magPoints(140, 100), 4);
assert.strictEqual(L.magPoints(200, 100), 3);
assert.strictEqual(L.magPoints(400, 100), 2);
assert.strictEqual(L.magPoints(900, 100), 1);
assert.strictEqual(L.magPoints(2000, 100), 0);
assert.strictEqual(L.magPoints(50, 100), 3);
assert.strictEqual(L.magPoints(NaN, 100), 0);
assert.strictEqual(L.magPoints(0, 100), 0);
assert.strictEqual(L.magPoints(-5, 100), 0);
console.log('ok magPoints');

/* ---------- rarity matching (accents, case, aliases, EN/ES) ---------- */
const byId = (id) => D.rarity.find((x) => x.id === id);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'brasil').en, 'Brazil');
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), ' BRAZIL ').en, 'Brazil');
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'Surinam').tier, 5);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'Narnia'), null);
assert.strictEqual(L.findRarityAnswer(byId('rar-02'), 'pais vasco').en, 'Basque Country');
assert.strictEqual(L.findRarityAnswer(byId('rar-02'), 'La Rioja').tier, 5);
assert.strictEqual(L.findRarityAnswer(byId('rar-02'), 'madrid').en, 'Community of Madrid');
assert.strictEqual(L.findRarityAnswer(byId('rar-04'), 'E.T.').tier, 2);
assert.strictEqual(L.findRarityAnswer(byId('rar-04'), 'ET').tier, 2);
assert.strictEqual(L.findRarityAnswer(byId('rar-05'), 'bajo').tier, 3);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), ''), null);
assert.strictEqual(L.rarityPoints(5), 5);
assert.strictEqual(L.rarityPoints(2), 2);
console.log('ok rarity matching');

/* ---------- share / dates / emoji ---------- */
assert.strictEqual(L.emojiFor(5, 5), '🟩');
assert.strictEqual(L.emojiFor(3, 5), '🟨');
assert.strictEqual(L.emojiFor(0, 5), '⬜');
const st = L.shareText({ date: '2026-12-30', dateLabel: '#364 · Wed 30 Dec', score: 26, max: 40, marks: ['🟩', '🟨', '⬜'], streak: 4, lang: 'en' });
assert.ok(st.includes('26/40') && st.includes('🔥4') && st.includes('🟩🟨⬜') && st.includes('#364'));
const stEs = L.shareText({ date: '2026-12-30', dateLabel: '#364 · mié 30 dic', score: 10, max: 40, marks: ['🟩', '🟨', '⬜'], streak: 4, lang: 'es' });
assert.ok(stEs.includes('La ronda de mañana es mía') && stEs.includes('superar mi ronda') && !/mezcla/i.test(stEs), 'ES share copy uses natural ronda wording');
assert.strictEqual(L.dayIndex('2026-01-01'), 1);
assert.strictEqual(L.dayIndex('2026-01-02'), 2);
assert.strictEqual(L.dateKey(new Date(2026, 0, 5)), '2026-01-05');
console.log('ok share/dates/emoji');

/* ---------- fuzzy / tolerant rarity matching ---------- */
assert.strictEqual(L.levenshtein('kitten', 'sitting'), 3);
assert.strictEqual(L.findRarityAnswer(byId('rar-05'), 'violoncelo').en, 'Cello', 'one-char typo accepted (violoncelo → Violonchelo)');
assert.strictEqual(L.findRarityAnswer(byId('rar-03'), 'kriptonn').en, 'Krypton', 'one-char typo accepted');
assert.strictEqual(L.findRarityAnswer(byId('rar-04'), 'artificial intelligence').en, 'A.I. Artificial Intelligence', 'containment accepted');
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'Narnia'), null);
assert.strictEqual(L.findRarityAnswer(byId('rar-01'), 'xyz'), null);
const rar06 = byId('rar-06');
const cloned = JSON.parse(JSON.stringify(rar06.answers[0]));
assert.ok(L.rarityShareFor(rar06, cloned) > 0, 'share lookup works for cloned answer objects');
assert.ok(L.sameRarityAnswer(cloned, rar06.answers[0]) && !L.sameRarityAnswer(cloned, rar06.answers[5]));
const sug = L.closestRarityName(byId('rar-01'), 'argentin');
assert.ok(sug && /Argentina/.test(sug.en), 'closestRarityName suggests Argentina');
assert.strictEqual(L.closestRarityName(byId('rar-01'), 'qqqqqq'), null);
console.log('ok fuzzy rarity matching + suggestions');

/* ---------- simulated Dive Log ---------- */
for (const pid of Object.keys(D.rarity.reduce((a, x) => { a[x.id] = x; return a; }, {}))) {
  const prompt = D.rarity.find((x) => x.id === pid);
  const shares = L.rarityShares(prompt);
  assert.strictEqual(shares.length, prompt.answers.length);
  const sum = shares.reduce((s, x) => s + x.share, 0);
  assert.ok(Math.abs(sum - 100) < 1e-6, pid + ' shares sum to 100');
  for (let i = 1; i < shares.length; i++) assert.ok(shares[i - 1].share >= shares[i].share, 'shares sorted desc');
  const minTier = Math.min.apply(null, prompt.answers.map((a) => a.tier));
  const maxTier = Math.max.apply(null, prompt.answers.map((a) => a.tier));
  const tLow = shares.find((x) => x.answer.tier === minTier), tHigh = shares.find((x) => x.answer.tier === maxTier);
  if (minTier < maxTier) assert.ok(tLow.share > tHigh.share, pid + ': common answers > deep cuts');
}
const simMix = L.dailyMix(D, '2026-12-30', 'classic');
const sA = L.simulateDive(simMix, '2026-12-30:classic', 2000);
const sB = L.simulateDive(simMix, '2026-12-30:classic', 2000);
assert.deepStrictEqual(sA.scores, sB.scores, 'simulation deterministic for a seed');
assert.strictEqual(sA.scores.length, 2000);
assert.strictEqual(sA.perIndex.length, 8);
sA.perIndex.forEach((d, i) => {
  assert.strictEqual(d.kind, simMix[i].kind);
  assert.ok(d.correctPct >= 0 && d.correctPct <= 100);
  assert.ok(d.within2xPct >= 0 && d.within2xPct <= 100);
  assert.ok(d.answeredPct >= 0 && d.answeredPct <= 100);
});
assert.ok(sA.scores.every((s) => s >= 0 && s <= 40));
assert.strictEqual(L.percentileOf(0, sA.scores), 0);
assert.ok(L.percentileOf(40, sA.scores) >= 90, 'perfect score beats almost everyone');
assert.ok(L.percentileOf(20, sA.scores) > 10 && L.percentileOf(20, sA.scores) < 90);
const hist = L.scoreHistogram(sA.scores, 40, 5);
assert.strictEqual(hist.length, 9);
assert.strictEqual(hist.reduce((s, b) => s + b.count, 0), 2000, 'histogram covers all simulated players');
assert.strictEqual(hist[0].lo, 0); assert.strictEqual(hist[0].hi, 4); assert.strictEqual(hist[8].lo, 40); assert.strictEqual(hist[8].hi, 40);
// crowd accuracy assumptions hold approximately
const simMc = sA.perIndex.find((d) => d.kind === 'mc');
assert.ok(simMc.correctPct >= 45 && simMc.correctPct <= 65, 'mc crowd accuracy ~55%');
const simRar = sA.perIndex.find((d) => d.kind === 'rarity');
assert.ok(simRar.answeredPct >= 80 && simRar.answeredPct <= 95, 'rarity crowd answers ~88%');
assert.strictEqual(L.formatShare(13.4), '13%');
assert.strictEqual(L.formatShare(5.23), '5.2%');
assert.strictEqual(L.formatShare(0.37), '<1%');
assert.strictEqual(L.formatShare(0), '0%');
assert.strictEqual(L.formatShare(13.4, 'es'), '13 %', 'ES share percent uses a space');
assert.strictEqual(L.formatShare(5.23, 'es'), '5,2 %', 'ES share percent uses a decimal comma');
assert.strictEqual(L.formatShare(0.37, 'es'), '<1 %');
assert.strictEqual(L.formatShare(0, 'es'), '0 %');
// floor keeps ties honest: 99.6% of the crowd below you reads 99%, not 100%
const popFloor = new Array(249).fill(1).concat([99]);
assert.strictEqual(L.percentileOf(99, popFloor), 99);
assert.strictEqual(L.percentileOf(40, [40, 40, 35, 20]), 50);
console.log('ok simulated dive log: shares, deterministic simulation, percentile, histogram');

/* ---------- launch simulated crowd: ~1,000/day, difficulty + tier weights, live switch ---------- */
const autoCrowd = L.simulateDive(simMix, '2026-12-30:classic:all:n');
const autoCrowdB = L.simulateDive(simMix, '2026-12-30:classic:all:n');
assert.strictEqual(autoCrowd.source, 'simulated');
assert.strictEqual(L.CROWD_SIM_TARGET_PLAYERS, 1000);
assert.strictEqual(autoCrowd.players, autoCrowdB.players, 'daily player count deterministic');
assert.ok(autoCrowd.players >= L.CROWD_SIM_MIN_PLAYERS && autoCrowd.players <= L.CROWD_SIM_MAX_PLAYERS, 'player count around 1,000: ' + autoCrowd.players);
assert.ok(autoCrowd.players >= 850 && autoCrowd.players <= 1150);
assert.strictEqual(autoCrowd.scores.length, autoCrowd.players);
assert.deepStrictEqual(autoCrowd.scores, autoCrowdB.scores, 'daily crowd stable through the day');
assert.strictEqual(autoCrowd.scoreCounts.reduce((s, r) => s + r.count, 0), autoCrowd.players, 'score counts cover all simulated players');
const dayCounts = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']
  .map((d) => L.simulateDive(simMix, d + ':classic:all:n').players);
assert.ok(new Set(dayCounts).size > 1, 'virtual player count varies by day around 1,000: ' + dayCounts.join(','));
assert.ok(dayCounts.every((n) => n >= 850 && n <= 1150));

// answer frequencies sum to 100 (including skip/unmatched) and are shaped by item difficulty
autoCrowd.perIndex.forEach((st, idx) => {
  const item = simMix[idx].item;
  const total = (st.optionShares || st.answerShares || st.bandShares || []).reduce((s, x) => s + x, 0) + (st.skipPct || 0) + (st.unmatchedPct || 0);
  assert.ok(Math.abs(total - 100) < 0.7, 'frequencies cover 100% (±rounding): ' + total);
  if (st.kind === 'mc' || st.kind === 'multi') assert.strictEqual(st.optionShares.length, item.options.length);
  if (st.kind === 'rarity') assert.strictEqual(st.answerShares.length, item.answers.length);
  if (st.kind === 'mag' || st.kind === 'numeric' || st.kind === 'sizing') assert.strictEqual(st.bandShares.length, 6);
});

function mcFixture(id, difficulty) {
  return { kind: 'mc', item: { id: id, difficulty: difficulty, correct: 1, options: [0, 1, 2, 3] } };
}
const diffCrowd = L.simulateDive([mcFixture('easy', 1), mcFixture('hard', 3)], 'difficulty-mc', 3000);
assert.ok(diffCrowd.perIndex[0].correctPct > diffCrowd.perIndex[1].correctPct + 15,
  'easier trivia is answered correctly more often: ' + diffCrowd.perIndex[0].correctPct + ' vs ' + diffCrowd.perIndex[1].correctPct);
assert.ok(diffCrowd.perIndex[0].answeredPct >= diffCrowd.perIndex[1].answeredPct, 'harder prompt has more skips/timeouts');
const estCrowd = L.simulateDive([
  { kind: 'mag', item: { id: 'easy-est', difficulty: 1, answer: 100 } },
  { kind: 'mag', item: { id: 'hard-est', difficulty: 3, answer: 100 } }
], 'difficulty-est', 3000);
assert.ok(estCrowd.perIndex[0].within2xPct > estCrowd.perIndex[1].within2xPct, 'easier estimate lands within 2× more often');
assert.ok(estCrowd.perIndex[0].answeredPct > estCrowd.perIndex[1].answeredPct, 'harder estimate skipped more often');
const rarPrompt = D.rarity.find((x) => x.id === 'rar-01');
const rarCrowd = L.simulateDive([
  { kind: 'rarity', item: Object.assign({}, rarPrompt, { difficulty: 1 }) },
  { kind: 'rarity', item: Object.assign({}, rarPrompt, { difficulty: 3 }) }
], 'difficulty-rar', 4000);
assert.ok(rarCrowd.perIndex[0].answeredPct > rarCrowd.perIndex[1].answeredPct, 'easier name-one prompt answered more often');
assert.ok(rarCrowd.perIndex[0].skipPct < rarCrowd.perIndex[1].skipPct);
const rarFreq = L.simulateDive([{ kind: 'rarity', item: rarPrompt }], 'rarity-freq', 6000);
const tierShares = { 2: [], 3: [], 4: [], 5: [] };
rarPrompt.answers.forEach((ans, idx) => { tierShares[ans.tier].push(rarFreq.perIndex[0].answerShares[idx]); });
const avg = (arr) => arr.reduce((s, x) => s + x, 0) / arr.length;
assert.ok(avg(tierShares[2]) > avg(tierShares[3]) && avg(tierShares[3]) > avg(tierShares[4]) && avg(tierShares[4]) > avg(tierShares[5]),
  'simulated answer frequencies follow curated rarity tiers');

// aggregated counts agree with population helpers + realistic score curve
const curveMix = L.dailyMix(D, '2026-12-31', 'classic');
const curve = L.resolveCrowd(curveMix, '2026-12-31:classic:all:n');
assert.strictEqual(curve.source, 'simulated');
assert.deepStrictEqual(L.histogramFromCounts(curve.scoreCounts, 40, 5), L.scoreHistogram(curve.scores, 40, 5), 'counts histogram matches scores histogram');
for (const s of [0, 10, 20, 30, 40]) {
  assert.strictEqual(L.percentileFromCounts(s, curve.scoreCounts), L.percentileOf(s, curve.scores), 'percentile from counts matches scores @' + s);
}
const meanScore = curve.scores.reduce((s, x) => s + x, 0) / curve.players;
assert.ok(meanScore > 10 && meanScore < 28, 'realistic daily mean score: ' + meanScore.toFixed(1));
assert.ok(L.percentileFromCounts(0, curve.scoreCounts) === 0);
assert.ok(L.percentileFromCounts(40, curve.scoreCounts) >= 90, 'perfect score beats almost everyone');
assert.ok(L.percentileFromCounts(Math.round(meanScore), curve.scoreCounts) > 15 && L.percentileFromCounts(Math.round(meanScore), curve.scoreCounts) < 85);
assert.ok(new Set(curve.scores).size >= 8, 'score curve has a realistic spread');
assert.strictEqual(L.percentileFromCounts(10, [{ score: 10, count: 5 }, { score: 20, count: 5 }]), 0, 'ties are not counted as outscored');

// threshold-based live aggregate switch: below threshold -> deterministic simulation, at threshold -> live
function liveSnapshot(players) {
  return {
    state: 'live', players: players,
    scoreCounts: [{ score: 10, count: Math.floor(players / 2) }, { score: 30, count: players - Math.floor(players / 2) }],
    prompts: curveMix.map((c) => ({
      id: c.item.id, kind: c.kind, answered: players, answeredPct: 100, correctPct: 50, within2xPct: 40,
      distribution: c.kind === 'rarity' ? [{ key: 'ans:0', share: 60 }, { key: 'unmatched', share: 5 }, { key: 'skip', share: 10 }]
        : (c.kind === 'mc' || c.kind === 'multi') ? [{ key: 'opt:0', share: 50 }, { key: 'skip', share: 5 }]
          : [{ key: 'band:5', share: 20 }, { key: 'skip', share: 5 }]
    }))
  };
}
assert.strictEqual(L.CROWD_LIVE_MIN_PLAYERS, 50);
const belowLive = L.resolveCrowd(curveMix, '2026-12-31:classic:all:n', { live: liveSnapshot(L.CROWD_LIVE_MIN_PLAYERS - 1) });
assert.strictEqual(belowLive.source, 'simulated', 'below threshold falls back to simulated crowd');
assert.ok(belowLive.players >= L.CROWD_SIM_MIN_PLAYERS && belowLive.players <= L.CROWD_SIM_MAX_PLAYERS);
assert.strictEqual(L.resolveCrowd(curveMix, 'seed', { live: liveSnapshot(200), minLivePlayers: 300 }).source, 'simulated');
const atLive = L.resolveCrowd(curveMix, 'seed', { live: liveSnapshot(L.CROWD_LIVE_MIN_PLAYERS) });
assert.strictEqual(atLive.source, 'live', 'threshold switches to real aggregate');
assert.strictEqual(atLive.players, L.CROWD_LIVE_MIN_PLAYERS);
assert.strictEqual(atLive.minLivePlayers, L.CROWD_LIVE_MIN_PLAYERS);
assert.strictEqual(atLive.prompts.length, curveMix.length);
assert.strictEqual(L.percentileFromCounts(30, atLive.scoreCounts), 50, 'live percentile from aggregate counts');
const liveMc = atLive.prompts.find((p) => p.kind === 'mc');
assert.strictEqual(liveMc.correctPct, 50);
assert.strictEqual(liveMc.optionShares[0], 50);
assert.strictEqual(liveMc.skipPct, 5);
const liveRar = atLive.prompts.find((p) => p.kind === 'rarity');
assert.strictEqual(liveRar.answerShares[0], 60);
assert.strictEqual(liveRar.unmatchedPct, 5);
assert.strictEqual(liveRar.skipPct, 10);
const liveEst = atLive.prompts.find((p) => p.kind === 'mag' || p.kind === 'numeric' || p.kind === 'sizing');
assert.strictEqual(liveEst.within2xPct, 40);
assert.strictEqual(liveEst.bandShares[5], 20);
assert.strictEqual(L.resolveCrowd(curveMix, 'seed', { live: { players: 100, scoreCounts: [], prompts: [] } }).source, 'simulated', 'incomplete live snapshot falls back');
assert.strictEqual(L.resolveCrowd(curveMix, 'seed', { live: liveSnapshot(100) }).source, 'live');

// zero impact on prompts/scoring data: simulation/resolution never mutates the mix or items
const beforeMix = JSON.stringify(curveMix);
L.resolveCrowd(curveMix, 'mutation-check');
L.resolveCrowd(curveMix, 'mutation-check', { live: liveSnapshot(L.CROWD_LIVE_MIN_PLAYERS) });
assert.strictEqual(JSON.stringify(curveMix), beforeMix, 'crowd resolution leaves mix/items untouched');
console.log('ok launch simulated crowd: ~1,000/day deterministic, difficulty/tier-weighted frequencies, live threshold switch');

/* ---------- matcher v2: accents, word order, articles, abbreviations,
   plurals/stems, typos, aliases/synonyms, suggestions, nonsense ---------- */
const R = (id) => D.rarity.find((x) => x.id === id);
function expectMatch(pid, input, enFragment) {
  const a = L.findRarityAnswer(R(pid), input);
  assert.ok(a, pid + ' should accept ' + JSON.stringify(input));
  if (enFragment) assert.ok(a.en.indexOf(enFragment) !== -1,
    pid + ' ' + JSON.stringify(input) + ' -> ' + a.en + ' (expected ~' + enFragment + ')');
  return a;
}
function expectReject(pid, input) {
  assert.strictEqual(L.findRarityAnswer(R(pid), input), null,
    pid + ' should reject nonsense ' + JSON.stringify(input));
}

// Every curated name (EN, ES, aliases, synonyms) must map back to its own answer.
let canonicalNames = 0;
D.rarity.forEach((p) => p.answers.forEach((a) => {
  [a.en, a.es].concat(a.aliases || []).concat(a.synonyms || []).forEach((nm) => {
    canonicalNames++;
    const got = L.findRarityAnswer(p, nm);
    assert.ok(got, p.id + ' canonical name rejected: ' + nm);
    assert.strictEqual(got.en, a.en, p.id + ' canonical name "' + nm + '" mapped to ' + got.en);
  });
}));
console.log('ok matcher canonical round-trip:', canonicalNames, 'names');

// accents / diacritics / case / special latin letters
expectMatch('rar-06', 'MÉXICO', 'Mexico');
expectMatch('rar-06', 'méxico', 'Mexico');
expectMatch('rar-06', 'ESPANA', 'Spain');
expectMatch('rar-02', 'Cataluña', 'Catalonia');
expectMatch('rar-05', 'Violín', 'Violin');
expectMatch('rar-07', 'Plutón', 'Pluto');
expectMatch('rar-03', 'Neón', 'Neon');
expectMatch('rar-05', 'BODHRÁN', 'Bodhrán');
assert.strictEqual(L.normalizeText('København'), 'kobenhavn');
assert.strictEqual(L.normalizeText('Łódź'), 'lodz');
assert.strictEqual(L.normalizeText('Zürich'), 'zurich');

// word order
expectMatch('rar-06', 'dominicana republica', 'Dominican');
expectMatch('rar-02', 'leon castilla', 'Castile and León');
expectMatch('rar-04', 'last crusade indiana jones', 'Last Crusade');

// articles / filler words
expectMatch('rar-02', 'rioja', 'La Rioja');
expectMatch('rar-04', 'bfg', 'BFG');
expectMatch('rar-04', 'post', 'The Post');
expectMatch('rar-06', 'salvador', 'El Salvador');

// common abbreviations (domain symbols + generic expansion)
[['he', 'Helium'], ['ne', 'Neon'], ['ar', 'Argon'], ['kr', 'Krypton'], ['xe', 'Xenon'], ['rn', 'Radon'], ['og', 'Oganesson']]
  .forEach(([q, en]) => expectMatch('rar-03', q, en));
expectMatch('rar-05', 'sax', 'Saxophone');
expectMatch('rar-05', 'uke', 'Ukulele');
expectMatch('rar-06', 'rd', 'Dominican');
expectMatch('rar-06', 'dr', 'Dominican');
expectMatch('rar-04', 'ai', 'A.I.');
expectMatch('rar-04', 'et', 'E.T.');
const synthPrompt = { answers: [
  { en: 'Mount Everest', tier: 3 },
  { en: 'The United States of America', tier: 2 },
  { en: 'Saint Petersburg', tier: 4 }
] };
assert.ok(L.findRarityAnswer(synthPrompt, 'mt everest'), 'mt expansion');
assert.ok(L.findRarityAnswer(synthPrompt, 'usa'), 'usa acronym');
assert.ok(L.findRarityAnswer(synthPrompt, 'u.s.a.'), 'u.s.a. punctuation acronym');
assert.ok(L.findRarityAnswer(synthPrompt, 'st petersburg'), 'st expansion');

// plurals / stems
assert.strictEqual(L.stemToken('guitars'), 'guitar');
assert.strictEqual(L.stemToken('boxes'), 'box');
assert.strictEqual(L.stemToken('dishes'), 'dish');
assert.strictEqual(L.stemToken('cases'), 'case');
assert.strictEqual(L.stemToken('venus'), 'venus');
assert.strictEqual(L.stemToken('eris'), 'eris');
expectMatch('rar-05', 'guitars', 'Guitar');
expectMatch('rar-05', 'violins', 'Violin');
expectMatch('rar-05', 'flutes', 'Flute');
expectMatch('rar-05', 'trumpets', 'Trumpet');
expectMatch('rar-05', 'cellos', 'Cello');
expectMatch('rar-07', 'earths', 'Earth');

// typos / edit distance
expectMatch('rar-01', 'argentinna', 'Argentina');
expectMatch('rar-01', 'argentin', 'Argentina');
expectMatch('rar-03', 'kripton', 'Krypton');
expectMatch('rar-07', 'plutoo', 'Pluto');
expectMatch('rar-01', 'columbia', 'Colombia');
expectMatch('rar-05', 'xylaphone', 'Xylophone');
expectMatch('rar-05', 'accordian', 'Accordion');

// aliases / synonyms / alternate names
expectMatch('rar-02', 'catalunya', 'Catalonia');
expectMatch('rar-02', 'euskadi', 'Basque');
expectMatch('rar-02', 'murcia', 'Murcia');
expectMatch('rar-02', 'canarias', 'Canary');
expectMatch('rar-04', 'tintin', 'Tintin');
expectMatch('rar-04', 'raiders', 'Raiders');
expectMatch('rar-04', 'schindler', 'Schindler');
expectMatch('rar-04', 'private ryan', 'Saving Private Ryan');
expectMatch('rar-05', 'fiddle', 'Violin');
expectMatch('rar-05', 'mouth organ', 'Harmonica');
expectMatch('rar-05', 'didge', 'Didgeridoo');
expectMatch('rar-01', 'british guiana', 'Guyana');
expectMatch('rar-07', 'terra', 'Earth');
expectMatch('rar-07', 'red planet', 'Mars');

// extra context words still work when the candidate tokens are exact
expectMatch('rar-04', 'munich film', 'Munich');
expectMatch('rar-04', 'artificial intelligence movie', 'A.I. Artificial Intelligence');
expectMatch('rar-04', 'indiana jones 3', 'Last Crusade');

// nonsense / wrong-domain answers must be rejected for scoring
[
  ['rar-01', 'narnia'], ['rar-01', 'xyz'], ['rar-01', 'qqqqqq'], ['rar-01', 'asdfgh'],
  ['rar-01', 'banana'], ['rar-01', 'pokemon'], ['rar-01', 'africa'],
  ['rar-05', 'pizza'], ['rar-05', 'qwerty'],
  ['rar-07', 'moon'], ['rar-07', 'sun'], ['rar-07', 'star'],
  ['rar-06', 'united states'], ['rar-06', 'puerto rico'],
  ['rar-02', 'spain'], ['rar-02', 'france'],
  ['rar-04', 'star wars'], ['rar-04', 'nolan'],
  ['rar-03', 'oxygen'], ['rar-03', 'hydrogen']
].forEach(([pid, q]) => expectReject(pid, q));

// short-word typo net must not accept unrelated words (cube ≠ Cuba), and short partials/extra digits/context-fuzzy
// must not score: jawz ≠ Jaws, jaws 2 ≠ Jaws, french guiana ≠ Guyana, indiana jones 4 ≠ Raiders.
[
  ['rar-06', 'cube'], ['rar-06', 'cubs'], ['rar-06', 'cute'],
  ['rar-04', 'jawz'], ['rar-04', 'jaws 2'], ['rar-04', 'jaws2'],
  ['rar-04', 'jurassic park 2'], ['rar-04', 'munich 2005'], ['rar-04', 'indiana jones 4'],
  ['rar-01', 'french guiana'], ['rar-01', 'chil'], ['rar-01', 'pero']
].forEach(([pid, q]) => expectReject(pid, q));

// did-you-mean suggestions
const sugArg = L.closestRarityName(R('rar-01'), 'argentin');
assert.ok(sugArg && /Argentina/.test(sugArg.en), 'suggest Argentina for argentin');
const sugBarzil = L.closestRarityName(R('rar-01'), 'barzil');
assert.ok(sugBarzil && /Brazil/.test(sugBarzil.en), 'suggest Brazil for barzil');
assert.strictEqual(L.findRarityAnswer(R('rar-01'), 'barzil'), null, 'barzil is suggestion-only');
assert.strictEqual(L.closestRarityName(R('rar-01'), 'qqqqqq'), null);
assert.strictEqual(L.closestRarityName(R('rar-06'), 'banana'), null, 'no silly suggestion for banana');

// match metadata + confidence
const exactM = L.matchRarity(R('rar-01'), 'Brazil');
assert.strictEqual(exactM.kind, 'exact');
const typoM = L.matchRarity(R('rar-01'), 'argentinna');
assert.strictEqual(typoM.kind, 'typo');
assert.ok(typoM.score >= L.ACCEPT_MIN);
assert.strictEqual(L.matchRarity(R('rar-01'), 'narnia'), null);
assert.strictEqual(L.findRarityAnswer(R('rar-01'), 'surinam').tier, 5);
console.log('ok matcher v2: accents, order, articles, abbrev, stems, typos, aliases, suggestions, rejection');

/* ---------- i18n parity ---------- */
const I18N = require(path.join(__dirname, '..', 'public', 'i18n.js'));
const enKeys = Object.keys(I18N.en).sort();
const esKeys = Object.keys(I18N.es).sort();
assert.deepStrictEqual(esKeys, enKeys, 'EN and ES must expose the same keys');
function placeholders(s) {
  return (String(s).match(/\{\w+\}/g) || []).sort().join(',');
}
enKeys.forEach((k) => {
  const en = I18N.en[k], es = I18N.es[k];
  assert.ok(typeof en === 'string' && en.trim().length > 0, 'EN empty key ' + k);
  assert.ok(typeof es === 'string' && es.trim().length > 0, 'ES empty key ' + k);
  assert.strictEqual(placeholders(es), placeholders(en), 'placeholder mismatch in ' + k);
});
const categories = new Set();
[D.mc, D.magnitude, D.rarity].forEach((bank) => bank.forEach((q) => categories.add(q.category)));
categories.forEach((c) => {
  assert.ok(I18N.en['cat_' + c] && I18N.es['cat_' + c], 'missing category copy for ' + c);
});
// Spain Spanish copy pass: no leftover literal/English labels in the ES UI.
const esCopy = enKeys.map((k) => I18N.es[k]).join('\n');
for (const banned of ['Mezcla', 'mezcla', 'Dive Log', 'Mix Lab', 'experimento', 'experimentos']) {
  assert.ok(!esCopy.includes(banned), 'ES UI copy should not contain leftover "' + banned + '"');
}
assert.ok(I18N.es.resStreakOne.includes('día') && !I18N.es.resStreakOne.includes('días'), 'ES singular streak copy');
assert.ok(I18N.es.mixLabTitle === 'Elige tu receta' && I18N.es.playToday.includes('ronda de hoy'), 'ES daily-round wording');
// Spain/DGT-flavoured question copy spot checks (content bank source of truth).
assert.ok(D.mc.find((q) => q.id === 'mc-47').question.es.includes('señal de STOP'), 'stop sign uses Spain/DGT STOP wording');
assert.ok(D.mc.find((q) => q.id === 'mc-47').explain.es.includes('R-2'), 'stop sign explanation cites R-2');
assert.strictEqual(D.mc.find((q) => q.id === 'mc-36').options[0].es, 'Open de Australia', 'tennis Slam uses Spain name');
assert.ok(!D.rarity.find((q) => q.id === 'rar-07').prompt.es.includes('planeta o planeta'), 'no duplicated planeta wording');
console.log('ok i18n parity:', enKeys.length, 'keys,', categories.size, 'categories, Spain Spanish copy checks');

/* ---------- fixed daily max points scale ---------- */
assert.strictEqual(L.DAILY_PROMPT_COUNT, 8);
assert.strictEqual(L.POINTS_PER_PROMPT, 5);
assert.strictEqual(L.DAILY_MAX_POINTS, 40);
assert.deepStrictEqual(L.normalizeDailyScore(32, 40), { score: 32, max: 40 });
assert.deepStrictEqual(L.normalizeDailyScore(15, 20), { score: 30, max: 40 });
assert.deepStrictEqual(L.normalizeDailyScore(12, 15), { score: 32, max: 40 });
assert.deepStrictEqual(L.normalizeDailyScore(0, 20), { score: 0, max: 40 });
assert.deepStrictEqual(L.normalizeDailyScore(55, 40), { score: 40, max: 40 });
console.log('ok fixed daily max points scale: constant 40, legacy/short normalization');

console.log('LOGIC-TESTS-OK');
