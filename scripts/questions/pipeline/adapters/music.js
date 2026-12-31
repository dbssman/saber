/* Music dataset — music.
   Sources: Wikidata (CC0 musical works with composer, EN/ES labels, sitelinks)
   + Wikipedia EN/ES extracts (CC BY-SA 4.0) corroborating the composer in both
   languages. Generates composer MC, composer multi and composer-work rarity. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

function anyNeedle(text, needles) {
  const h = lib.normalizeText(text);
  return needles.some((n) => {
    const needle = lib.normalizeText(n);
    return needle && h.includes(needle);
  });
}
function nameNeedles(name) {
  const out = [name];
  const parts = String(name || '').trim().split(/\s+/);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last.length >= 4) out.push(last);
  }
  return out;
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const q = `SELECT ?composer ?composerEn ?composerEs ?work ?workEn ?workEs ?wsl ?enwiki ?eswiki WHERE {
    ?work wdt:P86 ?composer; wdt:P31/wdt:P279* wd:Q2188189; wikibase:sitelinks ?wsl.
    FILTER(?wsl > 30)
    ?composer rdfs:label ?composerEn. FILTER(lang(?composerEn)="en")
    ?composer rdfs:label ?composerEs. FILTER(lang(?composerEs)="es")
    ?work rdfs:label ?workEn. FILTER(lang(?workEn)="en")
    ?work rdfs:label ?workEs. FILTER(lang(?workEs)="es")
    OPTIONAL { ?enwiki schema:about ?work; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?work; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY DESC(?wsl) LIMIT 300`;
  const data = await fetch.wikidataQuery('music_works', q, snapOpts);
  const rows = wd.bindings(data);
  const byPair = new Map();
  const composersByWork = new Map();
  for (const r of rows) {
    const workQ = wd.qid(r.work);
    const composerQ = wd.qid(r.composer);
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    if (!workQ || !composerQ || !r.workEn || !r.workEs || !r.composerEn || !r.composerEs) continue;
    if (!enTitle || !esTitle) continue;
    if (lib.normalizeText(r.workEn) === lib.normalizeText(r.workEs) && r.workEn.length < 4) continue;
    const key = workQ + ':' + composerQ;
    if (!byPair.has(key)) {
      byPair.set(key, {
        workQ, composerQ, workEn: r.workEn.trim(), workEs: r.workEs.trim(),
        composerEn: r.composerEn.trim(), composerEs: r.composerEs.trim(),
        sl: Number(r.wsl) || 0, enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki
      });
    }
    const set = composersByWork.get(workQ) || new Set();
    set.add(composerQ);
    composersByWork.set(workQ, set);
  }
  // Only works with a single composer in the dataset (avoids ambiguous "Who composed X?").
  const ambiguousTitles = new Set();
  const titleCounts = new Map();
  for (const w of byPair.values()) {
    if ((composersByWork.get(w.workQ) || new Set()).size !== 1) continue;
    const k = lib.normalizeText(w.workEn) + '|' + lib.normalizeText(w.workEs);
    titleCounts.set(k, (titleCounts.get(k) || 0) + 1);
  }
  for (const [k, count] of titleCounts.entries()) if (count > 1) ambiguousTitles.add(k);

  const pre = Array.from(byPair.values()).filter((w) =>
    (composersByWork.get(w.workQ) || new Set()).size === 1 &&
    !ambiguousTitles.has(lib.normalizeText(w.workEn) + '|' + lib.normalizeText(w.workEs)) &&
    lib.normalizeText(w.composerEn) !== lib.normalizeText(w.workEn));

  const pageList = [];
  pre.forEach((w) => { pageList.push({ lang: 'en', title: w.enTitle }); pageList.push({ lang: 'es', title: w.esTitle }); });
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('music', pageList, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-music', snapOpts).data;
  }

  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const verified = [];
  for (const w of pre) {
    const enText = wd.extractFor(extracts, 'en', w.enTitle);
    const esText = wd.extractFor(extracts, 'es', w.esTitle);
    if (!enText || !esText) continue;
    const pass = anyNeedle(enText, nameNeedles(w.composerEn)) && anyNeedle(esText, nameNeedles(w.composerEs));
    const wdUrl = 'https://www.wikidata.org/wiki/' + w.workQ;
    const factId = 'music:' + w.workQ + ':' + w.composerQ + ':composer';
    facts.push({
      id: factId, dataset: 'music', category: 'music',
      entity: core.b(w.workEn, w.workEs), property: 'composer',
      value: core.b(w.composerEn, w.composerEs),
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: w.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: w.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-composer-mention', pass, pass ? 'EN/ES Wikipedia extracts mention ' + w.composerEn : 'composer not confirmed in both extracts'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({ id: factId, dataset: 'music', category: 'music', reason: 'composer not corroborated in both EN and ES Wikipedia extracts', detail: w.workEn + ' -> ' + w.composerEn, source: wdUrl });
      continue;
    }
    verified.push(Object.assign({}, w, { wdUrl }));
  }

  const composers = new Map();
  verified.forEach((w) => {
    if (!composers.has(w.composerQ)) composers.set(w.composerQ, { q: w.composerQ, en: w.composerEn, es: w.composerEs, works: [] });
    composers.get(w.composerQ).works.push(w);
  });

  function claims(w) {
    return [
      { sourceId: 'wikidata', url: w.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'wikipedia', url: w.enwiki, license: 'CC-BY-SA-4.0' },
      { sourceId: 'wikipedia', url: w.eswiki, license: 'CC-BY-SA-4.0' }
    ];
  }
  function meta(o2) {
    return Object.assign({ dataset: 'music', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }

  /* ---------- MC: who composed this work? ---------- */
  const composerPool = Array.from(composers.values());
  for (const w of verified) {
    const distractors = lib.shuffle(composerPool.filter((c) => c.q !== w.composerQ), lib.seededRng('music-mc:' + w.workQ + w.composerQ))
      .slice(0, 8).map((c) => core.b(c.en, c.es));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'music:' + w.workQ + ':' + w.composerQ + ':composer-mc', factId: 'music:' + w.workQ + ':' + w.composerQ + ':composer',
      template: 'composer-of-work', category: 'music', difficulty: w.sl >= 80 ? 1 : w.sl >= 50 ? 2 : 3,
      source: w.wdUrl, source2: w.enwiki,
      sourceTitle: core.b('Wikidata — ' + w.workEn + ' (composer)', 'Wikidata — ' + w.workEs + ' (compositor)'),
      question: core.b('Who composed ' + w.workEn + '?', '¿Quién compuso ' + w.workEs + '?'),
      variants: [core.b('Which composer wrote ' + w.workEn + '?', '¿Qué compositor escribió ' + w.workEs + '?')],
      correct: core.b(w.composerEn, w.composerEs),
      distractors,
      explain: core.b(
        w.composerEn + ' composed ' + w.workEn + '.',
        w.composerEs + ' compuso ' + w.workEs + '.'
      ),
      claims: claims(w),
      crossCheck: { method: 'wikipedia-en-es-composer-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: works by a composer (composers with >= 2 works) ---------- */
  for (const c of composerPool) {
    if (c.works.length < 2) continue;
    const others = verified.filter((w) => w.composerQ !== c.q);
    if (others.length < 2) continue;
    const picks = lib.shuffle(c.works, lib.seededRng('music-multi:' + c.q)).slice(0, 2);
    const wrong = lib.shuffle(others, lib.seededRng('music-multio:' + c.q)).slice(0, 2);
    const item = core.makeMulti(meta({
      factKey: 'multi:music:composer:' + c.q, template: 'works-by-composer', category: 'music', difficulty: 2,
      source: picks[0].wdUrl, source2: picks[0].enwiki,
      sourceTitle: core.b('Wikidata — ' + c.en + ': works', 'Wikidata — ' + c.es + ': obras'),
      question: core.b('Which of these works were composed by ' + c.en + '?', '¿Cuáles de estas obras fueron compuestas por ' + c.es + '?'),
      options: [
        { text: core.b(picks[0].workEn, picks[0].workEs), isCorrect: true },
        { text: core.b(picks[1].workEn, picks[1].workEs), isCorrect: true },
        { text: core.b(wrong[0].workEn, wrong[0].workEs), isCorrect: false },
        { text: core.b(wrong[1].workEn, wrong[1].workEs), isCorrect: false }
      ],
      explain: core.b(
        picks[0].workEn + ' and ' + picks[1].workEn + ' are by ' + c.en + '; the other works have different composers.',
        picks[0].workEs + ' y ' + picks[1].workEs + ' son de ' + c.es + '; las otras obras tienen otros compositores.'
      ),
      claims: claims(picks[0]),
      crossCheck: { method: 'wikipedia-en-es-composer-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: works by a prolific composer (>= 8 verified works) ---------- */
  const prolific = composerPool.filter((c) => c.works.length >= 8).sort((a, b) => b.works.length - a.works.length).slice(0, 12);
  for (const c of prolific) {
    const sorted = c.works.slice().sort((a, b) => b.sl - a.sl || a.workQ.localeCompare(b.workQ));
    const answers = sorted.slice(0, 40).map((w, i) => {
      const qpos = i / sorted.length;
      return { en: w.workEn, es: w.workEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:music:composer:' + c.q, template: 'works-by-composer-rarity', category: 'music', difficulty: 3,
      source: 'https://www.wikidata.org/wiki/' + c.q,
      sourceTitle: core.b('Wikidata — ' + c.en + ': works', 'Wikidata — ' + c.es + ': obras'),
      prompt: core.b('Name a work composed by ' + c.en + '.', 'Di una obra compuesta por ' + c.es + '.'),
      hint: core.b('There are ' + answers.length + ' works in this set.', 'Hay ' + answers.length + ' obras en este conjunto.'),
      answers,
      claims: c.works.slice(0, 3).map((w) => ({ sourceId: 'wikidata', url: w.wdUrl, license: 'CC0-1.0' })),
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'music', facts, candidates, uncertain };
}

module.exports = { id: 'music', build };
