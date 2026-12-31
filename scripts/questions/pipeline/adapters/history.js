/* History dataset — history.
   Sources: Wikidata (CC0 Nobel Prize laureates, years, EN/ES names, sitelinks)
   + Wikipedia EN/ES extracts (CC BY-SA 4.0) corroborating the prize in both
   languages. Covers Nobel Peace Prize and Nobel Prize in Literature. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';
const PRIZES = [
  { key: 'peace', q: 'Q35637', en: 'Nobel Peace Prize', es: 'Premio Nobel de la Paz', enAny: ['Nobel Peace Prize', 'Nobel Prize'], esAny: ['Nobel de la Paz', 'Premio Nobel de la Paz', 'Premio Nobel'], cat: 'history' },
  { key: 'literature', q: 'Q37922', en: 'Nobel Prize in Literature', es: 'Premio Nobel de Literatura', enAny: ['Nobel Prize in Literature', 'Nobel Prize for Literature'], esAny: ['Nobel de Literatura', 'Premio Nobel de Literatura'], cat: 'history' }
];

function anyPhrase(text, phrases) {
  const h = wd.norm(text);
  return phrases.some((p) => h.includes(wd.norm(p)));
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const allLaureates = {};
  const pageList = [];

  for (const prize of PRIZES) {
    const q = `SELECT ?item ?en ?es ?year ?sl ?enwiki ?eswiki WHERE {
      ?item p:P166 ?st. ?st ps:P166 wd:${prize.q}; pq:P585 ?d.
      BIND(YEAR(?d) AS ?year)
      ?item rdfs:label ?en. FILTER(lang(?en)="en")
      ?item rdfs:label ?es. FILTER(lang(?es)="es")
      OPTIONAL { ?item wikibase:sitelinks ?sl. }
      OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
      OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
    } ORDER BY ?year ?item`;
    const data = await fetch.wikidataQuery('history_' + prize.key, q, snapOpts);
    const rows = wd.bindings(data);
    const byItemYear = new Map();
    for (const r of rows) {
      const qid = wd.qid(r.item);
      const year = Number(r.year);
      if (!qid || !r.en || !r.es || !Number.isInteger(year) || year < 1901 || year > 2026) continue;
      const enTitle = wd.wikiTitle(r.enwiki);
      const esTitle = wd.wikiTitle(r.eswiki);
      if (!enTitle || !esTitle) continue;
      const key = qid + ':' + year;
      if (!byItemYear.has(key)) {
        byItemYear.set(key, {
          qid, year, nameEn: r.en.trim(), nameEs: r.es.trim(), sl: Number(r.sl) || 0,
          enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki
        });
      }
    }
    const list = Array.from(byItemYear.values());
    allLaureates[prize.key] = list;
    for (const l of list) {
      pageList.push({ lang: 'en', title: l.enTitle });
      pageList.push({ lang: 'es', title: l.esTitle });
    }
  }
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('history', pageList, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-history', snapOpts).data;
  }

  for (const prize of PRIZES) {
    const verified = [];
    for (const l of allLaureates[prize.key] || []) {
      const enText = wd.extractFor(extracts, 'en', l.enTitle);
      const esText = wd.extractFor(extracts, 'es', l.esTitle);
      if (!enText || !esText) continue;
      const enOk = anyPhrase(enText, prize.enAny);
      const esOk = anyPhrase(esText, prize.esAny);
      const pass = enOk && esOk;
      const wdUrl = 'https://www.wikidata.org/wiki/' + l.qid;
      const factId = 'history:' + prize.key + ':' + l.qid + ':' + l.year;
      facts.push({
        id: factId, dataset: 'history', category: 'history',
        entity: core.b(l.nameEn, l.nameEs), property: 'nobel-' + prize.key + '-year',
        value: l.year,
        sources: [
          { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
          { sourceId: 'wikipedia', url: l.enwiki, license: 'CC-BY-SA-4.0' },
          { sourceId: 'wikipedia', url: l.eswiki, license: 'CC-BY-SA-4.0' }
        ],
        crossCheck: core.check('wikipedia-en-es-prize-mention', pass, pass ? 'EN and ES Wikipedia extracts mention ' + prize.en : 'prize not confirmed in both Wikipedia extracts'),
        accessedAt
      });
      if (!pass) {
        uncertain.push({ id: factId, dataset: 'history', category: 'history', reason: prize.en + ' not corroborated in both EN and ES Wikipedia extracts', detail: l.nameEn + ' (' + l.year + ')', source: wdUrl });
        continue;
      }
      verified.push(Object.assign({}, l, { wdUrl, prize }));
    }
    verified.sort((a, b) => a.year - b.year || a.nameEn.localeCompare(b.nameEn));
    const byYear = new Map();
    verified.forEach((l) => {
      if (!byYear.has(l.year)) byYear.set(l.year, []);
      byYear.get(l.year).push(l);
    });
    const uniqueYear = verified.filter((l) => byYear.get(l.year).length === 1);

    function claims(l) {
      return [
        { sourceId: 'wikidata', url: l.wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: l.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: l.eswiki, license: 'CC-BY-SA-4.0' }
      ];
    }
    function meta(o2) {
      return Object.assign({ dataset: 'history', date: DATE, sourceAccessedAt: accessedAt }, o2);
    }
    const prizeShortEn = prize.key === 'peace' ? 'Nobel Peace Prize' : 'Nobel Prize in Literature';
    const prizeShortEs = prize.key === 'peace' ? 'Premio Nobel de la Paz' : 'Premio Nobel de Literatura';

    /* ---------- MC: laureate of a year (unique winner years only) ---------- */
    for (const l of uniqueYear) {
      const distractors = lib.shuffle(verified.filter((x) => x.year !== l.year && x.qid !== l.qid), lib.seededRng('hist-mc:' + prize.key + l.qid + l.year))
        .slice(0, 8).map((x) => core.b(x.nameEn, x.nameEs));
      if (distractors.length < 3) continue;
      const item = core.makeMc(meta({
        factKey: 'history:' + prize.key + ':' + l.qid + ':' + l.year + ':laureate-mc', factId: 'history:' + prize.key + ':' + l.qid + ':' + l.year,
        template: 'laureate-of-year', category: 'history', difficulty: l.year >= 1990 ? 3 : 2,
        source: l.wdUrl, source2: l.enwiki,
        sourceTitle: core.b('Wikidata — ' + l.nameEn + ' (' + prizeShortEn + ' ' + l.year + ')', 'Wikidata — ' + l.nameEs + ' (' + prizeShortEs + ' ' + l.year + ')'),
        question: core.b('Who won the ' + prizeShortEn + ' in ' + l.year + '?', '¿Quién ganó el ' + prizeShortEs + ' en ' + l.year + '?'),
        variants: [core.b('Which person or organisation received the ' + prizeShortEn + ' for ' + l.year + '?', '¿Qué persona u organización recibió el ' + prizeShortEs + ' en ' + l.year + '?')],
        correct: core.b(l.nameEn, l.nameEs),
        distractors,
        explain: core.b(
          l.nameEn + ' received the ' + prizeShortEn + ' in ' + l.year + '.',
          l.nameEs + ' recibió el ' + prizeShortEs + ' en ' + l.year + '.'
        ),
        claims: claims(l),
        crossCheck: { method: 'wikipedia-en-es-prize-mention', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }

    /* ---------- MC: year of award ---------- */
    for (const l of verified) {
      const otherYears = Array.from(new Set(verified.filter((x) => x.year !== l.year).map((x) => x.year)));
      const nearby = lib.shuffle(otherYears, lib.seededRng('hist-yr:' + prize.key + l.qid + l.year))
        .sort((a, b) => Math.abs(a - l.year) - Math.abs(b - l.year)).slice(0, 8);
      if (nearby.length < 3) continue;
      const item = core.makeMc(meta({
        factKey: 'history:' + prize.key + ':' + l.qid + ':' + l.year + ':year-mc', factId: 'history:' + prize.key + ':' + l.qid + ':' + l.year,
        template: 'laureate-year-mc', category: 'history', difficulty: 2,
        source: l.wdUrl, source2: l.enwiki,
        sourceTitle: core.b('Wikidata — ' + l.nameEn + ' (' + prizeShortEn + ' year)', 'Wikidata — ' + l.nameEs + ' (año del ' + prizeShortEs + ')'),
        question: core.b('In which year did ' + l.nameEn + ' win the ' + prizeShortEn + '?', '¿En qué año ganó ' + l.nameEs + ' el ' + prizeShortEs + '?'),
        correct: core.b(String(l.year), String(l.year)),
        distractors: nearby.map((y) => core.b(String(y), String(y))),
        explain: core.b(
          l.nameEn + ' won the ' + prizeShortEn + ' in ' + l.year + '.',
          l.nameEs + ' ganó el ' + prizeShortEs + ' en ' + l.year + '.'
        ),
        claims: claims(l),
        crossCheck: { method: 'wikipedia-en-es-prize-mention', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }

    /* ---------- numeric: year of award ---------- */
    if (prize.key === 'peace') {
      for (const l of verified) {
        const low = Math.max(1901, l.year - 4), high = Math.min(2026, l.year + 4);
        const item = core.makeNumeric(meta({
          factKey: 'numeric:history:' + prize.key + ':' + l.qid + ':' + l.year, factId: 'history:' + prize.key + ':' + l.qid + ':' + l.year,
          template: 'laureate-year-numeric', category: 'history', difficulty: 3,
          source: l.eswiki, source2: l.wdUrl,
          sourceTitle: core.b('Wikipedia (ES) — ' + l.nameEs, 'Wikipedia (ES) — ' + l.nameEs),
          answer: l.year, unit: core.b('award year', 'año del premio'),
          question: core.b(prizeShortEn + ' award year for ' + l.nameEn + '?', '¿Año del ' + prizeShortEs + ' para ' + l.nameEs + '?'),
          hint: core.b('Between ' + low + ' and ' + high + '.', 'Entre ' + low + ' y ' + high + '.'),
          explain: core.b(
            l.nameEn + ' received the ' + prizeShortEn + ' in ' + l.year + '.',
            l.nameEs + ' recibió el ' + prizeShortEs + ' en ' + l.year + '.'
          ),
          claims: claims(l),
          crossCheck: { method: 'wikipedia-en-es-prize-mention', sources: ['wikidata', 'wikipedia'], passed: true }
        }));
        if (item) candidates.push(item);
      }
    }

    /* ---------- multi: laureates in a decade ---------- */
    const decades = {};
    verified.forEach((l) => {
      const d = Math.floor(l.year / 10) * 10;
      (decades[d] = decades[d] || []).push(l);
    });
    for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
      const inDecade = decades[d];
      const outside = verified.filter((l) => Math.floor(l.year / 10) * 10 !== d);
      if (inDecade.length < 2 || outside.length < 2) continue;
      const [a, b] = lib.shuffle(inDecade, lib.seededRng('hist-dec:' + prize.key + d)).slice(0, 2);
      const [c, e] = lib.shuffle(outside, lib.seededRng('hist-deco:' + prize.key + d)).slice(0, 2);
      const item = core.makeMulti(meta({
        factKey: 'multi:history:' + prize.key + ':decade:' + d, template: 'laureates-decade', category: 'history', difficulty: 2,
        source: a.enwiki, source2: a.wdUrl,
        sourceTitle: core.b('Wikipedia — ' + a.nameEn + ' (' + prizeShortEn + ')', 'Wikipedia — ' + a.nameEs + ' (' + prizeShortEs + ')'),
        question: core.b('Which of these laureates won the ' + prizeShortEn + ' in the ' + d + 's?', '¿Cuáles de estos laureados ganaron el ' + prizeShortEs + ' en la década de ' + d + '?'),
        options: [
          { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
          { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
          { text: core.b(c.nameEn, c.nameEs), isCorrect: false },
          { text: core.b(e.nameEn, e.nameEs), isCorrect: false }
        ],
        explain: core.b(
          a.nameEn + ' and ' + b.nameEn + ' won in the ' + d + 's; the other two won in other decades.',
          a.nameEs + ' y ' + b.nameEs + ' ganaron en la década de ' + d + '; los otros dos ganaron en otras décadas.'
        ),
        claims: claims(a),
        crossCheck: { method: 'wikipedia-en-es-prize-mention', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }

    /* ---------- rarity: laureates by decade ---------- */
    for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
      const inDecade = decades[d].slice().sort((a, b) => b.sl - a.sl || a.year - b.year || a.qid.localeCompare(b.qid));
      if (inDecade.length < 5) continue;
      const answers = inDecade.map((l, i) => {
        const qpos = i / inDecade.length;
        return { en: l.nameEn, es: l.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
      });
      const item = core.makeRarity(meta({
        factKey: 'rarity:history:' + prize.key + ':' + d, template: 'nobel-decade-rarity', category: 'history', difficulty: 2,
        source: 'https://www.wikidata.org/wiki/' + prize.q,
        sourceTitle: core.b('Wikidata — ' + prizeShortEn + ' laureates', 'Wikidata — Laureados del ' + prizeShortEs),
        sharedSource: true,
        prompt: prize.key === 'peace'
          ? core.b('Name a Peace Nobel laureate from the ' + d + 's.', 'Di un laureado del Nobel de la Paz de los ' + d + 's.')
          : core.b('Name a Literature Nobel laureate from the ' + d + 's.', 'Di un laureado de Literatura del Nobel de los ' + d + 's.'),
        hint: core.b('There are ' + answers.length + ' laureates in this decade set.', 'Hay ' + answers.length + ' laureados en esta década.'),
        answers,
        claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/' + prize.q, license: 'CC0-1.0' }],
        crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }

    /* ---------- rarity: all verified laureates (peace + literature) ---------- */
    if (verified.length >= 12) {
      const sorted = verified.slice().sort((a, b) => b.sl - a.sl || a.year - b.year || a.qid.localeCompare(b.qid));
      const answers = sorted.map((l, i) => {
        const qpos = i / sorted.length;
        return { en: l.nameEn, es: l.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
      });
      const item = core.makeRarity(meta({
        factKey: 'rarity:history:' + prize.key + '-laureates', template: 'nobel-laureates', category: 'history', difficulty: 2,
        source: 'https://www.wikidata.org/wiki/' + prize.q,
        sourceTitle: core.b('Wikidata — ' + prizeShortEn + ' laureates', 'Wikidata — Laureados del ' + prizeShortEs),
        sharedSource: true,
        prompt: core.b('Name a ' + prizeShortEn + ' laureate.', 'Di un laureado con el ' + prizeShortEs + '.'),
        hint: core.b('There are ' + answers.length + ' laureates in this set.', 'Hay ' + answers.length + ' laureados en este conjunto.'),
        answers,
        claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/' + prize.q, license: 'CC0-1.0' }],
        crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }
  }

  return { dataset: 'history', facts, candidates, uncertain };
}

module.exports = { id: 'history', build };
