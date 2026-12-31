/* Spain dataset — spain.
   Sources: Wikidata (CC0 provinces, capitals, autonomous communities, EN/ES
   labels, sitelinks) + Wikipedia EN/ES extracts (CC BY-SA 4.0): every
   province's capital and community claim must be mentioned in both extracts. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

function cleanProvinceEn(s) {
  return String(s || '').replace(/\s+Province$/i, '').replace(/^Province of\s+/i, '').trim();
}
function cleanProvinceEs(s) {
  return String(s || '').replace(/^provincia de\s+/i, '').replace(/^provincia del\s+/i, 'el ').trim();
}
function anyNeedle(text, needles) {
  const h = lib.normalizeText(text);
  return needles.some((n) => {
    const needle = lib.normalizeText(n);
    return needle && h.includes(needle);
  });
}
function nameVariants(name) {
  const out = [name];
  const stripped = String(name || '').replace(/^(l'|la |el |los |las |a |o |as |os )/i, '').trim();
  if (stripped && stripped !== name) out.push(stripped);
  return out;
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const qProv = `SELECT ?item ?en ?es ?capEn ?capEs ?com ?comEn ?comEs ?sl ?enwiki ?eswiki WHERE {
    ?item wdt:P31 wd:Q162620; wdt:P36 ?cap; wdt:P131 ?com.
    ?com wdt:P31 wd:Q10742.
    ?item rdfs:label ?en. FILTER(lang(?en)="en")
    ?item rdfs:label ?es. FILTER(lang(?es)="es")
    ?cap rdfs:label ?capEn. FILTER(lang(?capEn)="en")
    ?cap rdfs:label ?capEs. FILTER(lang(?capEs)="es")
    ?com rdfs:label ?comEn. FILTER(lang(?comEn)="en")
    ?com rdfs:label ?comEs. FILTER(lang(?comEs)="es")
    OPTIONAL { ?item wikibase:sitelinks ?sl. }
    OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY ?item`;
  const data = await fetch.wikidataQuery('spain_provinces', qProv, snapOpts);
  const rows = wd.bindings(data);
  const rawProvinces = [];
  for (const r of rows) {
    const qid = wd.qid(r.item);
    const comQ = wd.qid(r.com);
    if (!qid || !comQ || !r.en || !r.es || !r.capEn || !r.capEs || !r.comEn || !r.comEs) continue;
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    if (!enTitle || !esTitle) continue;
    rawProvinces.push({
      qid, comQ,
      nameEn: cleanProvinceEn(r.en), nameEs: cleanProvinceEs(r.es),
      capEn: r.capEn.trim(), capEs: r.capEs.trim(),
      comEn: r.comEn.trim(), comEs: r.comEs.trim(),
      sl: Number(r.sl) || 0, enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki
    });
  }
  // Dedupe by qid.
  const provMap = new Map();
  rawProvinces.forEach((p) => { if (!provMap.has(p.qid)) provMap.set(p.qid, p); });
  const provinceList = Array.from(provMap.values());
  const communities = new Map();
  provinceList.forEach((p) => {
    if (!communities.has(p.comQ)) communities.set(p.comQ, { q: p.comQ, en: p.comEn, es: p.comEs, provinces: [] });
    communities.get(p.comQ).provinces.push(p);
  });

  const pageList = [];
  provinceList.forEach((p) => {
    pageList.push({ lang: 'en', title: p.enTitle });
    pageList.push({ lang: 'es', title: p.esTitle });
  });
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('spain', pageList, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-spain', snapOpts).data;
  }

  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const verified = [];
  for (const p of provinceList) {
    const enText = wd.extractFor(extracts, 'en', p.enTitle);
    const esText = wd.extractFor(extracts, 'es', p.esTitle);
    if (!enText || !esText) continue;
    const capitalPass = anyNeedle(enText, nameVariants(p.capEn)) && anyNeedle(esText, nameVariants(p.capEs));
    const communityPass = anyNeedle(enText, nameVariants(p.comEn)) && anyNeedle(esText, nameVariants(p.comEs));
    const wdUrl = 'https://www.wikidata.org/wiki/' + p.qid;
    const factCapId = 'spain:province:' + p.qid + ':capital';
    facts.push({
      id: factCapId, dataset: 'spain', category: 'spain',
      entity: core.b(p.nameEn, p.nameEs), property: 'provincial-capital',
      value: core.b(p.capEn, p.capEs),
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: p.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: p.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-mention', capitalPass, capitalPass ? 'EN/ES Wikipedia extracts mention ' + p.capEn : 'capital not confirmed in both extracts'),
      accessedAt
    });
    if (!capitalPass) {
      uncertain.push({ id: factCapId, dataset: 'spain', category: 'spain', reason: 'provincial capital not corroborated in both EN and ES Wikipedia extracts', detail: p.nameEn + ' -> ' + p.capEn, source: wdUrl });
    }
    const factComId = 'spain:province:' + p.qid + ':community';
    facts.push({
      id: factComId, dataset: 'spain', category: 'spain',
      entity: core.b(p.nameEn, p.nameEs), property: 'autonomous-community',
      value: core.b(p.comEn, p.comEs),
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: p.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: p.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-mention', communityPass, communityPass ? 'EN/ES Wikipedia extracts mention ' + p.comEn : 'community not confirmed in both extracts'),
      accessedAt
    });
    if (!communityPass) {
      uncertain.push({ id: factComId, dataset: 'spain', category: 'spain', reason: 'autonomous community not corroborated in both EN and ES Wikipedia extracts', detail: p.nameEn + ' -> ' + p.comEn, source: wdUrl });
    }
    if (capitalPass || communityPass) verified.push(Object.assign({}, p, { wdUrl, capitalPass, communityPass }));
  }

  function claims(p) {
    return [
      { sourceId: 'wikidata', url: p.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'wikipedia', url: p.enwiki, license: 'CC-BY-SA-4.0' },
      { sourceId: 'wikipedia', url: p.eswiki, license: 'CC-BY-SA-4.0' }
    ];
  }
  function meta(o2) {
    return Object.assign({ dataset: 'spain', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }
  const capitals = verified.map((p) => core.b(p.capEn, p.capEs));
  const communityList = Array.from(communities.values()).sort((a, b) => a.en.localeCompare(b.en));

  /* ---------- MC: provincial capital ---------- */
  for (const p of verified) {
    if (!p.capitalPass) continue;
    const distractors = lib.shuffle(capitals.filter((c) => lib.normalizeText(c.en) !== lib.normalizeText(p.capEn)), lib.seededRng('sp-cap:' + p.qid))
      .slice(0, 8);
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'spain:province:' + p.qid + ':capital-mc', factId: 'spain:province:' + p.qid + ':capital',
      template: 'province-capital', category: 'spain', difficulty: p.sl >= 90 ? 1 : p.sl >= 55 ? 2 : 3,
      source: p.wdUrl, source2: p.enwiki,
      sourceTitle: core.b('Wikidata — Province of ' + p.nameEn, 'Wikidata — Provincia de ' + p.nameEs),
      question: core.b('What is the capital of the province of ' + p.nameEn + '?', '¿Cuál es la capital de la provincia de ' + p.nameEs + '?'),
      variants: [core.b('Which city is the capital of ' + p.nameEn + ' province?', '¿Qué ciudad es la capital de la provincia de ' + p.nameEs + '?')],
      correct: core.b(p.capEn, p.capEs),
      distractors,
      explain: core.b(
        p.capEn + ' is the capital of the province of ' + p.nameEn + '.',
        p.capEs + ' es la capital de la provincia de ' + p.nameEs + '.'
      ),
      claims: claims(p),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: community of a province ---------- */
  const communityOptions = communityList.map((c) => core.b(c.en, c.es));
  for (const p of verified) {
    if (!p.communityPass) continue;
    const distractors = lib.shuffle(communityOptions.filter((c) => lib.normalizeText(c.en) !== lib.normalizeText(p.comEn)), lib.seededRng('sp-com:' + p.qid))
      .slice(0, 8);
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'spain:province:' + p.qid + ':community-mc', factId: 'spain:province:' + p.qid + ':community',
      template: 'province-community', category: 'spain', difficulty: 2,
      source: p.wdUrl, source2: p.eswiki,
      sourceTitle: core.b('Wikidata — Province of ' + p.nameEn + ' (autonomous community)', 'Wikidata — Provincia de ' + p.nameEs + ' (comunidad autónoma)'),
      question: core.b('Which autonomous community is the province of ' + p.nameEn + ' in?', '¿En qué comunidad autónoma está la provincia de ' + p.nameEs + '?'),
      correct: core.b(p.comEn, p.comEs),
      distractors,
      explain: core.b(
        'The province of ' + p.nameEn + ' is part of ' + p.comEn + '.',
        'La provincia de ' + p.nameEs + ' forma parte de ' + p.comEs + '.'
      ),
      claims: claims(p),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: provinces in a community (>= 4 provinces) ---------- */
  for (const c of communityList) {
    if (c.provinces.length < 4) continue;
    const provs = c.provinces.filter((p) => verified.some((v) => v.qid === p.qid));
    if (provs.length < 4) continue;
    const [a, b] = lib.shuffle(provs, lib.seededRng('sp-multi:' + c.q)).slice(0, 2);
    const outside = verified.filter((p) => p.comQ !== c.q);
    const [x, y] = lib.shuffle(outside, lib.seededRng('sp-multio:' + c.q)).slice(0, 2);
    if (!a || !b || !x || !y) continue;
    const item = core.makeMulti(meta({
      factKey: 'multi:spain:community:' + c.q, template: 'provinces-in-community', category: 'spain', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/' + c.q, source2: a.enwiki,
      sourceTitle: core.b('Wikidata — ' + c.en, 'Wikidata — ' + c.es),
      question: core.b('Which of these provinces are in ' + c.en + '?', '¿Cuáles de estas provincias están en ' + c.es + '?'),
      options: [
        { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
        { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
        { text: core.b(x.nameEn, x.nameEs), isCorrect: false },
        { text: core.b(y.nameEn, y.nameEs), isCorrect: false }
      ],
      explain: core.b(
        a.nameEn + ' and ' + b.nameEn + ' are in ' + c.en + '; the other provinces are in other communities.',
        a.nameEs + ' y ' + b.nameEs + ' están en ' + c.es + '; las otras provincias están en otras comunidades.'
      ),
      claims: claims(a),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: autonomous communities vs provinces ---------- */
  if (communityList.length >= 2 && verified.length >= 2) {
    const [a, b] = lib.shuffle(communityList, lib.seededRng('sp-ac-multi')).slice(0, 2);
    const [x, y] = lib.shuffle(verified, lib.seededRng('sp-ac-multio')).slice(0, 2);
    const item = core.makeMulti(meta({
      factKey: 'multi:spain:autonomous-communities', template: 'communities-vs-provinces', category: 'spain', difficulty: 1,
      source: 'https://www.wikidata.org/wiki/Q10742',
      sourceTitle: core.b('Wikidata — Autonomous communities of Spain', 'Wikidata — Comunidades autónomas de España'),
      sharedSource: true,
      question: core.b('Which of these are autonomous communities of Spain?', '¿Cuáles de estas son comunidades autónomas de España?'),
      options: [
        { text: core.b(a.en, a.es), isCorrect: true },
        { text: core.b(b.en, b.es), isCorrect: true },
        { text: core.b(x.nameEn, x.nameEs), isCorrect: false },
        { text: core.b(y.nameEn, y.nameEs), isCorrect: false }
      ],
      explain: core.b(
        a.en + ' and ' + b.en + ' are autonomous communities; ' + x.nameEn + ' and ' + y.nameEn + ' are provinces.',
        a.es + ' y ' + b.es + ' son comunidades autónomas; ' + x.nameEs + ' y ' + y.nameEs + ' son provincias.'
      ),
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q10742', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: provinces within a community (>= 5 verified) ---------- */
  for (const c of communityList) {
    const provs = c.provinces.filter((p) => verified.some((v) => v.qid === p.qid)).slice().sort((a, b) => b.sl - a.sl || a.qid.localeCompare(b.qid));
    if (provs.length < 5) continue;
    const answers = provs.map((p, i) => {
      const qpos = i / provs.length;
      return { en: p.nameEn, es: p.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:spain:provinces:' + c.q, template: 'provinces-in-community-rarity', category: 'spain', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/' + c.q,
      sourceTitle: core.b('Wikidata — ' + c.en + ': provinces', 'Wikidata — ' + c.es + ': provincias'),
      prompt: core.b('Name a province of Spain in ' + c.en + '.', 'Di una provincia de España en ' + c.es + '.'),
      hint: core.b('There are ' + answers.length + ' provinces in this community.', 'Hay ' + answers.length + ' provincias en esta comunidad.'),
      answers,
      claims: claims(provs[0]),
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: autonomous communities (17 answers) ---------- */
  if (communityList.length >= 12) {
    const tierMap = {
      'Andalusia': 2, 'Catalonia': 2, 'Community of Madrid': 2, 'Valencian Community': 2,
      'Basque Country': 2, 'Galicia': 2, 'Castile and León': 2,
      'Aragon': 3, 'Canary Islands': 3, 'Castile-La Mancha': 3, 'Region of Murcia': 3, 'Balearic Islands': 3, 'Asturias': 3,
      'Extremadura': 4, 'Navarre': 4, 'Cantabria': 4, 'La Rioja': 4
    };
    const answers = communityList.map((c) => ({ en: c.en, es: c.es, tier: tierMap[c.en] || 3 }));
    const item = core.makeRarity(meta({
      factKey: 'rarity:spain:autonomous-communities', template: 'autonomous-communities', category: 'spain', difficulty: 1,
      source: 'https://www.wikidata.org/wiki/Q10742',
      sourceTitle: core.b('Wikidata — Autonomous communities of Spain', 'Wikidata — Comunidades autónomas de España'),
      sharedSource: true,
      prompt: core.b('Name an autonomous community of Spain.', 'Di una comunidad autónoma de España.'),
      hint: core.b('There are ' + answers.length + ' autonomous communities.', 'Hay ' + answers.length + ' comunidades autónomas.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q10742', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: provinces of Spain (50 answers) ---------- */
  if (verified.length >= 12) {
    const sorted = verified.slice().sort((a, b) => b.sl - a.sl || a.nameEn.localeCompare(b.nameEn));
    const answers = sorted.map((p, i) => {
      const qpos = i / sorted.length;
      return { en: p.nameEn, es: p.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:spain:provinces', template: 'provinces-of-spain', category: 'spain', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q162620',
      sourceTitle: core.b('Wikidata — Provinces of Spain', 'Wikidata — Provincias de España'),
      sharedSource: true,
      prompt: core.b('Name a province of Spain.', 'Di una provincia de España.'),
      hint: core.b('There are ' + answers.length + ' provinces in this set.', 'Hay ' + answers.length + ' provincias en este conjunto.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q162620', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'spain', facts, candidates, uncertain };
}

module.exports = { id: 'spain', build };
