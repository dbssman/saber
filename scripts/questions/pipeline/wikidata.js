/* Helpers for Wikidata SPARQL results (CC0) and Wikipedia corroboration. */
'use strict';

function bindings(data) {
  if (!data || !data.results || !Array.isArray(data.results.bindings)) return [];
  return data.results.bindings.map((row) => {
    const out = {};
    for (const k of Object.keys(row)) out[k] = row[k] && row[k].value !== undefined ? String(row[k].value) : '';
    return out;
  });
}

function qid(uri) {
  const m = /\/entity\/(Q\d+)$/.exec(String(uri || ''));
  return m ? m[1] : null;
}

function wikiTitle(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const m = /\/wiki\/(.+)$/.exec(u.pathname);
    return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
  } catch (err) { return null; }
}

function wikiLang(url) {
  try { return new URL(url).hostname.split('.')[0]; } catch (err) { return 'en'; }
}

function extractFor(extracts, lang, title) {
  if (!extracts || !title) return '';
  return extracts[lang + ':' + title] || '';
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Wikipedia corroboration: require non-empty EN and ES extracts and that each
 * language extract mentions all required needles (normalized substring match).
 * claims: [{needle, lang}] OR enNeedles/esNeedles arrays.
 */
function corroborate(extracts, enTitle, esTitle, enNeedles, esNeedles) {
  const enText = extractFor(extracts, 'en', enTitle);
  const esText = extractFor(extracts, 'es', esTitle);
  if (!enTitle || !esTitle) return { passed: false, detail: 'missing EN/ES Wikipedia sitelink' };
  if (!enText || !esText) return { passed: false, detail: 'missing EN/ES Wikipedia extract' };
  const missing = [];
  for (const n of (enNeedles || [])) {
    if (!norm(enText).includes(norm(n))) missing.push('en:' + n);
  }
  for (const n of (esNeedles || [])) {
    if (!norm(esText).includes(norm(n))) missing.push('es:' + n);
  }
  return {
    passed: missing.length === 0,
    detail: missing.length ? 'Wikipedia extracts missing ' + missing.join(', ') : 'EN and ES Wikipedia extracts mention ' + (enNeedles || []).concat(esNeedles || []).join(' / ')
  };
}

module.exports = { bindings, qid, wikiTitle, wikiLang, extractFor, corroborate, norm };
