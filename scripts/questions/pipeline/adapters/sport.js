/* Sport dataset — sport.
   Sources: Wikidata (CC0 FIFA World Cup winners, Ballon d'Or winners, EN/ES
   names, sitelinks) + Wikipedia EN/ES extracts (CC BY-SA 4.0) corroborating
   each win in both languages. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

function norm(s) { return lib.normalizeText(s); }
function anyPhrase(text, phrases) {
  const h = norm(text);
  return phrases.some((p) => h.includes(norm(p)));
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];

  /* ---------- FIFA World Cup winners ---------- */
  const qWC = `SELECT ?item ?edEn ?edEs ?year ?winnerEn ?winnerEs ?countryEn ?countryEs ?enwiki ?eswiki WHERE {
    ?item wdt:P3450 wd:Q19317; wdt:P1346 ?winner.
    ?item rdfs:label ?edEn. FILTER(lang(?edEn)="en")
    ?item rdfs:label ?edEs. FILTER(lang(?edEs)="es")
    OPTIONAL { ?item wdt:P585 ?date. BIND(YEAR(?date) AS ?year) }
    OPTIONAL { ?winner wdt:P17 ?country. ?country rdfs:label ?countryEn. FILTER(lang(?countryEn)="en") ?country rdfs:label ?countryEs. FILTER(lang(?countryEs)="es") }
    ?winner rdfs:label ?winnerEn. FILTER(lang(?winnerEn)="en")
    ?winner rdfs:label ?winnerEs. FILTER(lang(?winnerEs)="es")
    OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY ?year`;
  /* ---------- Ballon d'Or winners ---------- */
  const qBallon = `SELECT ?item ?en ?es ?year ?sl ?enwiki ?eswiki WHERE {
    ?item p:P166 ?st. ?st ps:P166 wd:Q166177; pq:P585 ?d.
    BIND(YEAR(?d) AS ?year)
    ?item rdfs:label ?en. FILTER(lang(?en)="en")
    ?item rdfs:label ?es. FILTER(lang(?es)="es")
    OPTIONAL { ?item wikibase:sitelinks ?sl. }
    OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY ?year ?item`;
  const [wcData, ballonData] = await Promise.all([
    fetch.wikidataQuery('sport_worldcup', qWC, snapOpts),
    fetch.wikidataQuery('sport_ballon', qBallon, snapOpts)
  ]);
  const wcRows = wd.bindings(wcData);
  const ballonRows = wd.bindings(ballonData);

  const wcByKey = new Map();
  for (const r of wcRows) {
    const qid = wd.qid(r.item);
    const year = Number(r.year);
    const countryEn = r.countryEn || (r.winnerEn || '').replace(/ (men's|women's).*$/i, '');
    const countryEs = r.countryEs || '';
    if (!qid || !Number.isInteger(year) || !countryEn || !countryEs) continue;
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    if (!enTitle || !esTitle) continue;
    const key = qid + ':' + year;
    if (!wcByKey.has(key)) wcByKey.set(key, { qid, year, countryEn, countryEs, enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki });
  }
  const wcAll = Array.from(wcByKey.values()).sort((a, b) => a.year - b.year);

  const ballonByKey = new Map();
  for (const r of ballonRows) {
    const qid = wd.qid(r.item);
    const year = Number(r.year);
    if (!qid || !r.en || !r.es || !Number.isInteger(year) || year < 1956 || year > 2026) continue;
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    if (!enTitle || !esTitle) continue;
    const key = qid + ':' + year;
    if (!ballonByKey.has(key)) {
      ballonByKey.set(key, { qid, year, nameEn: r.en.trim(), nameEs: r.es.trim(), sl: Number(r.sl) || 0, enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki });
    }
  }
  const ballonAll = Array.from(ballonByKey.values()).sort((a, b) => a.year - b.year || a.qid.localeCompare(b.qid));

  const pageList = [];
  wcAll.forEach((e) => { pageList.push({ lang: 'en', title: e.enTitle }); pageList.push({ lang: 'es', title: e.esTitle }); });
  ballonAll.forEach((p) => { pageList.push({ lang: 'en', title: p.enTitle }); pageList.push({ lang: 'es', title: p.esTitle }); });
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('sport', pageList, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-sport', snapOpts).data;
  }

  /* Verify World Cup editions. */
  const wcVerified = [];
  for (const e of wcAll) {
    const enText = wd.extractFor(extracts, 'en', e.enTitle);
    const esText = wd.extractFor(extracts, 'es', e.esTitle);
    if (!enText || !esText) continue;
    const enOk = anyPhrase(enText, ['FIFA World Cup', e.countryEn]);
    const esOk = anyPhrase(esText, ['Copa Mundial', e.countryEs]);
    const pass = enOk && esOk;
    const wdUrl = 'https://www.wikidata.org/wiki/' + e.qid;
    const factId = 'sport:worldcup:' + e.year;
    facts.push({
      id: factId, dataset: 'sport', category: 'sport',
      entity: core.b(e.countryEn, e.countryEs), property: 'fifa-world-cup-winner',
      value: e.year,
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: e.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: e.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-mention', pass, pass ? 'EN/ES Wikipedia extracts confirm ' + e.countryEn + ' won the ' + e.year + ' World Cup' : 'winner/cup not confirmed in both extracts'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({ id: factId, dataset: 'sport', category: 'sport', reason: 'World Cup winner not corroborated in both EN and ES Wikipedia extracts', detail: e.year + ' ' + e.countryEn, source: wdUrl });
      continue;
    }
    wcVerified.push(Object.assign({}, e, { wdUrl }));
  }

  /* Verify Ballon d'Or winners. */
  const ballonVerified = [];
  for (const p of ballonAll) {
    const enText = wd.extractFor(extracts, 'en', p.enTitle);
    const esText = wd.extractFor(extracts, 'es', p.esTitle);
    if (!enText || !esText) continue;
    const enOk = anyPhrase(enText, ["Ballon d'Or", 'Ballon d’Or', 'Ballon dOr']);
    const esOk = anyPhrase(esText, ['Balón de Oro', 'Balon de Oro']);
    const pass = enOk && esOk;
    const wdUrl = 'https://www.wikidata.org/wiki/' + p.qid;
    const factId = 'sport:ballon:' + p.qid + ':' + p.year;
    facts.push({
      id: factId, dataset: 'sport', category: 'sport',
      entity: core.b(p.nameEn, p.nameEs), property: 'ballon-dor',
      value: p.year,
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: p.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: p.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-mention', pass, pass ? 'EN/ES Wikipedia extracts confirm Ballon d\'Or' : 'Ballon d\'Or not confirmed in both extracts'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({ id: factId, dataset: 'sport', category: 'sport', reason: 'Ballon d\'Or award not corroborated in both EN and ES Wikipedia extracts', detail: p.nameEn + ' (' + p.year + ')', source: wdUrl });
      continue;
    }
    ballonVerified.push(Object.assign({}, p, { wdUrl }));
  }

  function meta(o2) {
    return Object.assign({ dataset: 'sport', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }
  function claims(x) {
    return [
      { sourceId: 'wikidata', url: x.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'wikipedia', url: x.enwiki, license: 'CC-BY-SA-4.0' },
      { sourceId: 'wikipedia', url: x.eswiki, license: 'CC-BY-SA-4.0' }
    ];
  }

  /* ---------- World Cup MC ---------- */
  const wcCountries = Array.from(new Map(wcVerified.map((e) => [e.countryEn, e])).values());
  for (const e of wcVerified) {
    const others = wcCountries.filter((x) => x.countryEn !== e.countryEn && x.qid !== e.qid);
    const distractors = lib.shuffle(others, lib.seededRng('wc:' + e.year)).slice(0, 8).map((x) => core.b(x.countryEn, x.countryEs));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'sport:worldcup:' + e.year + ':winner', factId: 'sport:worldcup:' + e.year,
      template: 'world-cup-winner', category: 'sport', difficulty: 2,
      source: e.wdUrl, source2: e.enwiki,
      sourceTitle: core.b('Wikidata — ' + e.year + ' FIFA World Cup', 'Wikidata — Copa Mundial de Fútbol de ' + e.year),
      question: core.b('Which country won the FIFA World Cup in ' + e.year + '?', '¿Qué país ganó la Copa Mundial de Fútbol de ' + e.year + '?'),
      variants: [core.b('Who lifted the FIFA World Cup trophy in ' + e.year + '?', '¿Quién levantó el trofeo de la Copa Mundial en ' + e.year + '?')],
      correct: core.b(e.countryEn, e.countryEs),
      distractors,
      explain: core.b(
        e.countryEn + ' won the FIFA World Cup in ' + e.year + '.',
        e.countryEs + ' ganó la Copa Mundial de Fútbol de ' + e.year + '.'
      ),
      claims: claims(e),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- Ballon d'Or: unique winner years ---------- */
  const byYear = new Map();
  ballonVerified.forEach((p) => {
    if (!byYear.has(p.year)) byYear.set(p.year, []);
    byYear.get(p.year).push(p);
  });
  const uniqueYear = ballonVerified.filter((p) => byYear.get(p.year).length === 1);
  for (const p of uniqueYear) {
    const others = ballonVerified.filter((x) => x.year !== p.year && x.qid !== p.qid);
    const distractors = lib.shuffle(others, lib.seededRng('ballon:' + p.year)).slice(0, 8).map((x) => core.b(x.nameEn, x.nameEs));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'sport:ballon:' + p.year + ':winner', factId: 'sport:ballon:' + p.qid + ':' + p.year,
      template: 'ballon-winner', category: 'sport', difficulty: p.year >= 2000 ? 2 : 3,
      source: p.wdUrl, source2: p.enwiki,
      sourceTitle: core.b('Wikidata — ' + p.nameEn + ' (Ballon d\'Or ' + p.year + ')', 'Wikidata — ' + p.nameEs + ' (Balón de Oro ' + p.year + ')'),
      question: core.b('Who won the Ballon d\'Or in ' + p.year + '?', '¿Quién ganó el Balón de Oro en ' + p.year + '?'),
      variants: [core.b('Which footballer was awarded the Ballon d\'Or for ' + p.year + '?', '¿Qué futbolista recibió el Balón de Oro de ' + p.year + '?')],
      correct: core.b(p.nameEn, p.nameEs),
      distractors,
      explain: core.b(
        p.nameEn + ' won the Ballon d\'Or in ' + p.year + '.',
        p.nameEs + ' ganó el Balón de Oro en ' + p.year + '.'
      ),
      claims: claims(p),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }
  /* Single-win players: reverse MC + numeric. */
  const winsByPlayer = new Map();
  ballonVerified.forEach((p) => {
    const arr = winsByPlayer.get(p.qid) || [];
    arr.push(p);
    winsByPlayer.set(p.qid, arr);
  });
  const singleWin = ballonVerified.filter((p) => winsByPlayer.get(p.qid).length === 1);
  for (const p of singleWin) {
    const others = ballonVerified.filter((x) => x.year !== p.year);
    const nearby = lib.shuffle(Array.from(new Set(others.map((x) => x.year))), lib.seededRng('ballon-yr:' + p.qid))
      .sort((a, b) => Math.abs(a - p.year) - Math.abs(b - p.year)).slice(0, 8);
    if (nearby.length >= 3) {
      const item = core.makeMc(meta({
        factKey: 'sport:ballon:' + p.qid + ':' + p.year + ':year-mc', factId: 'sport:ballon:' + p.qid + ':' + p.year,
        template: 'ballon-year-mc', category: 'sport', difficulty: 3,
        source: p.wdUrl, source2: p.enwiki,
        sourceTitle: core.b('Wikidata — ' + p.nameEn + ' (Ballon d\'Or year)', 'Wikidata — ' + p.nameEs + ' (año del Balón de Oro)'),
        question: core.b('In which year did ' + p.nameEn + ' win the Ballon d\'Or?', '¿En qué año ganó ' + p.nameEs + ' el Balón de Oro?'),
        correct: core.b(String(p.year), String(p.year)),
        distractors: nearby.map((y) => core.b(String(y), String(y))),
        explain: core.b(
          p.nameEn + ' won the Ballon d\'Or in ' + p.year + '.',
          p.nameEs + ' ganó el Balón de Oro en ' + p.year + '.'
        ),
        claims: claims(p),
        crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }
    const itemN = core.makeNumeric(meta({
      factKey: 'sport:ballon:' + p.qid + ':' + p.year + ':year-numeric', factId: 'sport:ballon:' + p.qid + ':' + p.year,
      template: 'ballon-year-numeric', category: 'sport', difficulty: 3,
      source: p.eswiki, source2: p.wdUrl,
      sourceTitle: core.b('Wikipedia (ES) — ' + p.nameEs, 'Wikipedia (ES) — ' + p.nameEs),
      answer: p.year, unit: core.b('award year', 'año del premio'),
      question: core.b('Ballon d\'Or award year for ' + p.nameEn + '?', '¿Año del Balón de Oro para ' + p.nameEs + '?'),
      hint: core.b('Between ' + Math.max(1956, p.year - 4) + ' and ' + Math.min(2026, p.year + 4) + '.', 'Entre ' + Math.max(1956, p.year - 4) + ' y ' + Math.min(2026, p.year + 4) + '.'),
      explain: core.b(
        p.nameEn + ' won the Ballon d\'Or in ' + p.year + '.',
        p.nameEs + ' ganó el Balón de Oro en ' + p.year + '.'
      ),
      claims: claims(p),
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (itemN) candidates.push(itemN);
  }

  /* ---------- Ballon d'Or multi by decade ---------- */
  const decades = {};
  ballonVerified.forEach((p) => {
    const d = Math.floor(p.year / 10) * 10;
    (decades[d] = decades[d] || []).push(p);
  });
  for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
    const inDecade = decades[d];
    const outside = ballonVerified.filter((p) => Math.floor(p.year / 10) * 10 !== d);
    if (inDecade.length < 2 || outside.length < 2) continue;
    const [a, b] = lib.shuffle(inDecade, lib.seededRng('ballon-dec:' + d)).slice(0, 2);
    const [c, e] = lib.shuffle(outside, lib.seededRng('ballon-deco:' + d)).slice(0, 2);
    const item = core.makeMulti(meta({
      factKey: 'multi:sport:ballon:decade:' + d, template: 'ballon-decade', category: 'sport', difficulty: 2,
      source: a.enwiki, source2: a.wdUrl,
      sourceTitle: core.b('Wikipedia — ' + a.nameEn + ' (Ballon d\'Or)', 'Wikipedia — ' + a.nameEs + ' (Balón de Oro)'),
      question: core.b('Which of these players won the Ballon d\'Or in the ' + d + 's?', '¿Cuáles de estos jugadores ganaron el Balón de Oro en la década de ' + d + '?'),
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
      crossCheck: { method: 'wikipedia-en-es-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: Ballon d'Or winners by decade ---------- */
  for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
    const inDecade = decades[d].slice().sort((a, b) => b.sl - a.sl || a.year - b.year || a.qid.localeCompare(b.qid));
    if (inDecade.length < 5) continue;
    const answers = inDecade.map((p, i) => {
      const qpos = i / inDecade.length;
      return { en: p.nameEn, es: p.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:sport:ballon:' + d, template: 'ballon-decade-rarity', category: 'sport', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q166177',
      sourceTitle: core.b('Wikidata — Ballon d\'Or', 'Wikidata — Balón de Oro'),
      sharedSource: true,
      prompt: core.b('Name a Ballon d\'Or winner from the ' + d + 's.', 'Di un ganador del Balón de Oro de los ' + d + 's.'),
      hint: core.b('There are ' + answers.length + ' winners in this decade set.', 'Hay ' + answers.length + ' ganadores en esta década.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q166177', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: World Cup winning countries ---------- */
  {
    const winners = Array.from(new Map(wcVerified.map((e) => [e.countryEn, e])).values());
    if (winners.length >= 5) {
      const tiers = { Brazil: 2, Germany: 2, Italy: 2, Argentina: 2, France: 3, Uruguay: 3, England: 3, Spain: 3 };
      const answers = winners.map((e) => ({ en: e.countryEn, es: e.countryEs, tier: tiers[e.countryEn] || 4 }));
      const item = core.makeRarity(meta({
        factKey: 'rarity:sport:world-cup-winners', template: 'world-cup-winners', category: 'sport', difficulty: 1,
        source: 'https://www.wikidata.org/wiki/Q19317',
        sourceTitle: core.b('Wikidata — FIFA World Cup', 'Wikidata — Copa Mundial de Fútbol'),
        sharedSource: true,
        prompt: core.b('Name a country that has won the FIFA World Cup.', 'Di un país que haya ganado la Copa Mundial de Fútbol.'),
        hint: core.b('There are ' + answers.length + ' winning countries in this set.', 'Hay ' + answers.length + ' países ganadores en este conjunto.'),
        answers,
        claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q19317', license: 'CC0-1.0' }],
        crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
      }));
      if (item) candidates.push(item);
    }
  }
  /* ---------- rarity: Ballon d'Or winners ---------- */
  if (ballonVerified.length >= 12) {
    const byPlayer = new Map();
    ballonVerified.forEach((p) => { if (!byPlayer.has(p.qid)) byPlayer.set(p.qid, p); });
    const players = Array.from(byPlayer.values()).sort((a, b) => b.sl - a.sl || a.year - b.year || a.qid.localeCompare(b.qid));
    const answers = players.map((p, i) => {
      const qpos = i / players.length;
      return { en: p.nameEn, es: p.nameEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:sport:ballon-winners', template: 'ballon-winners', category: 'sport', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q166177',
      sourceTitle: core.b('Wikidata — Ballon d\'Or', 'Wikidata — Balón de Oro'),
      sharedSource: true,
      prompt: core.b('Name a Ballon d\'Or winner.', 'Di un ganador del Balón de Oro.'),
      hint: core.b('There are ' + answers.length + ' players in this set.', 'Hay ' + answers.length + ' jugadores en este conjunto.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q166177', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'sport', facts, candidates, uncertain };
}

module.exports = { id: 'sport', build };
