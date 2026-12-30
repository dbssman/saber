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

console.log('LOGIC-TESTS-OK');
