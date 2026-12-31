/* Film dataset — film.
   Sources: Wikidata (CC0 Oscar Best Picture winners, EN/ES titles, year) and
   Wikipedia EN + ES extracts (CC BY-SA 4.0) corroborating the award in both
   languages. One verified fact generates MC, reverse-MC, numeric, multi and
   rarity questions. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

function anyPhrase(text, phrases) {
  const h = wd.norm(text);
  return phrases.some((p) => h.includes(wd.norm(p)));
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const q = `SELECT ?item ?en ?es ?year ?sl ?enwiki ?eswiki WHERE {
    ?item p:P166 ?st. ?st ps:P166 wd:Q102427; pq:P585 ?date.
    BIND(YEAR(?date) AS ?year)
    ?item rdfs:label ?en. FILTER(lang(?en)="en")
    ?item rdfs:label ?es. FILTER(lang(?es)="es")
    OPTIONAL { ?item wikibase:sitelinks ?sl. }
    OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY ?year ?item`;
  const data = await fetch.wikidataQuery('film_oscars_best_picture', q, snapOpts);
  const rows = wd.bindings(data);
  const byItemYear = new Map();
  for (const r of rows) {
    const qid = wd.qid(r.item);
    const year = Number(r.year);
    if (!qid || !r.en || !r.es || !Number.isInteger(year) || year < 1927) continue;
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    if (!enTitle || !esTitle) continue;
    const key = qid + ':' + year;
    if (!byItemYear.has(key)) {
      byItemYear.set(key, {
        qid, year, titleEn: r.en.replace(/\s*\([^)]*film[^)]*\)$/i, '').trim(), titleEs: r.es.trim(),
        sl: Number(r.sl) || 0, enTitle, esTitle, enwiki: r.enwiki, eswiki: r.eswiki
      });
    }
  }
  const all = Array.from(byItemYear.values());
  const pages = [];
  for (const f of all) {
    pages.push({ lang: 'en', title: f.enTitle });
    pages.push({ lang: 'es', title: f.esTitle });
  }
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('film', pages, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-film', snapOpts).data;
  }

  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const verified = [];
  for (const f of all) {
    const enText = wd.extractFor(extracts, 'en', f.enTitle);
    const esText = wd.extractFor(extracts, 'es', f.esTitle);
    if (!enText || !esText) continue;
    const enOk = anyPhrase(enText, ['Best Picture', 'Academy Award for Best Picture']);
    const esOk = anyPhrase(esText, ['mejor película', 'Óscar', 'Premio de la Academia']);
    const pass = enOk && esOk;
    const wdUrl = 'https://www.wikidata.org/wiki/' + f.qid;
    const factId = 'film:' + f.qid + ':best-picture';
    facts.push({
      id: factId, dataset: 'film', category: 'film',
      entity: core.b(f.titleEn, f.titleEs), property: 'academy-award-best-picture',
      value: f.year,
      sources: [
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: f.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: f.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-award-mention', pass, pass ? 'EN and ES Wikipedia extracts both mention the Best Picture award' : 'award not confirmed in both Wikipedia extracts'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({ id: factId, dataset: 'film', category: 'film', reason: 'Best Picture award not corroborated in both EN and ES Wikipedia extracts', detail: f.titleEn + ' (' + f.year + ')', source: wdUrl });
      continue;
    }
    verified.push(Object.assign({}, f, { wdUrl }));
  }

  function claims(f) {
    return [
      { sourceId: 'wikidata', url: f.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'wikipedia', url: f.enwiki, license: 'CC-BY-SA-4.0' },
      { sourceId: 'wikipedia', url: f.eswiki, license: 'CC-BY-SA-4.0' }
    ];
  }
  function meta(o2) {
    return Object.assign({ dataset: 'film', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }

  /* Group by year to avoid ambiguous duplicate winners in the same year. */
  const byYear = new Map();
  for (const f of verified) {
    if (!byYear.has(f.year)) byYear.set(f.year, []);
    byYear.get(f.year).push(f);
  }
  const uniqueYearFilms = verified.filter((f) => byYear.get(f.year).length === 1);

  /* ---------- MC: film that won in a given year ---------- */
  for (const f of uniqueYearFilms) {
    const distractors = lib.shuffle(verified.filter((x) => x.qid !== f.qid && x.year !== f.year), lib.seededRng('film-mc:' + f.qid))
      .slice(0, 8).map((x) => core.b(x.titleEn, x.titleEs));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'film:' + f.qid + ':best-picture-film', factId: 'film:' + f.qid + ':best-picture',
      template: 'best-picture-film', category: 'film', difficulty: f.year >= 1990 ? 2 : 3,
      source: f.wdUrl, source2: f.enwiki,
      sourceTitle: core.b('Wikidata — ' + f.titleEn + ' (Academy Award for Best Picture)', 'Wikidata — ' + f.titleEs + ' (Óscar a la mejor película)'),
      question: core.b('Which film won the Academy Award for Best Picture at the ' + f.year + ' ceremony?', '¿Qué película ganó el Óscar a la mejor película en la ceremonia de ' + f.year + '?'),
      variants: [core.b('Which movie took Best Picture at the ' + f.year + ' Academy Awards?', '¿Qué película se llevó el Óscar a la mejor película en ' + f.year + '?')],
      correct: core.b(f.titleEn, f.titleEs),
      distractors,
      explain: core.b(
        f.titleEn + ' won the Academy Award for Best Picture at the ' + f.year + ' ceremony.',
        f.titleEs + ' ganó el Óscar a la mejor película en la ceremonia de ' + f.year + '.'
      ),
      claims: claims(f),
      crossCheck: { method: 'wikipedia-en-es-award-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: award year for a film ---------- */
  for (const f of verified) {
    const otherYears = Array.from(new Set(verified.filter((x) => x.year !== f.year).map((x) => x.year)));
    const nearby = lib.shuffle(otherYears, lib.seededRng('film-yr:' + f.qid))
      .sort((a, b) => Math.abs(a - f.year) - Math.abs(b - f.year)).slice(0, 8);
    const distractors = nearby.map((y) => core.b(String(y), String(y)));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'film:' + f.qid + ':best-picture-year-mc', factId: 'film:' + f.qid + ':best-picture',
      template: 'best-picture-year-mc', category: 'film', difficulty: 2,
      source: f.wdUrl, source2: f.enwiki,
      sourceTitle: core.b('Wikidata — ' + f.titleEn + ' (Academy Award year)', 'Wikidata — ' + f.titleEs + ' (año del Óscar)'),
      question: core.b('In which year did ' + f.titleEn + ' win the Academy Award for Best Picture?', '¿En qué año ganó ' + f.titleEs + ' el Óscar a la mejor película?'),
      correct: core.b(String(f.year), String(f.year)),
      distractors,
      explain: core.b(
        f.titleEn + ' won Best Picture at the ' + f.year + ' Academy Awards.',
        f.titleEs + ' ganó el Óscar a la mejor película en ' + f.year + '.'
      ),
      claims: claims(f),
      crossCheck: { method: 'wikipedia-en-es-award-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- numeric: award year ---------- */
  for (const f of verified) {
    const low = Math.max(1927, f.year - 4), high = f.year + 4;
    const item = core.makeNumeric(meta({
      factKey: 'numeric:film:' + f.qid + ':best-picture-year', factId: 'film:' + f.qid + ':best-picture',
      template: 'best-picture-year-numeric', category: 'film', difficulty: 3,
      source: f.eswiki, source2: f.wdUrl,
      sourceTitle: core.b('Wikipedia (ES) — ' + f.titleEs, 'Wikipedia (ES) — ' + f.titleEs),
      answer: f.year, unit: core.b('award year', 'año del premio'),
      question: core.b('Best Picture award year for ' + f.titleEn + '?', '¿Año del Óscar a la mejor película para ' + f.titleEs + '?'),
      hint: core.b('Between ' + low + ' and ' + high + '.', 'Entre ' + low + ' y ' + high + '.'),
      explain: core.b(
        f.titleEn + ' won Best Picture at the ' + f.year + ' ceremony.',
        f.titleEs + ' ganó el Óscar a la mejor película en la ceremonia de ' + f.year + '.'
      ),
      claims: claims(f),
      crossCheck: { method: 'wikipedia-en-es-award-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: winners by decade ---------- */
  const decades = {};
  verified.forEach((f) => {
    const d = Math.floor(f.year / 10) * 10;
    (decades[d] = decades[d] || []).push(f);
  });
  for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
    const inDecade = decades[d];
    const outside = verified.filter((f) => Math.floor(f.year / 10) * 10 !== d);
    if (inDecade.length < 2 || outside.length < 2) continue;
    const [a, b] = lib.shuffle(inDecade, lib.seededRng('film-dec:' + d)).slice(0, 2);
    const [c, e] = lib.shuffle(outside, lib.seededRng('film-deco:' + d)).slice(0, 2);
    const item = core.makeMulti(meta({
      factKey: 'multi:film:best-picture:' + d, template: 'best-picture-decade', category: 'film', difficulty: 2,
      source: a.enwiki, source2: a.wdUrl,
      sourceTitle: core.b('Wikipedia — ' + a.titleEn + ' (Academy Award for Best Picture)', 'Wikipedia — ' + a.titleEs + ' (Óscar a la mejor película)'),
      question: core.b('Which of these films won Best Picture in the ' + d + 's?', '¿Cuáles de estas películas ganaron el Óscar a la mejor película en los ' + d + '?'),
      options: [
        { text: core.b(a.titleEn, a.titleEs), isCorrect: true },
        { text: core.b(b.titleEn, b.titleEs), isCorrect: true },
        { text: core.b(c.titleEn, c.titleEs), isCorrect: false },
        { text: core.b(e.titleEn, e.titleEs), isCorrect: false }
      ],
      explain: core.b(
        a.titleEn + ' and ' + b.titleEn + ' won in the ' + d + 's; ' + c.titleEn + ' and ' + e.titleEn + ' won in other decades.',
        a.titleEs + ' y ' + b.titleEs + ' ganaron en los ' + d + '; ' + c.titleEs + ' y ' + e.titleEs + ' ganaron en otras décadas.'
      ),
      claims: claims(a),
      crossCheck: { method: 'wikipedia-en-es-award-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: Best Picture winners by decade ---------- */
  for (const d of Object.keys(decades).map(Number).sort((a, b) => a - b)) {
    const inDecade = decades[d].slice().sort((a, b) => b.sl - a.sl || a.qid.localeCompare(b.qid));
    if (inDecade.length < 5) continue;
    const answers = inDecade.map((f, i) => {
      const qpos = inDecade.length ? i / inDecade.length : 0;
      return { en: f.titleEn, es: f.titleEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:film:best-picture:' + d, template: 'best-picture-decade-rarity', category: 'film', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q102427',
      sourceTitle: core.b('Wikidata — Academy Award for Best Picture', 'Wikidata — Óscar a la mejor película'),
      sharedSource: true,
      prompt: core.b('Name a Best Picture winner from the ' + d + 's.', 'Di una ganadora del Óscar de la década de ' + d + '.'),
      hint: core.b('There are ' + answers.length + ' winners in this decade set.', 'Hay ' + answers.length + ' ganadoras en esta década.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q102427', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: all Best Picture winners ---------- */
  if (verified.length >= 12) {
    const sorted = verified.slice().sort((a, b) => b.sl - a.sl || a.year - b.year || a.qid.localeCompare(b.qid));
    const answers = sorted.map((f, i) => {
      const qpos = i / sorted.length;
      return { en: f.titleEn, es: f.titleEs, tier: qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:film:best-picture-winners', template: 'best-picture-winners', category: 'film', difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q102427',
      sourceTitle: core.b('Wikidata — Academy Award for Best Picture', 'Wikidata — Óscar a la mejor película'),
      sharedSource: true,
      prompt: core.b('Name a film that won the Academy Award for Best Picture.', 'Di una película que haya ganado el Óscar a la mejor película.'),
      hint: core.b('There are ' + answers.length + ' winners in this set.', 'Hay ' + answers.length + ' ganadoras en este conjunto.'),
      answers,
      claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q102427', license: 'CC0-1.0' }],
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'film', facts, candidates, uncertain };
}

module.exports = { id: 'film', build };
