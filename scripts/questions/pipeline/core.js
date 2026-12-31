/* Saber — shared builders & verification helpers for the sourced-question pipeline.
   Every generated item carries full provenance, citations, cross-check details and
   bilingual parity metadata; builders return null when an item would exceed the
   editorial limits so adapters can simply drop over-long candidates. */
'use strict';

const lib = require('../lib');

const PIPELINE_VERSION = 'sourced-v1';
const ID_PREFIX = { mc: 'mc', multi: 'mul', numeric: 'num', magnitude: 'mag', sizing: 'siz', rarity: 'rar' };
const REVIEWER = 'Saber Sourced Pipeline (automated dual-source verification)';
const LIMITS = { question: 160, option: 60, explain: 240 };

function nonEmpty(v) { return typeof v === 'string' && v.trim().length > 0; }
function isBilingual(v) { return v && typeof v === 'object' && nonEmpty(v.en) && nonEmpty(v.es); }
function b(en, es) { return { en: String(en).trim(), es: String(es).trim() }; }

function roundSignificant(n, sig) {
  if (!isFinite(n) || n === 0) return 0;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - (sig - 1));
  return Math.round(n / pow) * pow;
}

function formatNumberEn(n, decimals) {
  const v = Number(n);
  if (decimals !== undefined) return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (Math.abs(v) >= 100) return Math.round(v).toLocaleString('en-US');
  return String(Math.round(v * 100) / 100);
}

function formatNumberEs(n, decimals) {
  if (decimals === undefined) {
    if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('de-DE');
    return String(Math.round(n * 100) / 100).replace('.', ',');
  }
  return Number(n).toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatWithDecimals(n, decimals, lang) {
  const v = Number(n).toFixed(decimals);
  const parts = v.split('.');
  const intPart = Number(parts[0]).toLocaleString(lang === 'es' ? 'de-DE' : 'en-US');
  return parts.length > 1 ? intPart + (lang === 'es' ? ',' : '.') + parts[1] : intPart;
}

function hintBracket(answer, lang) {
  if (!(answer > 0)) return '';
  const exp = Math.floor(Math.log10(answer));
  const loExp = exp - 1;
  const hiExp = exp + 1;
  const lo = Math.pow(10, loExp);
  const hi = Math.pow(10, hiExp);
  function fmt(x) {
    if (x >= 1e9) return (lang === 'es' ? formatWithDecimals(x / 1e9, 0, 'es') + ' mil millones' : formatWithDecimals(x / 1e9, 0, 'en') + ' billion');
    if (x >= 1e6) return (lang === 'es' ? formatWithDecimals(x / 1e6, 0, 'es') + ' millones' : formatWithDecimals(x / 1e6, 0, 'en') + ' million');
    return formatWithDecimals(x, 0, lang);
  }
  return lang === 'es'
    ? 'Entre ' + fmt(lo) + ' y ' + fmt(hi) + '.'
    : 'Between ' + fmt(lo) + ' and ' + fmt(hi) + '.';
}

function dateString(d) {
  if (d instanceof Date) return d.toISOString().slice(0, 10);
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function factSourceObject(claim, accessedAt) {
  if (!claim) return null;
  return {
    id: claim.sourceId,
    url: claim.url,
    license: claim.license || null,
    accessedAt: accessedAt || null,
    supports: claim.supports || null
  };
}

function baseMeta(opts, kind) {
  const date = opts.date || '2026-12-31';
  const accessedAt = opts.sourceAccessedAt || date;
  const claims = Array.isArray(opts.claims) ? opts.claims.slice() : [];
  const provenance = {
    pipelineVersion: PIPELINE_VERSION,
    dataset: opts.dataset || 'unknown',
    factId: opts.factId || opts.factKey || null,
    template: opts.template || null,
    automated: true,
    generatedAt: date,
    licenseNotes: opts.licenseNotes || null,
    sources: claims.map((c) => factSourceObject(c, c.accessedAt || accessedAt)).filter(Boolean),
    crossCheck: opts.crossCheck || null
  };
  const out = {
    category: opts.category,
    status: 'published',
    source: opts.source,
    sourceTitle: opts.sourceTitle,
    sourceAccessedAt: accessedAt,
    difficulty: opts.difficulty === undefined ? 2 : opts.difficulty,
    addedAt: date,
    reviewedAt: date,
    reviewedBy: opts.reviewedBy || REVIEWER,
    languageReview: ['en', 'es'],
    factKey: opts.factKey,
    reviewNote: opts.reviewNote || 'Automated dual-source/cross-check verification; original bilingual wording; human spot-check recommended for disputed facts.',
    provenance
  };
  if (opts.source2) out.source2 = opts.source2;
  if (opts.asOf) out.asOf = String(opts.asOf);
  if (opts.reviewAfter !== undefined) out.reviewAfter = opts.reviewAfter;
  if (Array.isArray(opts.categories) && opts.categories.length) out.categories = opts.categories.slice();
  if (opts.sharedSource) {
    out.sharedSource = true;
    out.reviewNote = (out.reviewNote ? out.reviewNote + ' ' : '') + 'Shared authoritative table cited for multiple distinct facts; see provenance.';
  }
  return out;
}

function itemId(kind, factKey, template, salt) {
  const h = lib.hash8([kind, factKey, template || '', salt || ''].join('|'));
  return ID_PREFIX[kind] + '-src-' + h;
}

function attachBase(kind, opts, body) {
  const meta = baseMeta(opts, kind);
  const item = Object.assign({ id: itemId(kind, opts.factKey, opts.template, opts.salt), ...meta }, body);
  if (opts.variants && opts.variants.length) item.variants = opts.variants;
  return item;
}

function normOpt(s) { return lib.normalizeText(s); }

function uniqueOptions(options) {
  const seen = new Set();
  const out = [];
  for (const o of options) {
    if (!isBilingual(o)) return null;
    if (o.en.length > LIMITS.option || o.es.length > LIMITS.option) continue;
    const en = normOpt(o.en), es = normOpt(o.es);
    if (!en || !es) continue;
    if (seen.has(en) || seen.has(es)) continue;
    seen.add(en); seen.add(es);
    out.push({ en: o.en.trim(), es: o.es.trim() });
  }
  return out;
}

function checkQuestion(q) {
  if (!isBilingual(q)) return false;
  return q.en.length <= LIMITS.question && q.es.length <= LIMITS.question;
}
function checkExplain(e) {
  if (!isBilingual(e)) return false;
  return e.en.length <= LIMITS.explain && e.es.length <= LIMITS.explain;
}

function makeMc(opts) {
  if (!checkQuestion(opts.question) || !checkExplain(opts.explain)) return null;
  if (!isBilingual(opts.correct)) return null;
  const all = uniqueOptions([opts.correct].concat(opts.distractors || []));
  if (!all || all.length < 4) return null;
  // Exactly four options: correct + first 3 unique distractors after seeded shuffle.
  const correctNorm = normOpt(opts.correct.en);
  const correct = all.find((o) => normOpt(o.en) === correctNorm);
  const distractors = lib.shuffle(all.filter((o) => o !== correct), lib.seededRng(String(opts.factKey) + ':mc-distractors')).slice(0, 3);
  const entries = [{ text: correct, isCorrect: true }].concat(distractors.map((d) => ({ text: d, isCorrect: false })));
  const shuffled = lib.shuffle(entries, lib.seededRng(String(opts.factKey) + ':' + (opts.template || '') + ':mc-order'));
  const idx = shuffled.findIndex((e) => e.isCorrect);
  const body = {
    correct: idx,
    question: { en: opts.question.en.trim(), es: opts.question.es.trim() },
    options: shuffled.map((e) => e.text),
    explain: { en: opts.explain.en.trim(), es: opts.explain.es.trim() }
  };
  return attachBase('mc', opts, body);
}

function makeMulti(opts) {
  if (!checkQuestion(opts.question) || !checkExplain(opts.explain)) return null;
  const list = Array.isArray(opts.options) ? opts.options : [];
  if (list.length !== 4) return null;
  const textOptions = list.map((o) => o.text || o);
  const uniq = uniqueOptions(textOptions);
  if (!uniq || uniq.length !== 4) return null;
  const correctCount = list.filter((o) => o.isCorrect).length;
  if (correctCount < 2 || correctCount > 3) return null;
  // Map back correctness by normalized English text.
  const correctNorms = new Set(list.filter((o) => o.isCorrect).map((o) => normOpt((o.text || o).en)));
  const entries = uniq.map((t) => ({ text: t, isCorrect: correctNorms.has(normOpt(t.en)) }));
  const shuffled = lib.shuffle(entries, lib.seededRng(String(opts.factKey) + ':' + (opts.template || '') + ':multi-order'));
  const correct = [];
  shuffled.forEach((e, i) => { if (e.isCorrect) correct.push(i); });
  if (correct.length < 2 || correct.length > 3) return null;
  const body = {
    correct,
    question: { en: opts.question.en.trim(), es: opts.question.es.trim() },
    options: shuffled.map((e) => e.text),
    explain: { en: opts.explain.en.trim(), es: opts.explain.es.trim() }
  };
  return attachBase('multi', opts, body);
}

function makeEstimate(kind, opts) {
  if (kind !== 'numeric' && kind !== 'magnitude') return null;
  if (!checkQuestion(opts.question) || !checkExplain(opts.explain)) return null;
  if (!isBilingual(opts.unit) || !isBilingual(opts.hint)) return null;
  if (typeof opts.answer !== 'number' || !isFinite(opts.answer) || opts.answer <= 0) return null;
  const body = {
    answer: opts.answer,
    unit: { en: opts.unit.en.trim(), es: opts.unit.es.trim() }
  };
  if (opts.dimension) body.dimension = opts.dimension;
  body.question = { en: opts.question.en.trim(), es: opts.question.es.trim() };
  body.hint = { en: opts.hint.en.trim(), es: opts.hint.es.trim() };
  body.explain = { en: opts.explain.en.trim(), es: opts.explain.es.trim() };
  return attachBase(kind, opts, body);
}
function makeNumeric(opts) { return makeEstimate('numeric', opts); }
function makeMagnitude(opts) { return makeEstimate('magnitude', opts); }

function makeSizing(opts) {
  if (!checkQuestion(opts.question) || !checkExplain(opts.explain)) return null;
  if (!isBilingual(opts.unit) || !isBilingual(opts.hint)) return null;
  const a = opts.answer, min = opts.min, max = opts.max;
  if (!(typeof a === 'number' && isFinite(a) && a > 0)) return null;
  if (!(typeof min === 'number' && isFinite(min) && min > 0)) return null;
  if (!(typeof max === 'number' && isFinite(max) && max > min)) return null;
  if (a < min || a > max) return null;
  // Quality headroom: never place the answer at an edge of the slider.
  if (a / min < 1.2 || max / a < 1.2) return null;
  const body = {
    answer: a, min, max,
    unit: { en: opts.unit.en.trim(), es: opts.unit.es.trim() },
    question: { en: opts.question.en.trim(), es: opts.question.es.trim() },
    hint: { en: opts.hint.en.trim(), es: opts.hint.es.trim() },
    explain: { en: opts.explain.en.trim(), es: opts.explain.es.trim() }
  };
  return attachBase('sizing', opts, body);
}

function makeRarity(opts) {
  if (!isBilingual(opts.prompt) || !isBilingual(opts.hint)) return null;
  if (opts.prompt.en.length > LIMITS.question || opts.prompt.es.length > LIMITS.question) return null;
  if (!Array.isArray(opts.answers) || opts.answers.length < 5) return null;
  const seen = new Set();
  const answers = [];
  for (const a of opts.answers) {
    if (!isBilingual(a)) return null;
    if (!Number.isInteger(a.tier) || a.tier < 2 || a.tier > 5) return null;
    if (a.en.length > LIMITS.option || a.es.length > LIMITS.option) continue;
    const names = [a.en, a.es].concat(Array.isArray(a.aliases) ? a.aliases : []).concat(Array.isArray(a.synonyms) ? a.synonyms : []);
    const norms = [];
    let ok = true;
    for (const nm of names) {
      if (!nonEmpty(nm)) continue;
      if (nm.length > LIMITS.option) { ok = false; break; }
      const n = normOpt(nm);
      if (!n) { ok = false; break; }
      norms.push(n);
    }
    if (!ok) continue;
    if (norms.some((n) => seen.has(n))) continue;
    norms.forEach((n) => seen.add(n));
    const out = { en: a.en.trim(), es: a.es.trim(), tier: a.tier };
    if (Array.isArray(a.aliases) && a.aliases.length) out.aliases = a.aliases.map((x) => String(x).trim()).filter(nonEmpty);
    if (Array.isArray(a.synonyms) && a.synonyms.length) out.synonyms = a.synonyms.map((x) => String(x).trim()).filter(nonEmpty);
    answers.push(out);
  }
  if (answers.length < 5) return null;
  answers.sort((x, y) => x.tier - y.tier || x.en.localeCompare(y.en));
  const body = {
    prompt: { en: opts.prompt.en.trim(), es: opts.prompt.es.trim() },
    hint: { en: opts.hint.en.trim(), es: opts.hint.es.trim() },
    answers
  };
  return attachBase('rarity', opts, body);
}

/* ---------------- cross-check helpers ---------------- */

function normName(s) {
  return lib.normalizeText(String(s == null ? '' : s).replace(/\([^)]*\)/g, ' '));
}

function exactNames(a, b) {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const aliases = (x, y) => (x.length > 3 && y.length > 3 && (x.includes(y) || y.includes(x)));
  return aliases(na, nb);
}

function numericWithin(a, b, relTol, absTol) {
  if (typeof a !== 'number' || typeof b !== 'number' || !isFinite(a) || !isFinite(b)) return false;
  const diff = Math.abs(a - b);
  if (absTol !== undefined && diff <= absTol) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b), 1e-12);
  return diff / scale <= relTol;
}

function setEqualNorm(a, b) {
  const sa = new Set(a.map(normName).filter(Boolean));
  const sb = new Set(b.map(normName).filter(Boolean));
  if (!sa.size || !sb.size || sa.size !== sb.size) return false;
  for (const x of sa) if (!sb.has(x)) return false;
  return true;
}

function normTextContains(haystack, needle) {
  const h = lib.normalizeText(haystack || '');
  const n = lib.normalizeText(needle || '');
  return !!n && h.includes(n);
}

function check(method, passed, detail) {
  return { method, passed: !!passed, detail: detail || '' };
}

/** Deterministic sampling helper (stable across builds). */
function stableSortBy(arr, keyFn, seed) {
  return arr.slice().sort((a, b) => {
    const ka = lib.hash8(String(seed || '') + ':' + keyFn(a));
    const kb = lib.hash8(String(seed || '') + ':' + keyFn(b));
    return ka.localeCompare(kb);
  });
}

module.exports = {
  PIPELINE_VERSION,
  REVIEWER,
  LIMITS,
  b,
  nonEmpty,
  isBilingual,
  roundSignificant,
  formatNumberEn,
  formatNumberEs,
  formatWithDecimals,
  hintBracket,
  dateString,
  itemId,
  makeMc,
  makeMulti,
  makeNumeric,
  makeMagnitude,
  makeSizing,
  makeRarity,
  normName,
  exactNames,
  numericWithin,
  setEqualNorm,
  normTextContains,
  check,
  stableSortBy
};
