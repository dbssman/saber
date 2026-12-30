/* Node test for Saber PoC pure logic + content integrity.  Run: node tests/logic.test.js */
const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, '..', 'logic.js'));
const D = require(path.join(__dirname, '..', 'questions.js'));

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
    [a.en, a.es].concat(a.aliases || []).forEach((nm) => { own.add(L.normalizeText(nm)); });
    own.forEach((n) => {
      assert.ok(!seen.has(n), q.id + ' duplicate answer "' + n + '"');
      seen.add(n);
    });
  });
});
console.log('ok content integrity:', D.mc.length, 'trivia,', D.magnitude.length, 'estimates,', D.rarity.length, 'name-one');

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
// 30 days: all valid, no repeated mix, every bank item eventually appears
const sigs = new Set();
const used = new Set();
for (let i = 0; i < 30; i++) {
  const d = new Date(Date.UTC(2026, 11, 1 + i));
  const key = d.toISOString().slice(0, 10);
  const mix = L.dailyMix(D, key);
  assert.strictEqual(mix.length, 8);
  assert.deepStrictEqual(counts(mix), { mc: 4, mag: 2, rarity: 2 });
  assert.strictEqual(new Set(mix.map((x) => x.item.id)).size, 8);
  sigs.add(mix.map((x) => x.item.id).join('|'));
  mix.forEach((x) => used.add(x.item.id));
}
assert.ok(sigs.size >= 25, 'daily mixes should vary across days');
assert.strictEqual(used.size, D.mc.length + D.magnitude.length + D.rarity.length, 'every bank item appears within 30 days');
console.log('ok daily mix: deterministic, 4/2/2, varied, full coverage over 30 days');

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
// 30 days of naming: every rarity prompt + estimate appears (4 rarity/day of 7, 2 mag/day of 12)
const usedN = new Set(); const usedRar = new Set(); const usedMag = new Set();
for (let i = 0; i < 30; i++) {
  const key = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
  L.dailyMix(D, key, 'naming').forEach((x) => {
    usedN.add(x.item.id);
    if (x.kind === 'rarity') usedRar.add(x.item.id);
    if (x.kind === 'mag') usedMag.add(x.item.id);
  });
}
assert.strictEqual(usedRar.size, D.rarity.length, 'naming covers every rarity prompt in 30 days');
assert.strictEqual(usedMag.size, D.magnitude.length, 'naming covers every estimate in 30 days');
assert.ok(usedN.size >= 28, 'naming cycles through most of the bank in 30 days');
console.log('ok mix presets: classic 4/2/2 · naming 2/2/4, deterministic, coverage');

/* ---------- number parsing (EN + ES formats) ---------- */
assert.strictEqual(L.parseNumber('384,400'), 384400);
assert.strictEqual(L.parseNumber('384.400'), 384400);
assert.strictEqual(L.parseNumber('2,5'), 2.5);
assert.strictEqual(L.parseNumber('2.5'), 2.5);
assert.strictEqual(L.parseNumber('86.000.000.000'), 86e9);
assert.strictEqual(L.parseNumber('1,000,000'), 1e6);
assert.strictEqual(L.parseNumber(' 12 345 '), 12345);
assert.strictEqual(L.parseNumber('2.500.000'), 2500000);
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
  const t2 = shares.find((x) => x.answer.tier === 2), t5 = shares.find((x) => x.answer.tier === 5);
  assert.ok(t2.share > t5.share, 'common answers are more frequent than deep cuts');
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
// floor keeps ties honest: 99.6% of the crowd below you reads 99%, not 100%
const popFloor = new Array(249).fill(1).concat([99]);
assert.strictEqual(L.percentileOf(99, popFloor), 99);
assert.strictEqual(L.percentileOf(40, [40, 40, 35, 20]), 50);
console.log('ok simulated dive log: shares, deterministic simulation, percentile, histogram');

console.log('LOGIC-TESTS-OK');
