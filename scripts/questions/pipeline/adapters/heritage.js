/* World Heritage sites dataset — landmark / geography / world.
   Sources: Wikidata (CC0: site, country, EN/ES labels, sitelink count) and
   Wikipedia EN + ES extracts (CC BY-SA 4.0) for corroboration. A site is only
   accepted when BOTH its English and Spanish Wikipedia intro mention the
   country claimed by Wikidata. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

function needlesFor(en, es) {
  const enList = [en];
  const esList = [es];
  if (/^the /i.test(en)) enList.push(en.replace(/^the /i, ''));
  if (/^United States/i.test(en)) enList.push('United States', 'U.S.');
  if (/^United Kingdom/i.test(en)) enList.push('United Kingdom', 'UK', 'Britain');
  if (/^Czech/i.test(en)) enList.push('Czech');
  if (/^Russia/i.test(en)) enList.push('Russia', 'Russian');
  if (/^South Korea/i.test(en)) enList.push('South Korea', 'Korean');
  if (/^North Korea/i.test(en)) enList.push('North Korea', 'Korean');
  if (/^Netherlands/i.test(en)) enList.push('Netherlands', 'Dutch');
  if (/^Switzerland/i.test(en)) enList.push('Switzerland', 'Swiss');
  if (/^la /i.test(es)) esList.push(es.replace(/^la /i, ''));
  if (/^el /i.test(es)) esList.push(es.replace(/^el /i, ''));
  if (/Estados Unidos/i.test(es)) esList.push('Estados Unidos');
  if (/Reino Unido/i.test(es)) esList.push('Reino Unido', 'Gran Bretaña');
  if (/Países Bajos/i.test(es)) esList.push('Países Bajos', 'Holanda');
  if (/Suiza/i.test(es)) esList.push('Suiza');
  if (/Corea del Sur/i.test(es)) esList.push('Corea del Sur');
  if (/República Checa/i.test(es)) esList.push('República Checa', 'Chequia');
  if (/Rusia/i.test(es)) esList.push('Rusia');
  return { en: enList, es: esList };
}

function anyNeedle(text, needles) {
  const h = wd.norm(text);
  if (!h) return false;
  return needles.some((n) => {
    const needle = wd.norm(n);
    return needle && h.includes(needle);
  });
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const q = `SELECT ?item ?itemEn ?itemEs ?country ?countryEn ?countryEs ?sl ?enwiki ?eswiki WHERE {
    ?item wdt:P1435 wd:Q9259; wdt:P17 ?country; wikibase:sitelinks ?sl.
    FILTER(?sl > 20)
    ?item rdfs:label ?itemEn. FILTER(lang(?itemEn)="en")
    ?item rdfs:label ?itemEs. FILTER(lang(?itemEs)="es")
    ?country rdfs:label ?countryEn. FILTER(lang(?countryEn)="en")
    ?country rdfs:label ?countryEs. FILTER(lang(?countryEs)="es")
    OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
  } ORDER BY DESC(?sl) LIMIT 450`;
  const data = await fetch.wikidataQuery('heritage_sites', q, snapOpts);
  const rows = wd.bindings(data);
  const accessedAt = DATE;

  const pageList = [];
  const pre = [];
  for (const r of rows) {
    const qid = wd.qid(r.item);
    const siteEn = String(r.itemEn || '').trim();
    const siteEs = String(r.itemEs || '').trim();
    const countryEn = String(r.countryEn || '').trim();
    const countryEs = String(r.countryEs || '').trim();
    const enTitle = wd.wikiTitle(r.enwiki);
    const esTitle = wd.wikiTitle(r.eswiki);
    const sl = Number(r.sl) || 0;
    if (!qid || !siteEn || !siteEs || !countryEn || !countryEs) continue;
    if (lib.normalizeText(siteEn) === lib.normalizeText(countryEn) && lib.normalizeText(siteEs) === lib.normalizeText(countryEs)) continue;
    if (!enTitle || !esTitle) continue;
    pre.push({ qid, siteEn, siteEs, countryQ: wd.qid(r.country), countryEn, countryEs, enTitle, esTitle, sl, enwiki: r.enwiki, eswiki: r.eswiki });
    if (pageList.length < 900) {
      pageList.push({ lang: 'en', title: enTitle });
      pageList.push({ lang: 'es', title: esTitle });
    }
  }
  let extracts = {};
  try {
    extracts = await fetch.wikipediaExtracts('heritage', pageList, snapOpts);
  } catch (err) {
    if (o.refresh) throw err;
    extracts = fetch.requireSnapshot('wikipedia-heritage', snapOpts).data;
  }

  const facts = [];
  const candidates = [];
  const uncertain = [];
  const verifiedSites = [];
  for (const p of pre) {
    const enText = wd.extractFor(extracts, 'en', p.enTitle);
    const esText = wd.extractFor(extracts, 'es', p.esTitle);
    if (!enText || !esText) continue; // missing extract is not a verified fact (and not "uncertain" — it's not used)
    const needles = needlesFor(p.countryEn, p.countryEs);
    const pass = anyNeedle(enText, needles.en) && anyNeedle(esText, needles.es);
    const factId = 'heritage:' + p.qid + ':country';
    facts.push({
      id: factId, dataset: 'heritage', category: 'landmark',
      entity: core.b(p.siteEn, p.siteEs), property: 'country',
      value: core.b(p.countryEn, p.countryEs),
      sources: [
        { sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/' + p.qid, license: 'CC0-1.0' },
        { sourceId: 'wikipedia', url: p.enwiki, license: 'CC-BY-SA-4.0' },
        { sourceId: 'wikipedia', url: p.eswiki, license: 'CC-BY-SA-4.0' }
      ],
      crossCheck: core.check('wikipedia-en-es-country-mention', pass, pass ? 'EN and ES Wikipedia extracts mention ' + p.countryEn + ' / ' + p.countryEs : 'country not confirmed in both Wikipedia extracts'),
      accessedAt
    });
    if (!pass) {
      uncertain.push({
        id: factId, dataset: 'heritage', category: 'landmark',
        reason: 'country claim not corroborated in both EN and ES Wikipedia extracts',
        detail: p.siteEn + ' (' + p.siteEs + ') -> ' + p.countryEn + ' / ' + p.countryEs,
        source: 'https://www.wikidata.org/wiki/' + p.qid
      });
      continue;
    }
    verifiedSites.push(Object.assign({}, p, { wdUrl: 'https://www.wikidata.org/wiki/' + p.qid }));
  }

  const countryPool = Array.from(new Map(verifiedSites.map((s) => [s.countryQ, { q: s.countryQ, en: s.countryEn, es: s.countryEs }])).values());
  const byCountry = new Map();
  verifiedSites.forEach((s) => {
    const arr = byCountry.get(s.countryQ) || [];
    arr.push(s);
    byCountry.set(s.countryQ, arr);
  });

  function claims(s) {
    return [
      { sourceId: 'wikidata', url: s.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'wikipedia', url: s.enwiki, license: 'CC-BY-SA-4.0' },
      { sourceId: 'wikipedia', url: s.eswiki, license: 'CC-BY-SA-4.0' }
    ];
  }
  function meta(o2) {
    return Object.assign({ dataset: 'heritage', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }
  const hash = lib.hash8;
  function primaryCat(s) {
    const n = parseInt(hash('heritage-cat:' + s.qid).slice(0, 2), 16) % 3;
    return ['landmark', 'geography', 'world'][n];
  }

  /* ---------- MC: country of a site ---------- */
  for (const s of verifiedSites) {
    const others = countryPool.filter((c) => c.q !== s.countryQ);
    const distractors = lib.shuffle(others, lib.seededRng('herit:' + s.qid)).slice(0, 8).map((c) => core.b(c.en, c.es));
    if (distractors.length < 3) continue;
    const cat = primaryCat(s);
    const item = core.makeMc(meta({
      factKey: 'heritage:' + s.qid + ':country', factId: 'heritage:' + s.qid + ':country',
      template: 'site-country', category: cat, categories: ['landmark', 'geography', 'world'],
      difficulty: s.sl >= 80 ? 1 : s.sl >= 40 ? 2 : 3,
      source: s.wdUrl, source2: s.enwiki,
      sourceTitle: core.b('Wikidata — ' + s.siteEn + ' (UNESCO World Heritage)', 'Wikidata — ' + s.siteEs + ' (Patrimonio Mundial)'),
      question: core.b('In which country is ' + s.siteEn + '?', '¿En qué país está ' + s.siteEs + '?'),
      variants: [core.b('Where would you find the UNESCO site ' + s.siteEn + '?', '¿En qué país se encuentra el sitio ' + s.siteEs + '?')],
      correct: core.b(s.countryEn, s.countryEs),
      distractors,
      explain: core.b(
        s.siteEn + ' is a UNESCO World Heritage Site in ' + s.countryEn + '.',
        s.siteEs + ' es un sitio del Patrimonio Mundial de la UNESCO en ' + s.countryEs + '.'
      ),
      claims: claims(s),
      crossCheck: { method: 'wikipedia-en-es-country-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: sites in a country (countries with >= 4 verified sites) ---------- */
  for (const [countryQ, sites] of Array.from(byCountry.entries()).sort((a, b) => b[1].length - a[1].length)) {
    if (sites.length < 4) continue;
    const c = sites[0];
    const shuffled = lib.shuffle(sites, lib.seededRng('herit-multi:' + countryQ));
    const yes = shuffled.slice(0, 2);
    const otherCountries = verifiedSites.filter((x) => x.countryQ !== countryQ);
    const no = lib.shuffle(otherCountries, lib.seededRng('herit-multi-no:' + countryQ)).slice(0, 2);
    if (no.length < 2) continue;
    const options = yes.map((x) => ({ text: core.b(x.siteEn, x.siteEs), isCorrect: true }))
      .concat(no.map((x) => ({ text: core.b(x.siteEn, x.siteEs), isCorrect: false })));
    const item = core.makeMulti(meta({
      factKey: 'multi:heritage:' + countryQ, template: 'sites-in-country', category: 'landmark', categories: ['landmark', 'geography', 'world'],
      difficulty: 2,
      source: 'https://www.wikidata.org/wiki/' + countryQ, source2: yes[0].enwiki,
      sourceTitle: core.b('Wikidata — World Heritage Sites in ' + c.countryEn, 'Wikidata — Patrimonio de la Humanidad en ' + c.countryEs),
      question: core.b('Which of these UNESCO World Heritage Sites are in ' + c.countryEn + '?', '¿Cuáles de estos sitios del Patrimonio Mundial están en ' + c.countryEs + '?'),
      options,
      explain: core.b(
        yes[0].siteEn + ' and ' + yes[1].siteEn + ' are in ' + c.countryEn + '; the other sites are elsewhere.',
        yes[0].siteEs + ' y ' + yes[1].siteEs + ' están en ' + c.countryEs + '; los otros sitios están en otros países.'
      ),
      claims: claims(yes[0]),
      crossCheck: { method: 'wikipedia-en-es-country-mention', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: all verified sites in a country (>= 12) ---------- */
  const rarityCountries = Array.from(byCountry.entries()).filter(([, sites]) => sites.length >= 12)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 16);
  for (const [countryQ, sites] of rarityCountries) {
    const c = sites[0];
    const sorted = sites.slice().sort((a, b) => b.sl - a.sl || a.qid.localeCompare(b.qid));
    const answers = sorted.map((s, i) => {
      const qpos = i / sorted.length;
      const tier = qpos < 0.25 ? 2 : qpos < 0.5 ? 3 : qpos < 0.75 ? 4 : 5;
      return { en: s.siteEn, es: s.siteEs, tier };
    });
    const item = core.makeRarity(meta({
      factKey: 'rarity:heritage:' + countryQ, template: 'sites-of-country', category: 'landmark', categories: ['landmark', 'geography', 'world'],
      difficulty: 2,
      source: 'https://www.wikidata.org/wiki/' + countryQ,
      sourceTitle: core.b('Wikidata — World Heritage Sites in ' + c.countryEn, 'Wikidata — Patrimonio de la Humanidad en ' + c.countryEs),
      prompt: core.b('Name a UNESCO World Heritage Site in ' + c.countryEn + '.', 'Di un sitio del Patrimonio Mundial de la UNESCO en ' + c.countryEs + '.'),
      hint: core.b('There are ' + answers.length + ' valid answers in this dataset.', 'Hay ' + answers.length + ' respuestas válidas en este conjunto.'),
      answers,
      claims: sites.slice(0, 3).map((s) => ({ sourceId: 'wikidata', url: s.wdUrl, license: 'CC0-1.0' })),
      crossCheck: { method: 'complete-verified-list', sources: ['wikidata', 'wikipedia'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'heritage', facts, candidates, uncertain };
}

module.exports = { id: 'heritage', build };
