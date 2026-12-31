/* Node tests for Saber estimate answer units + rich number parsing.
   Run: node tests/units.test.js */
'use strict';

const assert = require('assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'public', 'logic.js'));
const D = require(path.join(ROOT, 'public', 'questions.js'));
const validator = require(path.join(ROOT, 'scripts', 'questions', 'validate.js'));
const bank = require(path.join(ROOT, 'content', 'bank', 'magnitude.json'));

function near(actual, expected, label, eps) {
  const tol = eps == null ? 1e-9 : eps;
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)),
    (label || 'near') + ': got ' + actual + ', expected ' + expected);
}

/* ---------- parseNumber: legacy + EN/ES separators & grouping ---------- */
assert.ok(isNaN(L.parseNumber(null)));
assert.ok(isNaN(L.parseNumber(undefined)));
assert.ok(isNaN(L.parseNumber('')));
assert.ok(isNaN(L.parseNumber('   ')));
assert.ok(isNaN(L.parseNumber('abc')));
assert.ok(isNaN(L.parseNumber('NaN')));
assert.ok(isNaN(L.parseNumber('Infinity')));
assert.ok(isNaN(L.parseNumber('12abc')));
assert.ok(isNaN(L.parseNumber('12 km')));
assert.ok(isNaN(L.parseNumber('1/0')));
assert.ok(isNaN(L.parseNumber('1 2')));
assert.ok(isNaN(L.parseNumber('1..2')));
assert.ok(isNaN(L.parseNumber('1,,2')));
assert.ok(isNaN(L.parseNumber('--5')));
assert.ok(isNaN(L.parseNumber('.')));
assert.ok(isNaN(L.parseNumber(',')));
assert.ok(isNaN(L.parseNumber('-')));
assert.ok(isNaN(L.parseNumber('+')));
assert.ok(isNaN(L.parseNumber('1.2.3.4')));
assert.ok(isNaN(L.parseNumber('1,23,456')));

assert.strictEqual(L.parseNumber('384,400'), 384400);
assert.strictEqual(L.parseNumber('384.400'), 384400);
assert.strictEqual(L.parseNumber('2,5'), 2.5);
assert.strictEqual(L.parseNumber('2.5'), 2.5);
assert.strictEqual(L.parseNumber('86.000.000.000'), 86e9);
assert.strictEqual(L.parseNumber('1,000,000'), 1e6);
assert.strictEqual(L.parseNumber('2.500.000'), 2500000);
assert.strictEqual(L.parseNumber(' 12 345 '), 12345);
assert.strictEqual(L.parseNumber('1 000'), 1000);
assert.strictEqual(L.parseNumber('1 000 000'), 1e6);
assert.strictEqual(L.parseNumber('1\u00A0000'), 1000, 'NBSP grouping');
assert.strictEqual(L.parseNumber('1\u202F000\u202F000'), 1e6, 'narrow NBSP grouping');
assert.strictEqual(L.parseNumber('1\u2009000'), 1000, 'thin space grouping');
assert.strictEqual(L.parseNumber('1 234,56'), 1234.56);
assert.strictEqual(L.parseNumber('1 234 567.89'), 1234567.89);
assert.strictEqual(L.parseNumber('1,234.56'), 1234.56);
assert.strictEqual(L.parseNumber('1.234,56'), 1234.56);
assert.strictEqual(L.parseNumber('0.500'), 0.5);
assert.strictEqual(L.parseNumber('0,500'), 0.5);
assert.strictEqual(L.parseNumber('0.505'), 0.505);
assert.strictEqual(L.parseNumber('.5'), 0.5, 'leading decimal dot');
assert.strictEqual(L.parseNumber(',5'), 0.5, 'leading decimal comma');
assert.strictEqual(L.parseNumber('2.'), 2, 'trailing decimal dot');
assert.strictEqual(L.parseNumber('2,'), 2, 'trailing decimal comma');
assert.strictEqual(L.parseNumber('+5'), 5);
assert.strictEqual(L.parseNumber('-5'), -5);
assert.strictEqual(L.parseNumber('\u22125'), -5, 'unicode minus');
console.log('ok parseNumber: separators, grouping, whitespace, sign, malformed rejection');

/* ---------- parseNumber: suffixes & ES/EN scale ---------- */
assert.strictEqual(L.parseNumber('1.5k'), 1500);
assert.strictEqual(L.parseNumber('2 K'), 2000);
assert.strictEqual(L.parseNumber('3 thousand'), 3000);
assert.strictEqual(L.parseNumber('4 mil'), 4000);
assert.strictEqual(L.parseNumber('2,5 M'), 2.5e6);
assert.strictEqual(L.parseNumber('1.5m'), 1.5e6);
assert.strictEqual(L.parseNumber('2 million', 'en'), 2e6);
assert.strictEqual(L.parseNumber('1 millón', 'es'), 1e6);
assert.strictEqual(L.parseNumber('3 millones', 'es'), 3e6);
assert.strictEqual(L.parseNumber('2 millon', 'es'), 2e6, 'accentless suffix');
assert.strictEqual(L.parseNumber('2 bn'), 2e9);
assert.strictEqual(L.parseNumber('2b'), 2e9);
assert.strictEqual(L.parseNumber('1.5 B'), 1.5e9);
assert.strictEqual(L.parseNumber('2 billion', 'en'), 2e9);
assert.strictEqual(L.parseNumber('2 mil millones', 'es'), 2e9);
assert.strictEqual(L.parseNumber('1,5 mil millones', 'es'), 1.5e9);
assert.strictEqual(L.parseNumber('2 billones', 'es'), 2e12, 'ES billones = 10^12');
assert.strictEqual(L.parseNumber('1 billón', 'es'), 1e12, 'ES billón = 10^12');
assert.strictEqual(L.parseNumber('1 trillion', 'en'), 1e12);
assert.strictEqual(L.parseNumber('-2k'), -2000);
assert.ok(isNaN(L.parseNumber('k')));
assert.ok(isNaN(L.parseNumber('million')));
assert.ok(isNaN(L.parseNumber('2 zillion')));
console.log('ok parseNumber: k/M/bn/b/million/millón/millones/billón/trillion suffixes');

/* ---------- parseNumber: fractions & scientific notation ---------- */
assert.strictEqual(L.parseNumber('1/2'), 0.5);
assert.strictEqual(L.parseNumber('3/4'), 0.75);
assert.strictEqual(L.parseNumber('1 1/2'), 1.5);
assert.strictEqual(L.parseNumber('2 3/4'), 2.75);
assert.strictEqual(L.parseNumber('-1 1/2'), -1.5);
assert.strictEqual(L.parseNumber('½'), 0.5);
assert.strictEqual(L.parseNumber('1½'), 1.5);
assert.strictEqual(L.parseNumber('1 ½'), 1.5);
assert.strictEqual(L.parseNumber('¼'), 0.25);
assert.strictEqual(L.parseNumber('¾'), 0.75);
nearly(L.parseNumber('⅓'), 1 / 3, 'vulgar 1/3');
nearly(L.parseNumber('⅔'), 2 / 3, 'vulgar 2/3');
assert.strictEqual(L.parseNumber('1e6'), 1e6);
assert.strictEqual(L.parseNumber('1.5e6'), 1.5e6);
assert.strictEqual(L.parseNumber('1,5e6'), 1.5e6);
assert.strictEqual(L.parseNumber('2E3'), 2000);
assert.strictEqual(L.parseNumber('1e-6'), 1e-6);
assert.strictEqual(L.parseNumber('1.5 × 10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('1.5 x 10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('1.5*10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('1,5 × 10^6'), 1.5e6);
assert.strictEqual(L.parseNumber('2.5 × 10^-3'), 0.0025);
console.log('ok parseNumber: fractions, mixed numbers, vulgar fractions, scientific forms');

function nearly(actual, expected, label) {
  near(actual, expected, label || 'value');
}

/* ---------- unit registry + conversions ---------- */
assert.deepStrictEqual(Object.keys(L.DIMENSIONS).sort(), ['area', 'length', 'mass', 'speed', 'time', 'volume']);
assert.strictEqual(L.DIMENSIONS.length.baseUnit, 'm');
assert.strictEqual(L.DIMENSIONS.mass.baseUnit, 'g');
assert.strictEqual(L.DIMENSIONS.time.baseUnit, 's');
assert.strictEqual(L.DIMENSIONS.volume.baseUnit, 'L');
assert.strictEqual(L.DIMENSIONS.area.baseUnit, 'm2');
assert.strictEqual(L.DIMENSIONS.speed.baseUnit, 'ms');
assert.deepStrictEqual(L.unitsForItem({ dimension: 'length' }), ['mm', 'cm', 'm', 'km', 'mi', 'ft']);
assert.deepStrictEqual(L.unitsForItem({ dimension: 'volume' }), ['mL', 'L', 'm3', 'gal']);
assert.deepStrictEqual(L.unitsForItem({ dimension: 'speed' }), ['ms', 'kmh', 'mph', 'kn']);
assert.strictEqual(L.unitInfo('km').factor, 1000);
assert.strictEqual(L.unitInfo('nope'), null);
assert.strictEqual(L.unitInfo('gal').label.en, 'gal (US)');
assert.strictEqual(L.unitInfo('gal').label.es, 'gal (EE. UU.)');

// length
assert.strictEqual(L.convertUnit(1, 'km', 'm'), 1000);
assert.strictEqual(L.convertUnit(1, 'm', 'mm'), 1000);
assert.strictEqual(L.convertUnit(1, 'm', 'cm'), 100);
assert.strictEqual(L.convertUnit(1, 'mi', 'm'), 1609.344);
assert.strictEqual(L.convertUnit(1, 'ft', 'm'), 0.3048);
near(L.convertUnit(1, 'mi', 'ft'), 5280, 'mile in feet');
// mass
assert.strictEqual(L.convertUnit(1, 'kg', 'g'), 1000);
assert.strictEqual(L.convertUnit(1, 't', 'kg'), 1000);
assert.strictEqual(L.convertUnit(1, 'lb', 'g'), 453.59237);
assert.strictEqual(L.convertUnit(16, 'oz', 'lb'), 1);
near(L.convertUnit(1, 'oz', 'g'), 28.349523125, 'oz in grams');
// time
assert.strictEqual(L.convertUnit(1, 'min', 's'), 60);
assert.strictEqual(L.convertUnit(1, 'h', 'min'), 60);
assert.strictEqual(L.convertUnit(1, 'day', 'h'), 24);
assert.strictEqual(L.convertUnit(1, 'day', 's'), 86400);
assert.strictEqual(L.convertUnit(1, 'year', 'day'), 365.25);
assert.strictEqual(L.convertUnit(1, 'year', 's'), 31557600);
// volume
assert.strictEqual(L.convertUnit(1, 'm3', 'L'), 1000);
assert.strictEqual(L.convertUnit(1, 'L', 'mL'), 1000);
assert.strictEqual(L.convertUnit(1, 'gal', 'L'), 3.785411784);
assert.strictEqual(L.convertUnit(1, 'm3', 'gal'), 1000 / 3.785411784);
// area
assert.strictEqual(L.convertUnit(1, 'km2', 'm2'), 1e6);
assert.strictEqual(L.convertUnit(1, 'ha', 'm2'), 1e4);
assert.strictEqual(L.convertUnit(1, 'mi2', 'm2'), 2589988.110336);
assert.strictEqual(L.convertUnit(1, 'acre', 'm2'), 4046.8564224);
near(L.convertUnit(640, 'acre', 'mi2'), 1, '640 acres = 1 mi²');
// speed
near(L.convertUnit(1, 'kmh', 'ms'), 1 / 3.6, '1 km/h in m/s');
near(L.convertUnit(36, 'kmh', 'ms'), 10, '36 km/h in m/s');
assert.strictEqual(L.convertUnit(1, 'mph', 'ms'), 1609.344 / 3600);
assert.strictEqual(L.convertUnit(1, 'kn', 'ms'), 1852 / 3600);
near(L.convertUnit(1, 'kn', 'kmh'), 1.852, 'knot in km/h');
// cross-dimension / invalid
assert.ok(isNaN(L.convertUnit(1, 'km', 'kg')));
assert.ok(isNaN(L.convertUnit(1, 'km', 'nope')));
assert.ok(isNaN(L.convertUnit(NaN, 'km', 'm')));
assert.ok(isNaN(L.convertUnit(null, 'km', 'm')));

// round trips across every unit in every dimension
Object.keys(L.DIMENSIONS).forEach((dim) => {
  const units = L.DIMENSIONS[dim].units;
  units.forEach((from) => {
    units.forEach((to) => {
      const there = L.convertUnit(12.345, from, to);
      const back = L.convertUnit(there, to, from);
      near(back, 12.345, dim + ' round trip ' + from + '→' + to + '→' + from, 1e-9);
    });
  });
});
console.log('ok units: registry, exact factors, all conversions + round trips');

/* ---------- item dimension / canonical unit resolution ---------- */
const mag = {};
D.magnitude.forEach((q) => { mag[q.id] = q; });
assert.strictEqual(mag['mag-01'].dimension, 'length');
assert.strictEqual(mag['mag-24'].dimension, 'volume');
assert.strictEqual(mag['mag-02'].dimension, undefined);

const expectedDims = {
  'mag-01': ['length', 'km'], 'mag-02': [null, null], 'mag-03': ['volume', 'L'],
  'mag-04': ['length', 'm'], 'mag-05': [null, null], 'mag-06': ['length', 'km'],
  'mag-07': ['time', 's'], 'mag-08': [null, null], 'mag-09': ['speed', 'kmh'],
  'mag-10': ['volume', 'L'], 'mag-11': [null, null], 'mag-12': ['length', 'm'],
  'mag-13': ['length', 'km'], 'mag-14': ['speed', 'ms'], 'mag-15': ['mass', 'kg'],
  'mag-16': ['area', 'km2'], 'mag-17': ['time', 's'], 'mag-18': ['length', 'km'],
  'mag-19': [null, null], 'mag-20': ['length', 'km'], 'mag-21': ['length', 'km'],
  'mag-22': ['time', 'min'], 'mag-23': ['mass', 'g'], 'mag-24': ['volume', 'L']
};
Object.keys(expectedDims).forEach((id) => {
  const item = mag[id];
  const exp = expectedDims[id];
  assert.strictEqual(L.itemDimension(item), exp[0], id + ' dimension');
  assert.strictEqual(L.itemBaseUnit(item), exp[1], id + ' canonical unit');
  const units = L.unitsForItem(item);
  if (exp[0]) {
    assert.ok(units.length >= 4, id + ' has selectable units');
    assert.ok(units.indexOf(exp[1]) !== -1, id + ' canonical unit selectable');
  } else {
    assert.deepStrictEqual(units, [], id + ' count has no unit selector');
  }
});
// unit-text inference works even without the runtime dimension field
const legacyInfer = [
  [{ unit: { en: 'km', es: 'km' } }, 'length', 'km'],
  [{ unit: { en: 'litres', es: 'litros' } }, 'volume', 'L'],
  [{ unit: { en: 'm', es: 'm' } }, 'length', 'm'],
  [{ unit: { en: 's', es: 's' } }, 'time', 's'],
  [{ unit: { en: 'km/h', es: 'km/h' } }, 'speed', 'kmh'],
  [{ unit: { en: 'min', es: 'min' } }, 'time', 'min'],
  [{ unit: { en: 'g', es: 'g' } }, 'mass', 'g'],
  [{ unit: { en: 'kg', es: 'kg' } }, 'mass', 'kg'],
  [{ unit: { en: 'm²', es: 'm²' } }, 'area', 'm2'],
  [{ unit: { en: 'km²', es: 'km²' } }, 'area', 'km2'],
  [{ unit: { en: 'beats', es: 'latidos' } }, null, null],
  [{ unit: { en: 'people', es: 'habitantes' } }, null, null],
  [{ unit: { en: 'neurons', es: 'neuronas' } }, null, null],
  [{ unit: { en: 'Earths', es: 'Tierras' } }, null, null],
  [{ unit: { en: 'member states', es: 'Estados miembros' } }, null, null]
];
legacyInfer.forEach(([item, dim, base]) => {
  assert.strictEqual(L.itemDimension(item), dim, JSON.stringify(item.unit) + ' dimension');
  assert.strictEqual(L.itemBaseUnit(item), base, JSON.stringify(item.unit) + ' base unit');
});
// allowedUnits narrows the selector
assert.deepStrictEqual(L.unitsForItem({ dimension: 'length', allowedUnits: ['mi', 'km'] }), ['km', 'mi']);
assert.deepStrictEqual(L.unitsForItem({ dimension: 'length', allowedUnits: ['bogus'] }), ['mm', 'cm', 'm', 'km', 'mi', 'ft']);
// convertToItemUnit
assert.strictEqual(L.convertToItemUnit(2, 'mi', mag['mag-01']), 2 * 1.609344, 'mi → km item');
assert.strictEqual(L.convertToItemUnit(500, 'mL', mag['mag-03']), 0.5, 'mL → L item');
assert.strictEqual(L.convertToItemUnit(5, null, mag['mag-03']), 5, 'null unit = canonical');
assert.strictEqual(L.convertToItemUnit(5, '', mag['mag-03']), 5, 'empty unit = canonical');
assert.strictEqual(L.convertToItemUnit(5, null, mag['mag-02']), 5, 'count item unchanged');
assert.ok(isNaN(L.convertToItemUnit(5, 'km', mag['mag-03'])), 'cross-dimension conversion rejected');
console.log('ok item unit resolution: existing + new bank items, counts return no units');

/* ---------- resolveMagnitudeGuess ---------- */
const kmItem = mag['mag-06']; // 505 km
let r = L.resolveMagnitudeGuess('505,000', 'm', kmItem, 'en');
assert.strictEqual(r.ok, true);
assert.strictEqual(r.value, 505);
assert.strictEqual(r.entered, 505000);
assert.strictEqual(r.unitId, 'm');
assert.strictEqual(r.raw, '505,000');
assert.strictEqual(L.magPoints(r.value, kmItem.answer), 5);

// equivalent input in another unit scores identically
const rM = L.resolveMagnitudeGuess('2,000', 'm', { dimension: 'length', answer: 2, unit: { en: 'km', es: 'km' } }, 'en');
const rKm = L.resolveMagnitudeGuess('2', 'km', { dimension: 'length', answer: 2, unit: { en: 'km', es: 'km' } }, 'en');
assert.strictEqual(rM.value, 2);
assert.strictEqual(rKm.value, 2);
assert.strictEqual(L.magPoints(rM.value, 2), L.magPoints(rKm.value, 2), '2,000 m ≡ 2 km');
r = L.resolveMagnitudeGuess('314 mi', null, kmItem, 'en');
assert.strictEqual(r.ok, false, 'unit text inside raw is not a suffix multiplier');
r = L.resolveMagnitudeGuess('2.5 × 10^2', 'mi', kmItem, 'en');
assert.strictEqual(r.ok, true);
near(r.value, 402.336, '250 mi in km');
r = L.resolveMagnitudeGuess('500k', 'm', kmItem, 'en');
assert.strictEqual(r.value, 500, '500k m = 500 km');
r = L.resolveMagnitudeGuess('0.5 mil millones', null, kmItem, 'es');
assert.strictEqual(r.value, 5e8, 'suffix parse with default canonical unit');
r = L.resolveMagnitudeGuess('42', 'bogus', kmItem, 'en');
assert.strictEqual(r.ok, true);
assert.strictEqual(r.unitId, 'km', 'invalid unit id falls back to canonical');
assert.strictEqual(r.value, 42);

// rejection of invalid / non-positive estimates
['', 'abc', '1/0', '12abc', null, undefined].forEach((bad) => {
  const rr = L.resolveMagnitudeGuess(bad, 'km', kmItem, 'en');
  assert.strictEqual(rr.ok, false, 'reject ' + JSON.stringify(bad));
  assert.strictEqual(rr.error, 'formErrMag');
});
['0', '-5', '-0.5'].forEach((bad) => {
  const rr = L.resolveMagnitudeGuess(bad, 'km', kmItem, 'en');
  assert.strictEqual(rr.ok, false, 'reject non-positive ' + bad);
  assert.strictEqual(rr.error, 'formErrMagRange');
});
assert.strictEqual(L.resolveMagnitudeGuess('-1', 'km', kmItem, 'en').ok, false);

// count-like item: no unit conversion, unchanged entry behaviour
r = L.resolveMagnitudeGuess('100k', null, mag['mag-02'], 'en');
assert.strictEqual(r.ok, true);
assert.strictEqual(r.value, 100000);
assert.strictEqual(r.entered, 100000);
assert.strictEqual(r.unitId, null);
r = L.resolveMagnitudeGuess('49 millones', 'km', mag['mag-05'], 'es');
assert.strictEqual(r.ok, true);
assert.strictEqual(r.value, 49000000, 'count ignores stray unit id');
assert.strictEqual(r.unitId, null);
console.log('ok resolveMagnitudeGuess: conversion persistence, scoring equivalence, validation');

/* ---------- bank/validator consistency for dimensioned items ---------- */
const strict = validator.validateBankDir(path.join(ROOT, 'content', 'bank'), { strict: true });
assert.strictEqual(strict.ok, true, 'bank passes strict validation: ' + strict.errors.join('; '));
assert.ok(bank.items.some((it) => it.dimension), 'bank has dimensioned estimates');
bank.items.forEach((item) => {
  if (item.dimension) {
    assert.ok(L.DIMENSIONS[item.dimension], item.id + ' dimension enum valid');
    assert.ok(L.itemBaseUnit(item), item.id + ' canonical unit resolves');
    assert.ok(L.unitsForItem(item).indexOf(L.itemBaseUnit(item)) !== -1, item.id + ' canonical unit is selectable');
    const errs = [], warns = [];
    validator.validateItem('magnitude', item, errs, warns);
    assert.deepStrictEqual(errs, [], item.id + ' validates');
    assert.deepStrictEqual(warns, [], item.id + ' has no dimension warnings');
  }
});
// every bank estimate whose unit is convertible must carry a dimension (strict-clean bank)
bank.items.forEach((item) => {
  const inferred = L.itemDimension({ unit: item.unit });
  if (inferred) assert.strictEqual(item.dimension, inferred, item.id + ' declares inferred dimension');
});
console.log('ok bank dimension metadata matches registry and passes strict validation');

/* ---------- app wiring sanity ---------- */
const appSrc = require('fs').readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
assert.ok(appSrc.includes("id=\"' + prefix + '-unit\"") && appSrc.includes("var prefix = kind === 'numeric' ? 'num' : 'mag'"), 'app renders unit selector for estimates and numeric questions');
assert.ok(appSrc.includes('mag-equiv') && appSrc.includes('-equiv'), 'app renders equivalent hint');
assert.ok(appSrc.includes('resolveMagnitudeGuess'), 'app uses resolveMagnitudeGuess');
const I18N = require(path.join(ROOT, 'public', 'i18n.js'));
['unitAria', 'magEquiv', 'formErrMag', 'formErrMagRange'].forEach((k) => {
  assert.ok(I18N.en[k] && I18N.es[k], 'i18n key present EN/ES: ' + k);
});
console.log('ok app wiring + i18n keys');
assert.strictEqual(L.formatNumber(1234.567, 'en'), '1,234.57');
assert.strictEqual(L.formatNumber(0.0015, 'en'), '0.0015', 'tiny values do not round to 0');

console.log('UNITS-TESTS-OK');
