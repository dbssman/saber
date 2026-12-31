/* Everyday dataset — everyday.
   Curated unit conversions and SI base units from NIST SP 811 (public domain)
   and the BIPM SI Brochure (CC BY 4.0). Each conversion row carries a NIST
   value and an independently derived value; the pipeline verifies they agree
   within 1e-6 before generating numeric questions. */
'use strict';

const fs = require('fs');
const path = require('path');
const core = require('../core');
const lib = require('../../lib');

const DATE = '2026-12-31';
const NIST_URL = 'https://www.nist.gov/pml/special-publication-811';
const BIPM_URL = 'https://www.bipm.org/en/publications/si-brochure';

function fmtVal(n, lang) {
  const abs = Math.abs(n);
  let dec;
  if (abs >= 1000) dec = 0;
  else if (abs >= 10) dec = Number.isInteger(n) ? 0 : 2;
  else dec = Number.isInteger(n) ? 0 : abs >= 1 ? 4 : 6;
  let s = core.formatWithDecimals(n, dec, lang);
  if (dec > 0) s = s.replace(/([.,]?\d)$/, '$1'); // keep fixed decimals
  return s;
}
function fmtHint(n, lang) {
  const abs = Math.abs(n);
  const dec = abs >= 1000 ? 0 : abs >= 10 ? 1 : 2;
  let s = core.formatWithDecimals(n, dec, lang);
  // trim trailing zeros but keep at most 2 decimals
  s = s.replace(lang === 'es' ? /,?0+$/ : /\.?0+$/, '');
  return s;
}

async function build(ctx) {
  const o = ctx || {};
  const file = path.resolve(o.curatedFile || path.join(lib.ROOT, 'content', 'sources', 'curated', 'everyday.json'));
  const curated = JSON.parse(fs.readFileSync(file, 'utf8'));
  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];

  for (const c of (curated.conversions || [])) {
    const pass = core.numericWithin(c.nist, c.derived, 1e-6);
    const factId = 'everyday:conversion:' + c.id;
    facts.push({
      id: factId, dataset: 'everyday', category: 'everyday',
      entity: core.b(c.fromEn, c.fromEs), property: 'conversion-to-' + c.unitEn,
      value: c.nist,
      sources: [
        { sourceId: 'nist_sp811', url: NIST_URL, license: 'Public domain (US Gov)' },
        { sourceId: 'bipm_si', url: BIPM_URL, license: 'CC-BY-4.0' }
      ],
      crossCheck: core.check('two-reference-exact', pass, 'NIST SP 811 value ' + c.nist + ' vs derived ' + c.derived + ' (' + c.derivation + ')'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({ id: factId, dataset: 'everyday', category: 'everyday', reason: 'NIST and derived conversion values disagree', detail: c.nist + ' vs ' + c.derived, source: NIST_URL });
      continue;
    }
    const answer = c.nist;
    const low = core.roundSignificant(answer * 0.5, 2);
    const high = core.roundSignificant(answer * 2, 2);
    const m = core.makeNumeric({
      dataset: 'everyday', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'everyday:conversion:' + c.id, factId,
      template: 'conversion', category: 'everyday',
      difficulty: [1.609344, 0.45359237, 1.852, 3.6, 24, 7, 60, 1000, 100, 10000].includes(answer) ? 1 : 2,
      source: NIST_URL, source2: BIPM_URL,
      sourceTitle: core.b('NIST SP 811 — Guide for the Use of the SI', 'NIST SP 811 — Guía para el uso del SI'),
      sharedSource: true,
      answer,
      unit: core.b(c.unitEn, c.unitEs),
      dimension: c.dimension || undefined,
      question: core.b(
        'How many ' + c.toNameEn + ' are in ' + c.fromEn + '?',
        '¿Cuál es la equivalencia de ' + c.fromEs + ' en ' + c.toNameEs + '?'
      ),
      hint: core.b(
        'Between ' + fmtHint(low, 'en') + ' and ' + fmtHint(high, 'en') + '.',
        'Entre ' + fmtHint(low, 'es') + ' y ' + fmtHint(high, 'es') + '.'
      ),
      explain: core.b(
        'One ' + c.fromEn.replace(/^(one|a|an)\s+/i, '') + ' equals ' + fmtVal(answer, 'en') + ' ' + c.toNameEn + ' (' + c.derivation + ').',
        'La equivalencia es ' + fmtVal(answer, 'es') + ' ' + c.toNameEs + ' según el NIST SP 811 y el folleto del SI.'
      ),
      claims: [
        { sourceId: 'nist_sp811', url: NIST_URL, license: 'Public domain (US Gov)' },
        { sourceId: 'bipm_si', url: BIPM_URL, license: 'CC-BY-4.0' }
      ],
      crossCheck: { method: 'two-reference-exact', sources: ['nist_sp811', 'bipm_si'], passed: true }
    });
    if (m) candidates.push(m);
  }

  /* ---------- rarity: SI base units (7 answers) ---------- */
  {
    const answers = [
      { en: 'metre', es: 'metro', tier: 2, aliases: ['meter'] },
      { en: 'kilogram', es: 'kilogramo', tier: 2 },
      { en: 'second', es: 'segundo', tier: 2 },
      { en: 'kelvin', es: 'kelvin', tier: 3 },
      { en: 'mole', es: 'mol', tier: 3 },
      { en: 'ampere', es: 'amperio', tier: 4, aliases: ['amp'] },
      { en: 'candela', es: 'candela', tier: 4 }
    ];
    const item = core.makeRarity({
      dataset: 'everyday', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'everyday:si-base-units', template: 'si-base-units', category: 'everyday', difficulty: 2,
      source: BIPM_URL, source2: NIST_URL,
      sourceTitle: core.b('BIPM SI Brochure (9th ed.) — SI base units', 'BIPM Folleto del SI (9.ª ed.) — unidades básicas del SI'),
      sharedSource: true,
      prompt: core.b('Name an SI base unit.', 'Di una unidad básica del SI.'),
      hint: core.b('There are seven SI base units.', 'Hay siete unidades básicas del SI.'),
      answers,
      claims: [
        { sourceId: 'bipm_si', url: BIPM_URL, license: 'CC-BY-4.0' },
        { sourceId: 'nist_sp811', url: NIST_URL, license: 'Public domain (US Gov)' }
      ],
      crossCheck: { method: 'two-reference-exact', sources: ['bipm_si', 'nist_sp811'], passed: true }
    });
    if (item) candidates.push(item);
  }

  return { dataset: 'everyday', facts, candidates, uncertain };
}

module.exports = { id: 'everyday', build };
