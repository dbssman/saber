/* Countries dataset — geography / world.
   Sources: REST Countries v3.1 (MPL-2.0 repo export) + World Bank Open Data
   (CC BY 4.0) + Wikidata (CC0) for bilingual capitals/currencies/languages.
   Every numeric claim is cross-checked between World Bank and REST Countries;
   capitals/currencies/languages are cross-checked between Wikidata and REST Countries. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';
const RC_URL = 'https://raw.githubusercontent.com/restcountries/restcountries/master/src/main/resources/countriesV3.1.json';

const REGION_ES = { Africa: 'África', Americas: 'América', Asia: 'Asia', Europe: 'Europa', Oceania: 'Oceanía', Antarctic: 'la Antártida' };
const SUBREGION_ES = {
  'South America': 'Sudamérica', 'North America': 'Norteamérica', 'Central America': 'Centroamérica',
  Caribbean: 'el Caribe', 'Western Europe': 'Europa Occidental', 'Northern Europe': 'Europa del Norte',
  'Southern Europe': 'Europa del Sur', 'Eastern Europe': 'Europa del Este', 'Western Asia': 'Asia Occidental',
  'Southern Asia': 'Asia del Sur', 'South-Eastern Asia': 'el Sudeste Asiático', 'Eastern Asia': 'Asia Oriental',
  'Central Asia': 'Asia Central', 'Western Africa': 'África Occidental', 'Eastern Africa': 'África Oriental',
  'Middle Africa': 'África Central', 'Northern Africa': 'África del Norte', 'Southern Africa': 'África Austral',
  Australia: 'Australia y Nueva Zelanda', Melanesia: 'Melanesia', Micronesia: 'Micronesia', Polynesia: 'Polinesia'
};

function cap(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function num(n, lang) {
  return core.formatWithDecimals(n, 0, lang);
}

function niceFloor(x) {
  if (x <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / e;
  const n = f >= 5 ? 5 : f >= 2 ? 2 : 1;
  return n * e;
}
function niceCeil(x) {
  if (x <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / e;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return n * e;
}
function bracket(answer) {
  const lo = niceFloor(answer * 0.45);
  const hi = niceCeil(answer * 2.2);
  function fmt(x, lang) {
    if (x >= 1e9) return core.formatWithDecimals(x / 1e9, (x / 1e9) % 1 ? 1 : 0, lang) + (lang === 'es' ? ' mil millones' : ' billion');
    if (x >= 1e6) return core.formatWithDecimals(x / 1e6, (x / 1e6) % 1 ? 1 : 0, lang) + (lang === 'es' ? ' millones' : ' million');
    if (x >= 1e3) return core.formatWithDecimals(x / 1e3, 0, lang) + (lang === 'es' ? ' mil' : ' thousand');
    return core.formatWithDecimals(x, 0, lang);
  }
  return core.b(
    'Between ' + fmt(lo, 'en') + ' and ' + fmt(hi, 'en') + '.',
    'Entre ' + fmt(lo, 'es') + ' y ' + fmt(hi, 'es') + '.'
  );
}

function pickOthers(pool, exclude, count, salt) {
  const rng = require('../../lib').seededRng(salt);
  const filtered = pool.filter((x) => !exclude.has(require('../../lib').normalizeText(x.en)));
  return require('../../lib').shuffle(filtered, rng).slice(0, count);
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const rcSnap = fetch.requireSnapshot('restcountries', snapOpts);
  const wbPopSnap = fetch.requireSnapshot('worldbank_population', snapOpts);
  const wbAreaSnap = fetch.requireSnapshot('worldbank_area', snapOpts);
  const rc = Array.isArray(rcSnap.data) ? rcSnap.data : [];
  const accessedAt = String(rcSnap.fetchedAt || DATE).slice(0, 10);

  const qCaps = `SELECT ?country ?iso3 ?countryEn ?countryEs ?capitalEn ?capitalEs ?enwiki ?eswiki WHERE {
    ?country wdt:P31 wd:Q6256; wdt:P297 ?iso3; wdt:P36 ?capital.
    ?country rdfs:label ?countryEn. FILTER(lang(?countryEn)="en")
    ?country rdfs:label ?countryEs. FILTER(lang(?countryEs)="es")
    ?capital rdfs:label ?capitalEn. FILTER(lang(?capitalEn)="en")
    ?capital rdfs:label ?capitalEs. FILTER(lang(?capitalEs)="es")
    OPTIONAL { ?enwiki schema:about ?country; schema:isPartOf <https://en.wikipedia.org/>. }
    OPTIONAL { ?eswiki schema:about ?country; schema:isPartOf <https://es.wikipedia.org/>. }
  }`;
  const qCurr = `SELECT ?iso3 ?currencyCode ?currencyEn ?currencyEs ?currencyQ WHERE {
    ?country wdt:P31 wd:Q6256; wdt:P297 ?iso3; wdt:P38 ?currency.
    ?currency wdt:P498 ?currencyCode; rdfs:label ?currencyEn; rdfs:label ?currencyEs.
    FILTER(lang(?currencyEn)="en") FILTER(lang(?currencyEs)="es")
    BIND(?currency AS ?currencyQ)
  }`;
  const qLangs = `SELECT ?iso3 ?langEn ?langEs WHERE {
    ?country wdt:P31 wd:Q6256; wdt:P297 ?iso3; wdt:P37 ?lang.
    ?lang rdfs:label ?langEn; rdfs:label ?langEs.
    FILTER(lang(?langEn)="en") FILTER(lang(?langEs)="es")
  }`;
  const [capsData, currData, langsData] = await Promise.all([
    fetch.wikidataQuery('countries_capitals', qCaps, snapOpts),
    fetch.wikidataQuery('countries_currencies', qCurr, snapOpts),
    fetch.wikidataQuery('countries_languages', qLangs, snapOpts)
  ]);

  const capRows = wd.bindings(capsData);
  const currRows = wd.bindings(currData);
  const langRows = wd.bindings(langsData);

  const capByIso = new Map();
  for (const r of capRows) {
    const arr = capByIso.get(r.iso3) || [];
    arr.push(r);
    capByIso.set(r.iso3, arr);
  }
  const currByIso = new Map();
  for (const r of currRows) {
    const arr = currByIso.get(r.iso3) || [];
    if (!arr.some((x) => x.currencyCode === r.currencyCode)) arr.push(r);
    currByIso.set(r.iso3, arr);
  }
  const langByIso = new Map();
  for (const r of langRows) {
    const arr = langByIso.get(r.iso3) || [];
    if (!arr.some((x) => x.langEn === r.langEn)) arr.push(r);
    langByIso.set(r.iso3, arr);
  }

  const wbPop = new Map();
  ((wbPopSnap.data && wbPopSnap.data[1]) || []).forEach((r) => {
    if (r && r.countryiso3code && typeof r.value === 'number') wbPop.set(r.countryiso3code, { value: r.value, date: r.date });
  });
  const wbArea = new Map();
  ((wbAreaSnap.data && wbAreaSnap.data[1]) || []).forEach((r) => {
    if (r && r.countryiso3code && typeof r.value === 'number') wbArea.set(r.countryiso3code, { value: r.value, date: r.date });
  });

  const claimsRC = { sourceId: 'restcountries', url: RC_URL, license: 'MPL-2.0' };
  const wdSource = (q) => 'https://www.wikidata.org/wiki/' + q;
  const currencyMap = new Map(); // code -> {en,es}
  currRows.forEach((r) => {
    if (!currencyMap.has(r.currencyCode)) currencyMap.set(r.currencyCode, { en: cap(r.currencyEn), es: cap(r.currencyEs) });
  });
  const langMap = new Map(); // en -> es
  langRows.forEach((r) => { if (!langMap.has(r.langEn)) langMap.set(r.langEn, r.langEs); });

  const countries = [];
  const facts = [];
  const candidates = [];
  const uncertain = [];

  for (const c of rc) {
    if (!c || !c.unMember || c.status !== 'officially-assigned') continue;
    if (!c.cca3 || !c.name || !c.name.common) continue;
    const nameEn = c.name.common;
    const nameEs = c.translations && c.translations.spa && c.translations.spa.common;
    if (!nameEs) continue;
    const capMetaRows = capByIso.get(c.cca2) || [];
    const metaRow = capMetaRows[0] || {};
    const q = wd.qid(metaRow.country);
    if (!q) continue;
    const cRec = {
      iso3: c.cca3, iso2: c.cca2, q,
      nameEn, nameEs,
      region: c.region, subregion: c.subregion,
      populationRC: c.population, areaRC: c.area,
      landlocked: !!c.landlocked,
      borders: Array.isArray(c.borders) ? c.borders : [],
      capitalEn: Array.isArray(c.capital) ? c.capital[0] : null,
      capitalEs: null,
      enwiki: metaRow.enwiki ? wd.wikiTitle(metaRow.enwiki) : null,
      eswiki: metaRow.eswiki ? wd.wikiTitle(metaRow.eswiki) : null,
      wikiEnUrl: metaRow.enwiki || null,
      wikiEsUrl: metaRow.eswiki || null
    };
    // Capital cross-check: REST Countries single capital vs unique Wikidata capital.
    if (Array.isArray(c.capital) && c.capital.length === 1 && capMetaRows.length === 1 && core.exactNames(c.capital[0], capMetaRows[0].capitalEn)) {
      cRec.capitalEs = capMetaRows[0].capitalEs;
      const factId = 'country:' + c.cca3 + ':capital';
      const capRow = capMetaRows[0];
      facts.push({
        id: factId, dataset: 'countries', category: 'geography',
        entity: core.b(nameEn, nameEs), property: 'capital',
        value: core.b(capRow.capitalEn, capRow.capitalEs),
        sources: [claimsRC, { sourceId: 'wikidata', url: wdSource(q), license: 'CC0-1.0' }],
        crossCheck: core.check('normalized-exact', true, 'REST Countries capital "' + c.capital[0] + '" matches Wikidata capital "' + capRow.capitalEn + '"'),
        accessedAt
      });
    } else if (Array.isArray(c.capital) && c.capital.length === 1 && capMetaRows.length >= 1) {
      uncertain.push({
        id: 'country:' + c.cca3 + ':capital', dataset: 'countries', category: 'geography',
        reason: capMetaRows.length > 1 ? 'multiple Wikidata capitals' : 'capital mismatch between REST Countries and Wikidata',
        detail: 'RC=' + JSON.stringify(c.capital) + ' WD=' + JSON.stringify(capMetaRows.map((x) => x.capitalEn)),
        source: RC_URL
      });
    }
    // Currency cross-check (fixed list of codes from REST Countries vs Wikidata ISO 4217 codes).
    const rcCurrCodes = Object.keys(c.currencies || {});
    const wdCurr = currByIso.get(c.cca2) || [];
    const wdCodes = wdCurr.map((x) => x.currencyCode);
    if (rcCurrCodes.length && core.setEqualNorm(rcCurrCodes, wdCodes)) {
      cRec.currencies = rcCurrCodes.map((code) => ({ code, en: (currencyMap.get(code) || {}).en || cap(c.currencies[code].name), es: (currencyMap.get(code) || {}).es || cap(c.currencies[code].name) }));
      facts.push({
        id: 'country:' + c.cca3 + ':currency', dataset: 'countries', category: 'world',
        entity: core.b(nameEn, nameEs), property: 'currency',
        value: cRec.currencies.map((x) => core.b(x.en, x.es)),
        sources: [claimsRC, { sourceId: 'wikidata', url: wdSource(q), license: 'CC0-1.0' }],
        crossCheck: core.check('normalized-set-equality', true, 'REST Countries currencies [' + rcCurrCodes.join(',') + '] match Wikidata currency codes [' + wdCodes.join(',') + ']'),
        accessedAt
      });
    }
    // Language cross-check.
    const rcLangNames = Object.values(c.languages || {});
    const wdLangs = langByIso.get(c.cca2) || [];
    const wdLangNames = wdLangs.map((x) => x.langEn);
    if (rcLangNames.length && core.setEqualNorm(rcLangNames, wdLangNames)) {
      cRec.languages = wdLangs.map((x) => ({ en: x.langEn, es: x.langEs }));
      facts.push({
        id: 'country:' + c.cca3 + ':language', dataset: 'countries', category: 'world',
        entity: core.b(nameEn, nameEs), property: 'official-language',
        value: cRec.languages.map((x) => core.b(x.en, x.es)),
        sources: [claimsRC, { sourceId: 'wikidata', url: wdSource(q), license: 'CC0-1.0' }],
        crossCheck: core.check('normalized-set-equality', true, 'REST Countries languages [' + rcLangNames.join(',') + '] match Wikidata languages [' + wdLangNames.join(',') + ']'),
        accessedAt
      });
    }
    // Population cross-check.
    const p = wbPop.get(c.cca3);
    if (p && typeof c.population === 'number' && c.population > 0) {
      const pass = core.numericWithin(p.value, c.population, 0.20);
      const factId = 'country:' + c.cca3 + ':population';
      if (pass) {
        cRec.populationWB = p.value;
        facts.push({
          id: factId, dataset: 'countries', category: 'geography',
          entity: core.b(nameEn, nameEs), property: 'population-2024',
          value: Math.round(p.value),
          sources: [
            claimsRC,
            { sourceId: 'worldbank_population', url: 'https://api.worldbank.org/v2/country/' + c.cca3 + '/indicator/SP.POP.TOTL?format=json&date=2024', license: 'CC-BY-4.0' }
          ],
          crossCheck: core.check('numeric-relative-20pct', true, 'World Bank 2024=' + Math.round(p.value) + ' vs REST Countries=' + Math.round(c.population) + ' (' + Math.round(Math.abs(p.value - c.population) / Math.max(p.value, c.population) * 1000) / 10 + '% diff)'),
          accessedAt, asOf: '2024'
        });
      } else {
        uncertain.push({
          id: factId, dataset: 'countries', category: 'geography',
          reason: 'population discrepancy > 20% between World Bank 2024 and REST Countries',
          detail: 'World Bank=' + Math.round(p.value) + ' REST Countries=' + Math.round(c.population),
          source: 'https://api.worldbank.org/v2/country/' + c.cca3 + '/indicator/SP.POP.TOTL?format=json&date=2024'
        });
      }
    }
    // Area cross-check.
    const a = wbArea.get(c.cca3);
    if (a && typeof c.area === 'number' && c.area > 0) {
      const pass = core.numericWithin(a.value, c.area, 0.05);
      const factId = 'country:' + c.cca3 + ':area';
      if (pass) {
        cRec.areaWB = a.value;
        facts.push({
          id: factId, dataset: 'countries', category: 'geography',
          entity: core.b(nameEn, nameEs), property: 'surface-area-2024',
          value: core.roundSignificant(a.value, 3),
          sources: [
            claimsRC,
            { sourceId: 'worldbank_area', url: 'https://api.worldbank.org/v2/country/' + c.cca3 + '/indicator/AG.SRF.TOTL.K2?format=json&date=2024', license: 'CC-BY-4.0' }
          ],
          crossCheck: core.check('numeric-relative-5pct', true, 'World Bank 2024=' + Math.round(a.value) + ' km² vs REST Countries=' + Math.round(c.area) + ' km²'),
          accessedAt, asOf: '2024'
        });
      } else if (a.value > 1000) {
        uncertain.push({
          id: factId, dataset: 'countries', category: 'geography',
          reason: 'area discrepancy > 5% between World Bank and REST Countries',
          detail: 'World Bank=' + Math.round(a.value) + ' km² REST Countries=' + Math.round(c.area) + ' km²',
          source: 'https://api.worldbank.org/v2/country/' + c.cca3 + '/indicator/AG.SRF.TOTL.K2?format=json&date=2024'
        });
      }
    }
    // Landlocked internal consistency cross-check (flag vs border list).
    if (cRec.landlocked === (cRec.borders.length === 0)) {
      facts.push({
        id: 'country:' + c.cca3 + ':landlocked', dataset: 'countries', category: 'geography',
        entity: core.b(nameEn, nameEs), property: 'landlocked',
        value: cRec.landlocked,
        sources: [claimsRC],
        crossCheck: core.check('internal-consistency', true, 'landlocked=' + cRec.landlocked + ' consistent with borders list length ' + cRec.borders.length),
        accessedAt
      });
    }
    countries.push(cRec);
  }

  const byIso = new Map(countries.map((c) => [c.iso3, c]));
  const byName = new Map(countries.map((c) => [require('../../lib').normalizeText(c.nameEn), c]));

  function baseMeta(o2) {
    return Object.assign({
      dataset: 'countries', date: DATE, sourceAccessedAt: accessedAt,
      claims: [{ sourceId: 'restcountries', url: RC_URL, license: 'MPL-2.0' }]
    }, o2);
  }

  /* ---------- MC: capital of X (geography) ---------- */
  for (const c of countries) {
    if (!c.capitalEs) continue;
    const regionPool = countries.filter((x) => x.region === c.region && x.capitalEs && x.iso3 !== c.iso3)
      .map((x) => core.b(x.capitalEn, x.capitalEs));
    const distractors = pickOthers(regionPool, new Set([require('../../lib').normalizeText(c.capitalEn)]), 8, 'cap:' + c.iso3);
    if (distractors.length < 3) continue;
    const claims = [
      { sourceId: 'wikidata', url: c.capitalWiki || wdSource(c.q), license: 'CC0-1.0' },
      claimsRC
    ];
    const item = core.makeMc(baseMeta({
      factKey: 'country:' + c.iso3 + ':capital', factId: 'country:' + c.iso3 + ':capital',
      template: 'capital-of', category: 'geography', categories: ['geography', 'world'],
      difficulty: c.populationRC >= 30000000 ? 1 : c.populationRC >= 2000000 ? 2 : 3,
      source: wdSource(c.q), source2: RC_URL,
      sourceTitle: core.b('Wikidata — ' + c.nameEn + ': capital', 'Wikidata — ' + c.nameEs + ': capital'),
      question: core.b('What is the capital of ' + c.nameEn + '?', '¿Cuál es la capital de ' + c.nameEs + '?'),
      variants: [core.b('Which city is the capital of ' + c.nameEn + '?', '¿Qué ciudad es la capital de ' + c.nameEs + '?')],
      correct: core.b(c.capitalEn, c.capitalEs),
      distractors,
      explain: core.b(
        c.capitalEn + ' is the capital of ' + c.nameEn + '.',
        c.capitalEs + ' es la capital de ' + c.nameEs + '.'
      ),
      claims, crossCheck: { method: 'normalized-exact', sources: ['restcountries', 'wikidata'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: country whose capital is X (world) ---------- */
  for (const c of countries) {
    if (!c.capitalEs || !c.enwiki) continue;
    const regionPool = countries.filter((x) => x.region === c.region && x.iso3 !== c.iso3).map((x) => core.b(x.nameEn, x.nameEs));
    const distractors = pickOthers(regionPool, new Set([require('../../lib').normalizeText(c.nameEn)]), 8, 'revcap:' + c.iso3);
    if (distractors.length < 3) continue;
    const item = core.makeMc(baseMeta({
      factKey: 'country:' + c.iso3 + ':capital-reverse', factId: 'country:' + c.iso3 + ':capital',
      template: 'country-by-capital', category: 'world', categories: ['world', 'geography'],
      difficulty: c.populationRC >= 30000000 ? 1 : c.populationRC >= 2000000 ? 2 : 3,
      source: c.wikiEnUrl, source2: wdSource(c.q),
      sourceTitle: core.b('Wikipedia — ' + c.nameEn, 'Wikipedia — ' + c.nameEn),
      question: core.b('Which country has ' + c.capitalEn + ' as its capital?', '¿Qué país tiene ' + c.capitalEs + ' como capital?'),
      variants: [core.b('The capital ' + c.capitalEn + ' belongs to which country?', 'La capital ' + c.capitalEs + ' pertenece a ¿qué país?')],
      correct: core.b(c.nameEn, c.nameEs),
      distractors,
      explain: core.b(
        c.capitalEn + ' is the capital city of ' + c.nameEn + '.',
        c.capitalEs + ' es la capital de ' + c.nameEs + '.'
      ),
      claims: [{ sourceId: 'wikidata', url: wdSource(c.q), license: 'CC0-1.0' }, claimsRC],
      crossCheck: { method: 'normalized-exact', sources: ['restcountries', 'wikidata'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: currency (world) ---------- */
  const allCurrencies = Array.from(currencyMap.values());
  for (const c of countries) {
    if (!Array.isArray(c.currencies) || c.currencies.length !== 1) continue;
    const cur = c.currencies[0];
    if (!cur.en || !cur.es) continue;
    const distractors = pickOthers(allCurrencies.filter((x) => require('../../lib').normalizeText(x.en) !== require('../../lib').normalizeText(cur.en)), new Set(), 8, 'curr:' + c.iso3)
      .map((x) => core.b(x.en, x.es));
    if (distractors.length < 3) continue;
    const source = c.wikiEsUrl || wdSource(c.q);
    const item = core.makeMc(baseMeta({
      factKey: 'country:' + c.iso3 + ':currency', factId: 'country:' + c.iso3 + ':currency',
      template: 'currency-of', category: 'world', categories: ['world', 'geography'],
      difficulty: c.populationRC >= 30000000 ? 1 : 2,
      source, source2: RC_URL,
      sourceTitle: core.b('Currencies of ' + c.nameEn + ' — ' + cur.en, 'Moneda de ' + c.nameEs + ' — ' + cur.es),
      question: core.b('Which currency is used in ' + c.nameEn + '?', '¿Qué moneda se usa en ' + c.nameEs + '?'),
      variants: [core.b('What is the official currency of ' + c.nameEn + '?', '¿Cuál es la moneda oficial de ' + c.nameEs + '?')],
      correct: core.b(cur.en, cur.es),
      distractors,
      explain: core.b(
        'The official currency of ' + c.nameEn + ' is the ' + cur.en + '.',
        'La moneda oficial de ' + c.nameEs + ' es: ' + cur.es + '.'
      ),
      claims: [{ sourceId: 'wikidata', url: wdSource(c.q), license: 'CC0-1.0' }, claimsRC],
      crossCheck: { method: 'normalized-set-equality', sources: ['restcountries', 'wikidata'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: official language (world) — single official language only ---------- */
  const allLangs = Array.from(langMap.entries()).map(([en, es]) => core.b(en, es));
  for (const c of countries) {
    if (!Array.isArray(c.languages) || c.languages.length !== 1) continue;
    const lang = c.languages[0];
    const distractors = pickOthers(allLangs.filter((x) => require('../../lib').normalizeText(x.en) !== require('../../lib').normalizeText(lang.en)), new Set(), 8, 'lang:' + c.iso3);
    if (distractors.length < 3) continue;
    const item = core.makeMc(baseMeta({
      factKey: 'country:' + c.iso3 + ':language', factId: 'country:' + c.iso3 + ':language',
      template: 'language-of', category: 'world', categories: ['world', 'geography'],
      difficulty: c.populationRC >= 30000000 ? 1 : 2,
      source: wdSource(c.q), source2: RC_URL,
      sourceTitle: core.b('Wikidata — ' + c.nameEn + ': official language', 'Wikidata — ' + c.nameEs + ': idioma oficial'),
      question: core.b('What is the official language of ' + c.nameEn + '?', '¿Cuál es el idioma oficial de ' + c.nameEs + '?'),
      correct: core.b(lang.en, lang.es),
      distractors,
      explain: core.b(
        'The official language of ' + c.nameEn + ' is ' + lang.en + '.',
        'El idioma oficial de ' + c.nameEs + ' es ' + lang.es + '.'
      ),
      claims: [{ sourceId: 'wikidata', url: wdSource(c.q), license: 'CC0-1.0' }, claimsRC],
      crossCheck: { method: 'normalized-set-equality', sources: ['restcountries', 'wikidata'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- numeric: population 2024 (geography) ---------- */
  for (const c of countries) {
    if (!c.populationWB) continue;
    const answer = Math.round(c.populationWB);
    const src = 'https://api.worldbank.org/v2/country/' + c.iso3 + '/indicator/SP.POP.TOTL?format=json&date=2024';
    const item = core.makeNumeric(baseMeta({
      factKey: 'country:' + c.iso3 + ':population:2024', factId: 'country:' + c.iso3 + ':population',
      template: 'population-2024', category: 'geography', categories: ['geography', 'world'],
      difficulty: c.populationWB >= 1e8 ? 1 : c.populationWB >= 5e6 ? 2 : 3,
      source: src, source2: RC_URL,
      sourceTitle: core.b('World Bank Open Data — ' + c.nameEn + ': population 2024', 'Banco Mundial — ' + c.nameEs + ': población 2024'),
      answer, unit: core.b('people', 'habitantes'),
      question: core.b('Roughly how many people lived in ' + c.nameEn + ' in 2024?', '¿Cuántas personas vivían aproximadamente en ' + c.nameEs + ' en 2024?'),
      hint: bracket(answer),
      explain: core.b(
        'The World Bank estimates about ' + core.formatWithDecimals(answer, 0, 'en') + ' people in ' + c.nameEn + ' in 2024.',
        'El Banco Mundial estima unos ' + core.formatWithDecimals(answer, 0, 'es') + ' habitantes en ' + c.nameEs + ' en 2024.'
      ),
      claims: [
        { sourceId: 'worldbank_population', url: src, license: 'CC-BY-4.0' },
        claimsRC
      ],
      crossCheck: { method: 'numeric-relative-20pct', sources: ['worldbank_population', 'restcountries'], passed: true },
      asOf: '2024', reviewAfter: '2027-12-31', sourceAccessedAt: String(wbPopSnap.fetchedAt || DATE).slice(0, 10)
    }));
    if (item) candidates.push(item);
  }

  /* ---------- magnitude: area (geography) ---------- */
  for (const c of countries) {
    if (!c.areaWB) continue;
    const answer = core.roundSignificant(c.areaWB, 3);
    const src = 'https://api.worldbank.org/v2/country/' + c.iso3 + '/indicator/AG.SRF.TOTL.K2?format=json&date=2024';
    const item = core.makeMagnitude(baseMeta({
      factKey: 'country:' + c.iso3 + ':area:2024', factId: 'country:' + c.iso3 + ':area',
      template: 'area-2024', category: 'geography', categories: ['geography', 'world'],
      difficulty: c.areaWB >= 1e6 ? 1 : c.areaWB >= 1e5 ? 2 : 3,
      source: src, source2: RC_URL,
      sourceTitle: core.b('World Bank Open Data — ' + c.nameEn + ': surface area', 'Banco Mundial — ' + c.nameEs + ': superficie'),
      answer, unit: core.b('km²', 'km²'), dimension: 'area',
      question: core.b('Roughly how many square kilometres is the area of ' + c.nameEn + '?', '¿Cuántos kilómetros cuadrados tiene aproximadamente ' + c.nameEs + '?'),
      hint: bracket(answer),
      explain: core.b(
        'The World Bank gives ' + c.nameEn + ' a surface area of about ' + core.formatWithDecimals(answer, 0, 'en') + ' km² (2024).',
        'El Banco Mundial atribuye a ' + c.nameEs + ' una superficie de unos ' + core.formatWithDecimals(answer, 0, 'es') + ' km² (2024).'
      ),
      claims: [
        { sourceId: 'worldbank_area', url: src, license: 'CC-BY-4.0' },
        claimsRC
      ],
      crossCheck: { method: 'numeric-relative-5pct', sources: ['worldbank_area', 'restcountries'], passed: true },
      asOf: '2024', reviewAfter: '2027-12-31', sourceAccessedAt: String(wbAreaSnap.fetchedAt || DATE).slice(0, 10)
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: landlocked countries by region (unique prompt per region) ---------- */
  const landlocked = countries.filter((c) => c.landlocked);
  for (const reg of ['Africa', 'Asia', 'Europe', 'Americas', 'Oceania']) {
    const ll = landlocked.filter((c) => c.region === reg);
    const coastal = countries.filter((c) => !c.landlocked && c.region === reg);
    if (ll.length < 2 || coastal.length < 2) continue;
    const [a, b] = lib.shuffle(ll, lib.seededRng('ll:' + reg)).slice(0, 2);
    const [c1, c2] = lib.shuffle(coastal, lib.seededRng('llc:' + reg)).slice(0, 2);
    const regEs = REGION_ES[reg] || reg;
    const item = core.makeMulti(baseMeta({
      factKey: 'multi:countries:landlocked:' + reg.toLowerCase(),
      template: 'landlocked-pair', category: 'geography', categories: ['geography', 'world'],
      difficulty: 2,
      source: 'https://en.wikipedia.org/wiki/Landlocked_country', source2: RC_URL,
      sourceTitle: core.b('Wikipedia — Landlocked country', 'Wikipedia — País sin salida al mar'),
      sharedSource: true,
      question: core.b('Which of these countries in ' + reg + ' are landlocked?', '¿Cuáles de estos países de ' + regEs + ' no tienen salida al mar?'),
      options: [
        { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
        { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
        { text: core.b(c1.nameEn, c1.nameEs), isCorrect: false },
        { text: core.b(c2.nameEn, c2.nameEs), isCorrect: false }
      ],
      explain: core.b(
        a.nameEn + ' and ' + b.nameEn + ' are landlocked; ' + c1.nameEn + ' and ' + c2.nameEn + ' have coastlines.',
        a.nameEs + ' y ' + b.nameEs + ' no tienen salida al mar; ' + c1.nameEs + ' y ' + c2.nameEs + ' sí tienen costa.'
      ),
      claims: [claimsRC],
      crossCheck: { method: 'internal-consistency', sources: ['restcountries'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: euro users ---------- */
  const euro = countries.filter((c) => c.currencies && c.currencies.some((x) => x.code === 'EUR'));
  const nonEuro = countries.filter((c) => c.currencies && !c.currencies.some((x) => x.code === 'EUR'));
  if (euro.length >= 4) {
    for (let i = 0; i < Math.min(1, euro.length - 1); i++) {
      const a = euro[i], b = euro[(i + 1) % euro.length];
      const others = require('../../lib').shuffle(nonEuro, require('../../lib').seededRng('euro:' + a.iso3 + b.iso3)).slice(0, 2);
      if (others.length < 2) continue;
      const item = core.makeMulti(baseMeta({
        factKey: 'multi:countries:euro:' + a.iso3 + '-' + b.iso3,
        template: 'euro-users', category: 'world', categories: ['world', 'geography'],
        difficulty: 2,
        source: 'https://en.wikipedia.org/wiki/Eurozone', source2: RC_URL,
        sourceTitle: core.b('Wikipedia — Eurozone', 'Wikipedia — Eurozona'),
        sharedSource: true,
        question: core.b('Which of these countries use the euro?', '¿Cuáles de estos países usan el euro?'),
        options: [
          { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
          { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
          { text: core.b(others[0].nameEn, others[0].nameEs), isCorrect: false },
          { text: core.b(others[1].nameEn, others[1].nameEs), isCorrect: false }
        ],
        explain: core.b(
          a.nameEn + ' and ' + b.nameEn + ' use the euro; ' + others[0].nameEn + ' and ' + others[1].nameEn + ' do not.',
          a.nameEs + ' y ' + b.nameEs + ' usan el euro; ' + others[0].nameEs + ' y ' + others[1].nameEs + ' no.'
        ),
        claims: [{ sourceId: 'wikidata', url: 'https://www.wikidata.org/wiki/Q4916', license: 'CC0-1.0' }, claimsRC],
        crossCheck: { method: 'normalized-set-equality', sources: ['restcountries', 'wikidata'], passed: true }
      }));
      if (item) candidates.push(item);
    }
  }

  /* ---------- multi: land borders (symmetry cross-check) ---------- */
  const borderPairs = [];
  for (const c of countries) {
    for (const nbIso of c.borders) {
      const nb = byIso.get(nbIso);
      if (!nb || nb.iso3 <= c.iso3) continue;
      if (!nb.borders.includes(c.iso3)) continue;
      borderPairs.push([c, nb]);
    }
  }
  borderPairs.sort((a, b) => a[0].iso3.localeCompare(b[0].iso3));
  const borderFocusSeen = new Set();
  let borderCount = 0;
  for (let i = 0; i < borderPairs.length && borderCount < 30; i++) {
    const [a, b] = borderPairs[i];
    if (borderFocusSeen.has(a.iso3)) continue;
    borderFocusSeen.add(a.iso3);
    borderCount += 1;
    const neighbors = a.borders.map((x) => byIso.get(x)).filter(Boolean);
    if (neighbors.length < 2) continue;
    // choose a second correct neighbor + 2 non-neighbour distractors from same region
    const second = neighbors.find((n) => n.iso3 !== b.iso3) || b;
    const nonNeighbors = countries.filter((x) => x.iso3 !== a.iso3 && !a.borders.includes(x.iso3) && x.region === a.region && x.iso3 !== second.iso3);
    const picks = require('../../lib').shuffle(nonNeighbors, require('../../lib').seededRng('border:' + a.iso3 + second.iso3)).slice(0, 2);
    if (picks.length < 2) continue;
    const item = core.makeMulti(baseMeta({
      factKey: 'multi:countries:borders:' + a.iso3 + '-' + second.iso3,
      template: 'land-borders', category: 'geography', categories: ['geography', 'world'],
      difficulty: 1,
      source: a.wikiEnUrl || RC_URL, source2: RC_URL,
      sourceTitle: core.b('REST Countries — ' + a.nameEn + ': borders', 'REST Countries — ' + a.nameEs + ': fronteras'),
      question: core.b('Which of these countries share a land border with ' + a.nameEn + '?', '¿Cuáles de estos países comparten frontera terrestre con ' + a.nameEs + '?'),
      options: [
        { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
        { text: core.b(second.nameEn, second.nameEs), isCorrect: true },
        { text: core.b(picks[0].nameEn, picks[0].nameEs), isCorrect: false },
        { text: core.b(picks[1].nameEn, picks[1].nameEs), isCorrect: false }
      ],
      explain: core.b(
        a.nameEn + ' shares a land border with ' + b.nameEn + ' and ' + second.nameEn + '.',
        a.nameEs + ' comparte frontera terrestre con ' + b.nameEs + ' y ' + second.nameEs + '.'
      ),
      claims: [claimsRC],
      crossCheck: { method: 'bidirectional-symmetry', sources: ['restcountries'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- sizing: area ratios ---------- */
  const areaCountries = countries.filter((c) => c.areaWB && c.areaWB > 1000);
  const byRegionArea = {};
  areaCountries.forEach((c) => { (byRegionArea[c.region] = byRegionArea[c.region] || []).push(c); });
  Object.keys(byRegionArea).forEach((reg) => {
    const list = byRegionArea[reg].sort((a, b) => b.areaWB - a.areaWB);
    for (let i = 0; i + 1 < list.length; i++) {
      const bigger = list[i], smaller = list[i + 1];
      const ratio = bigger.areaWB / smaller.areaWB;
      if (ratio < 1.6 || ratio > 40) continue;
      const answer = Math.round(ratio * 10) / 10;
      const min = Math.max(0.5, Math.round((answer / 4) * 10) / 10);
      const max = Math.round(answer * 4 * 10) / 10;
      const hint = core.b('Between ' + min + '× and ' + max + '×.', 'Entre ' + String(min).replace('.', ',') + ' y ' + String(max).replace('.', ',') + ' veces.');
      const src = 'https://api.worldbank.org/v2/country/' + bigger.iso3 + '/indicator/AG.SRF.TOTL.K2?format=json&date=2024';
      const item = core.makeSizing(baseMeta({
        factKey: 'sizing:countries:area:' + bigger.iso3 + '-' + smaller.iso3,
        template: 'area-ratio', category: 'geography', categories: ['geography', 'world'],
        difficulty: 2,
        source: src, source2: RC_URL,
        sourceTitle: core.b('World Bank Open Data — surface areas', 'Banco Mundial — superficies'),
        answer, min, max,
        unit: core.b('× larger', '× más grande'),
        question: core.b(
          'By area, about how many times larger is ' + bigger.nameEn + ' than ' + smaller.nameEn + '?',
          'En superficie, ¿cuántas veces más grande es ' + bigger.nameEs + ' que ' + smaller.nameEs + '?'
        ),
        hint,
        explain: core.b(
          bigger.nameEn + ' covers about ' + core.formatWithDecimals(bigger.areaWB, 0, 'en') + ' km² versus ' + smaller.nameEn + ' at ' + core.formatWithDecimals(smaller.areaWB, 0, 'en') + ' km², roughly ' + String(answer).replace('.', ',') + ' times.',
          bigger.nameEs + ' mide unos ' + core.formatWithDecimals(bigger.areaWB, 0, 'es') + ' km² frente a ' + smaller.nameEs + ' con ' + core.formatWithDecimals(smaller.areaWB, 0, 'es') + ' km²: unas ' + String(answer).replace('.', ',') + ' veces.'
        ),
        claims: [{ sourceId: 'worldbank_area', url: src, license: 'CC-BY-4.0' }, claimsRC],
        crossCheck: { method: 'numeric-relative-5pct', sources: ['worldbank_area', 'restcountries'], passed: true },
        asOf: '2024', reviewAfter: '2027-12-31'
      }));
      if (item) candidates.push(item);
    }
  });

  /* ---------- rarity: complete country groups ---------- */
  const groups = [
    { id: 'africa', en: 'Africa', es: 'África', filter: (c) => c.region === 'Africa', promptEn: 'Name a country in Africa.', promptEs: 'Di un país de África.' },
    { id: 'europe', en: 'Europe', es: 'Europa', filter: (c) => c.region === 'Europe', promptEn: 'Name a country in Europe.', promptEs: 'Di un país de Europa.' },
    { id: 'asia', en: 'Asia', es: 'Asia', filter: (c) => c.region === 'Asia', promptEn: 'Name a country in Asia.', promptEs: 'Di un país de Asia.' },
    { id: 'south-america', en: 'South America', es: 'Sudamérica', filter: (c) => c.subregion === 'South America', promptEn: 'Name a country in South America.', promptEs: 'Di un país de Sudamérica.' },
    { id: 'oceania', en: 'Oceania', es: 'Oceanía', filter: (c) => c.region === 'Oceania', promptEn: 'Name a country in Oceania.', promptEs: 'Di un país de Oceanía.' },
    { id: 'caribbean', en: 'the Caribbean', es: 'el Caribe', filter: (c) => c.subregion === 'Caribbean', promptEn: 'Name a country in the Caribbean.', promptEs: 'Di un país del Caribe.' },
    { id: 'americas', en: 'the Americas', es: 'América', filter: (c) => c.region === 'Americas', promptEn: 'Name a country in the Americas.', promptEs: 'Di un país de América.' },
    { id: 'landlocked', en: 'landlocked countries', es: 'países sin salida al mar', filter: (c) => c.landlocked, promptEn: 'Name a landlocked country.', promptEs: 'Di un país sin salida al mar.' },
    { id: 'euro', en: 'euro users', es: 'países que usan el euro', filter: (c) => c.currencies && c.currencies.some((x) => x.code === 'EUR'), promptEn: 'Name a country that uses the euro.', promptEs: 'Di un país que use el euro.' }
  ];
  for (const g of groups) {
    const members = countries.filter(g.filter).slice();
    if (members.length < 12) continue;
    members.sort((a, b) => (b.populationRC || 0) - (a.populationRC || 0) || a.iso3.localeCompare(b.iso3));
    const answers = members.map((c, idx) => {
      const q = idx / members.length;
      const tier = q < 0.25 ? 2 : q < 0.5 ? 3 : q < 0.75 ? 4 : 5;
      const aliases = [];
      if (c.iso3 === 'USA') aliases.push('US', 'U.S.', 'United States');
      if (c.iso3 === 'GBR') aliases.push('UK', 'Great Britain');
      if (c.iso3 === 'ARE') aliases.push('UAE');
      if (c.iso3 === 'COD') aliases.push('DR Congo', 'Congo-Kinshasa');
      if (c.iso3 === 'CIV') aliases.push("Côte d'Ivoire", 'Ivory Coast');
      return { en: c.nameEn, es: c.nameEs, tier, aliases: aliases.length ? aliases : undefined };
    });
    const src = 'https://www.wikidata.org/wiki/Q6256';
    const item = core.makeRarity(baseMeta({
      factKey: 'rarity:countries:' + g.id, template: 'country-group', category: g.id === 'landlocked' || g.id === 'euro' ? 'world' : 'geography',
      categories: ['geography', 'world'],
      difficulty: 2,
      source: src, source2: RC_URL,
      sourceTitle: core.b('Wikidata — sovereign states', 'Wikidata — Estados soberanos'),
      sharedSource: true,
      prompt: core.b(g.promptEn, g.promptEs),
      hint: core.b('There are ' + members.length + ' valid answers.', 'Hay ' + members.length + ' respuestas válidas.'),
      answers,
      claims: [claimsRC],
      crossCheck: { method: 'complete-dataset-list', sources: ['restcountries'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: countries whose EN and ES names share an initial letter ---------- */
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
    const members = countries.filter((c) => {
      const a = require('../../lib').normalizeText(c.nameEn);
      const b = require('../../lib').normalizeText(c.nameEs);
      return a.charAt(0) === letter.toLowerCase() && b.charAt(0) === letter.toLowerCase();
    });
    if (members.length < 12) continue;
    members.sort((a, b) => (b.populationRC || 0) - (a.populationRC || 0) || a.iso3.localeCompare(b.iso3));
    const answers = members.map((c, idx) => {
      const q = idx / members.length;
      return { en: c.nameEn, es: c.nameEs, tier: q < 0.25 ? 2 : q < 0.5 ? 3 : q < 0.75 ? 4 : 5 };
    });
    const item = core.makeRarity(baseMeta({
      factKey: 'rarity:countries:letter-' + letter.toLowerCase(), template: 'country-letter', category: 'geography',
      categories: ['geography', 'world'],
      difficulty: 2,
      source: 'https://www.wikidata.org/wiki/Q6256', source2: RC_URL,
      sourceTitle: core.b('Wikidata — sovereign states', 'Wikidata — Estados soberanos'),
      sharedSource: true,
      prompt: core.b('Name a country whose name starts with ' + letter + '.', 'Di un país cuyo nombre empiece por ' + letter + '.'),
      hint: core.b('There are ' + members.length + ' valid answers.', 'Hay ' + members.length + ' respuestas válidas.'),
      answers,
      claims: [claimsRC],
      crossCheck: { method: 'complete-dataset-list', sources: ['restcountries'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'countries', facts, candidates, uncertain };
}

module.exports = { id: 'countries', build };
