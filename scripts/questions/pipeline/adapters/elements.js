/* Chemical elements dataset — science.
   Sources: PubChem Periodic Table JSON (NIH/NLM, public domain) + Wikidata
   (CC0, bilingual EN/ES names and atomic mass). Atomic number and symbol are
   cross-checked element-by-element between PubChem and Wikidata; sizing ratios
   use atomic weights agree within 1% across both sources. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';

const GROUP = {
  'Nonmetal': { slug: 'nonmetal', enPl: 'nonmetals', esPl: 'no metales' },
  'Noble gas': { slug: 'noble-gas', enPl: 'noble gases', esPl: 'gases nobles' },
  'Alkali metal': { slug: 'alkali-metal', enPl: 'alkali metals', esPl: 'metales alcalinos' },
  'Alkaline earth metal': { slug: 'alkaline-earth-metal', enPl: 'alkaline earth metals', esPl: 'metales alcalinos térreos' },
  'Metalloid': { slug: 'metalloid', enPl: 'metalloids', esPl: 'metaloides' },
  'Halogen': { slug: 'halogen', enPl: 'halogens', esPl: 'halógenos' },
  'Post-transition metal': { slug: 'post-transition-metal', enPl: 'post-transition metals', esPl: 'metales postransicionales' },
  'Transition metal': { slug: 'transition-metal', enPl: 'transition metals', esPl: 'metales de transición' },
  'Lanthanide': { slug: 'lanthanide', enPl: 'lanthanides', esPl: 'lantánidos' },
  'Actinide': { slug: 'actinide', enPl: 'actinides', esPl: 'actínidos' }
};

const ONE_LETTER_TIER = { H: 2, C: 2, N: 2, O: 2, S: 2, F: 2, P: 2, K: 3, I: 3, B: 3, U: 4, V: 4, W: 4, Y: 5 };

function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function fmtEs(n, dec) { return core.formatWithDecimals(n, dec, 'es'); }
function fmtEn(n, dec) { return core.formatWithDecimals(n, dec, 'en'); }

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const ptSnap = fetch.requireSnapshot('pubchem_elements', snapOpts);
  const accessedAt = String(ptSnap.fetchedAt || DATE).slice(0, 10);
  const table = ptSnap.data.Table;
  const cols = table.Columns.Column;
  const pubchems = table.Row.map((r) => {
    const obj = {};
    cols.forEach((c, i) => { obj[c] = r.Cell[i]; });
    return {
      Z: Number(obj.AtomicNumber),
      symbol: String(obj.Symbol || '').trim(),
      nameEn: String(obj.Name || '').trim(),
      weight: Number(obj.AtomicWeight),
      group: String(obj.GroupBlock || '').trim(),
      year: Number(obj.YearDiscovered)
    };
  }).filter((e) => Number.isInteger(e.Z) && e.Z >= 1 && e.Z <= 118 && e.symbol);

  const qEl = `SELECT ?el ?en ?es ?symbol ?number ?mass WHERE {
    ?el wdt:P31 wd:Q11344; wdt:P246 ?symbol; wdt:P1086 ?number; rdfs:label ?en; rdfs:label ?es.
    FILTER(lang(?en)="en") FILTER(lang(?es)="es")
    OPTIONAL { ?el wdt:P2067 ?mass. }
  }`;
  const data = await fetch.wikidataQuery('elements', qEl, snapOpts);
  const rows = wd.bindings(data);
  const wdBySymbol = new Map();
  for (const r of rows) {
    const sym = String(r.symbol || '').trim();
    if (!sym || !ONE_LETTER_TIER) { /* keep */ }
    if (!wdBySymbol.has(sym)) {
      wdBySymbol.set(sym, { q: wd.qid(r.el), en: r.en, es: r.es, symbol: sym, Z: Number(r.number), mass: r.mass ? Number(r.mass) : null });
    }
  }

  const facts = [];
  const candidates = [];
  const uncertain = [];
  const elements = [];
  for (const p of pubchems) {
    const w = wdBySymbol.get(p.symbol);
    const nameEs = w && w.es ? cap(w.es) : null;
    if (!w || !nameEs || !w.en) {
      uncertain.push({
        id: 'element:' + p.symbol + ':identity', dataset: 'elements', category: 'science',
        reason: 'missing Wikidata EN/ES label or symbol match',
        detail: 'PubChem ' + p.symbol + ' (' + p.nameEn + ') has no matching Wikidata element row',
        source: 'https://pubchem.ncbi.nlm.nih.gov/element/' + p.Z
      });
      continue;
    }
    const okIdentity = w.symbol === p.symbol && w.Z === p.Z;
    if (!okIdentity) {
      uncertain.push({
        id: 'element:' + p.symbol + ':identity', dataset: 'elements', category: 'science',
        reason: 'atomic number/symbol mismatch between PubChem and Wikidata',
        detail: 'PubChem ' + p.Z + ' ' + p.symbol + ' vs Wikidata ' + w.Z + ' ' + w.symbol,
        source: 'https://pubchem.ncbi.nlm.nih.gov/element/' + p.Z
      });
      continue;
    }
    const nameEn = p.nameEn;
    const pubchemUrl = 'https://pubchem.ncbi.nlm.nih.gov/element/' + p.Z;
    const wdUrl = 'https://www.wikidata.org/wiki/' + w.q;
    const massOk = p.weight > 0 && w.mass !== null && w.mass > 0 && core.numericWithin(p.weight, w.mass, 0.01);
    const el = { Z: p.Z, symbol: p.symbol, nameEn, nameEs, weight: p.weight, wdMass: w.mass, massOk, group: p.group, year: p.year, q: w.q, pubchemUrl, wdUrl };
    elements.push(el);
    facts.push({
      id: 'element:' + p.symbol + ':identity', dataset: 'elements', category: 'science',
      entity: core.b(nameEn, nameEs), property: 'symbol+atomic-number',
      value: { symbol: p.symbol, atomicNumber: p.Z },
      sources: [
        { sourceId: 'pubchem_elements', url: pubchemUrl, license: 'Public domain (US Gov)' },
        { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' }
      ],
      crossCheck: core.check('exact-match', true, 'PubChem and Wikidata agree on symbol ' + p.symbol + ' and atomic number ' + p.Z),
      accessedAt
    });
  }

  const bySymbol = new Map(elements.map((e) => [e.symbol, e]));
  const hasGroups = new Set(elements.map((e) => e.group));

  /* ---------- MC: symbol for element name ---------- */
  for (const e of elements) {
    const distractors = lib.shuffle(elements.filter((x) => x.symbol !== e.symbol && Math.abs(x.Z - e.Z) <= 12).map((x) => core.b(x.symbol, x.symbol)), lib.seededRng('elsym:' + e.symbol))
      .concat(lib.shuffle(elements.filter((x) => x.symbol !== e.symbol).map((x) => core.b(x.symbol, x.symbol)), lib.seededRng('elsym2:' + e.symbol)))
      .slice(0, 8);
    const item = core.makeMc({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'element:' + e.symbol + ':symbol-from-name', factId: 'element:' + e.symbol + ':identity',
      template: 'symbol-from-name', category: 'science', difficulty: e.Z <= 20 ? 1 : e.Z <= 60 ? 2 : 3,
      source: e.pubchemUrl, source2: e.wdUrl,
      sourceTitle: core.b('PubChem — ' + e.nameEn + ' (element ' + e.Z + ')', 'PubChem — ' + e.nameEs + ' (elemento ' + e.Z + ')'),
      question: core.b('What is the chemical symbol for ' + e.nameEn + '?', '¿Qué símbolo químico tiene el elemento ' + e.nameEs + '?'),
      variants: [core.b('Which chemical symbol represents ' + e.nameEn + '?', '¿Qué símbolo químico representa el elemento ' + e.nameEs + '?')],
      correct: core.b(e.symbol, e.symbol),
      distractors,
      explain: core.b(
        'The chemical symbol of ' + e.nameEn + ' is ' + e.symbol + ' (atomic number ' + e.Z + ').',
        'El símbolo químico de ' + e.nameEs + ' es ' + e.symbol + ' (número atómico ' + e.Z + ').'
      ),
      claims: [
        { sourceId: 'pubchem_elements', url: e.pubchemUrl, license: 'Public domain (US Gov)' },
        { sourceId: 'wikidata', url: e.wdUrl, license: 'CC0-1.0' }
      ],
      crossCheck: { method: 'exact-match', sources: ['pubchem_elements', 'wikidata'], passed: true }
    });
    if (item) candidates.push(item);
  }

  /* ---------- MC: element for symbol ---------- */
  for (const e of elements) {
    const distractors = lib.shuffle(elements.filter((x) => x.symbol !== e.symbol && Math.abs(x.Z - e.Z) <= 12).map((x) => core.b(x.nameEn, x.nameEs)), lib.seededRng('elname:' + e.symbol))
      .concat(lib.shuffle(elements.filter((x) => x.symbol !== e.symbol).map((x) => core.b(x.nameEn, x.nameEs)), lib.seededRng('elname2:' + e.symbol)))
      .slice(0, 8);
    const item = core.makeMc({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'element:' + e.symbol + ':name-from-symbol', factId: 'element:' + e.symbol + ':identity',
      template: 'name-from-symbol', category: 'science', difficulty: e.Z <= 20 ? 1 : e.Z <= 60 ? 2 : 3,
      source: e.pubchemUrl, source2: e.wdUrl,
      sourceTitle: core.b('PubChem — ' + e.nameEn + ' (element ' + e.Z + ')', 'PubChem — ' + e.nameEs + ' (elemento ' + e.Z + ')'),
      question: core.b('Which element has the chemical symbol ' + e.symbol + ' and atomic number ' + e.Z + '?', '¿Qué elemento tiene el símbolo químico ' + e.symbol + ' y el número atómico ' + e.Z + '?'),
      variants: [core.b('Which element is identified by the symbol ' + e.symbol + ' and atomic number ' + e.Z + '?', '¿Qué elemento identifican el símbolo ' + e.symbol + ' y el número atómico ' + e.Z + '?')],
      correct: core.b(e.nameEn, e.nameEs),
      distractors,
      explain: core.b(
        e.nameEn + ' has the symbol ' + e.symbol + ' and atomic number ' + e.Z + '.',
        e.nameEs + ' tiene el símbolo ' + e.symbol + ' y el número atómico ' + e.Z + '.'
      ),
      claims: [
        { sourceId: 'pubchem_elements', url: e.pubchemUrl, license: 'Public domain (US Gov)' },
        { sourceId: 'wikidata', url: e.wdUrl, license: 'CC0-1.0' }
      ],
      crossCheck: { method: 'exact-match', sources: ['pubchem_elements', 'wikidata'], passed: true }
    });
    if (item) candidates.push(item);
  }

  /* ---------- numeric: number of protons ---------- */
  for (const e of elements) {
    const low = e.Z <= 10 ? 1 : Math.floor(e.Z * 0.5);
    const high = e.Z <= 10 ? 10 : Math.ceil(e.Z * 1.5);
    const item = core.makeNumeric({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'element:' + e.symbol + ':protons', factId: 'element:' + e.symbol + ':identity',
      template: 'proton-count', category: 'science', difficulty: e.Z <= 10 ? 1 : e.Z <= 54 ? 2 : 3,
      source: e.wdUrl, source2: e.pubchemUrl,
      sourceTitle: core.b('Wikidata — ' + e.nameEn + ': atomic number', 'Wikidata — ' + e.nameEs + ': número atómico'),
      answer: e.Z, unit: core.b('protons', 'protones'),
      question: core.b('How many protons does an atom of ' + e.nameEn + ' have?', '¿Cuántos protones tiene un átomo de ' + e.nameEs + '?'),
      hint: core.b('Between ' + low + ' and ' + high + '.', 'Entre ' + low + ' y ' + high + '.'),
      explain: core.b(
        e.nameEn + ' has atomic number ' + e.Z + ', so each atom has ' + e.Z + ' protons.',
        e.nameEs + ' tiene número atómico ' + e.Z + ', así que cada átomo tiene ' + e.Z + ' protones.'
      ),
      claims: [
        { sourceId: 'wikidata', url: e.wdUrl, license: 'CC0-1.0' },
        { sourceId: 'pubchem_elements', url: e.pubchemUrl, license: 'Public domain (US Gov)' }
      ],
      crossCheck: { method: 'exact-match', sources: ['pubchem_elements', 'wikidata'], passed: true }
    });
    if (item) candidates.push(item);
  }

  /* ---------- multi: element groups ---------- */
  const groupNames = Object.keys(GROUP).filter((g) => hasGroups.has(g));
  for (const g of groupNames) {
    const meta = GROUP[g];
    const members = elements.filter((e) => e.group === g);
    const others = elements.filter((e) => e.group !== g);
    if (members.length < 2 || others.length < 2) continue;
    const pairs = [];
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) pairs.push([members[i], members[j]]);
    const chosen = lib.shuffle(pairs, lib.seededRng('elgrp:' + g)).slice(0, 1);
    for (let k = 0; k < chosen.length; k++) {
      const [a, b] = chosen[k];
      const [c, d] = lib.shuffle(others, lib.seededRng('elgrpo:' + g + k)).slice(0, 2);
      const item = core.makeMulti({
        dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
        factKey: 'multi:element:group:' + meta.slug + ':' + k, template: 'element-group', category: 'science', difficulty: 2,
        source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: 'https://www.wikidata.org/wiki/Q11344',
        sourceTitle: core.b('PubChem — Periodic Table groups', 'PubChem — Grupos de la tabla periódica'),
        sharedSource: true,
        question: core.b('Which of these elements are ' + meta.enPl + '?', '¿Cuáles de estos elementos son ' + meta.esPl + '?'),
        options: [
          { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
          { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
          { text: core.b(c.nameEn, c.nameEs), isCorrect: false },
          { text: core.b(d.nameEn, d.nameEs), isCorrect: false }
        ],
        explain: core.b(
          a.nameEn + ' and ' + b.nameEn + ' are ' + meta.enPl + '; ' + c.nameEn + ' and ' + d.nameEn + ' belong to other groups.',
          a.nameEs + ' y ' + b.nameEs + ' son ' + meta.esPl + '; ' + c.nameEs + ' y ' + d.nameEs + ' pertenecen a otros grupos.'
        ),
        claims: [{ sourceId: 'pubchem_elements', url: 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', license: 'Public domain (US Gov)' }],
        crossCheck: { method: 'dataset-group-membership', sources: ['pubchem_elements'], passed: true }
      });
      if (item) candidates.push(item);
    }
  }

  /* ---------- multi: same group as an anchor element (unique prompt per anchor) ---------- */
  for (const anchor of elements) {
    const meta = GROUP[anchor.group];
    if (!meta) continue;
    const mates = elements.filter((e) => e.group === anchor.group && e.symbol !== anchor.symbol);
    const others = elements.filter((e) => e.group !== anchor.group);
    if (mates.length < 2 || others.length < 2) continue;
    const [a, b] = lib.shuffle(mates, lib.seededRng('elanch:' + anchor.symbol)).slice(0, 2);
    const [c, d] = lib.shuffle(others, lib.seededRng('elancho:' + anchor.symbol)).slice(0, 2);
    const item = core.makeMulti({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'multi:element:group-with:' + anchor.symbol, template: 'element-group-anchor', category: 'science', difficulty: 2,
      source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: anchor.wdUrl,
      sourceTitle: core.b('PubChem — Periodic Table groups', 'PubChem — Grupos de la tabla periódica'),
      sharedSource: true,
      question: core.b(
        'Which of these elements are ' + meta.enPl + ', like ' + anchor.nameEn + '?',
        '¿Cuáles de estos elementos son ' + meta.esPl + ', como ' + anchor.nameEs + '?'
      ),
      options: [
        { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
        { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
        { text: core.b(c.nameEn, c.nameEs), isCorrect: false },
        { text: core.b(d.nameEn, d.nameEs), isCorrect: false }
      ],
      explain: core.b(
        anchor.nameEn + ', ' + a.nameEn + ' and ' + b.nameEn + ' are ' + meta.enPl + '; the other options belong to other groups.',
        anchor.nameEs + ', ' + a.nameEs + ' y ' + b.nameEs + ' son ' + meta.esPl + '; las otras opciones pertenecen a otros grupos.'
      ),
      claims: [{ sourceId: 'pubchem_elements', url: 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', license: 'Public domain (US Gov)' }],
      crossCheck: { method: 'dataset-group-membership', sources: ['pubchem_elements'], passed: true }
    });
    if (item) candidates.push(item);
  }

  /* ---------- rarity: one-letter symbols ---------- */
  {
    const one = elements.filter((e) => e.symbol.length === 1 && ONE_LETTER_TIER[e.symbol]);
    if (one.length >= 12) {
      const answers = one.map((e) => ({ en: e.nameEn, es: e.nameEs, tier: ONE_LETTER_TIER[e.symbol] }));
      const item = core.makeRarity({
        dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
        factKey: 'rarity:element:one-letter-symbol', template: 'one-letter-symbol', category: 'science', difficulty: 2,
        source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: 'https://www.wikidata.org/wiki/Q11344',
        sourceTitle: core.b('PubChem — Periodic Table', 'PubChem — Tabla periódica'),
        sharedSource: true,
        prompt: core.b('Name a chemical element with a one-letter symbol.', 'Di un elemento químico cuyo símbolo tenga una sola letra.'),
        hint: core.b('There are ' + answers.length + ' such elements.', 'Hay ' + answers.length + ' elementos así.'),
        answers,
        claims: [{ sourceId: 'pubchem_elements', url: 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', license: 'Public domain (US Gov)' }],
        crossCheck: { method: 'complete-dataset-list', sources: ['pubchem_elements'], passed: true }
      });
      if (item) candidates.push(item);
    }
  }
  /* ---------- rarity: first 20 elements ---------- */
  {
    const first20 = elements.filter((e) => e.Z >= 1 && e.Z <= 20).sort((a, b) => a.Z - b.Z);
    if (first20.length >= 12) {
      const answers = first20.map((e) => ({ en: e.nameEn, es: e.nameEs, tier: e.Z <= 5 ? 2 : e.Z <= 10 ? 3 : e.Z <= 15 ? 4 : 4 }));
      const item = core.makeRarity({
        dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
        factKey: 'rarity:element:first-20', template: 'first-20', category: 'science', difficulty: 1,
        source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: 'https://www.wikidata.org/wiki/Q11344',
        sourceTitle: core.b('PubChem — Periodic Table', 'PubChem — Tabla periódica'),
        sharedSource: true,
        prompt: core.b('Name one of the first 20 chemical elements by atomic number.', 'Di uno de los primeros 20 elementos químicos por número atómico.'),
        hint: core.b('From hydrogen (1) to calcium (20).', 'Del hidrógeno (1) al calcio (20).'),
        answers,
        claims: [{ sourceId: 'pubchem_elements', url: 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', license: 'Public domain (US Gov)' }],
        crossCheck: { method: 'complete-dataset-list', sources: ['pubchem_elements'], passed: true }
      });
      if (item) candidates.push(item);
    }
  }
  /* ---------- rarity: discovered before 1800 ---------- */
  {
    const old = elements.filter((e) => Number.isInteger(e.year) && e.year > 0 && e.year < 1800);
    if (old.length >= 12) {
      const sorted = old.slice().sort((a, b) => a.year - b.year);
      const answers = sorted.map((e, i) => ({ en: e.nameEn, es: e.nameEs, tier: i < 12 ? 2 : i < 22 ? 3 : i < 30 ? 4 : 5 }));
      const item = core.makeRarity({
        dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
        factKey: 'rarity:element:discovered-before-1800', template: 'discovered-before-1800', category: 'science', difficulty: 3,
        source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: 'https://www.wikidata.org/wiki/Q11344',
        sourceTitle: core.b('PubChem — Periodic Table (YearDiscovered)', 'PubChem — Tabla periódica (YearDiscovered)'),
        sharedSource: true,
        prompt: core.b('Name a chemical element discovered before 1800.', 'Di un elemento químico descubierto antes de 1800.'),
        hint: core.b('There are ' + answers.length + ' valid answers.', 'Hay ' + answers.length + ' respuestas válidas.'),
        answers,
        claims: [{ sourceId: 'pubchem_elements', url: 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON', license: 'Public domain (US Gov)' }],
        crossCheck: { method: 'complete-dataset-list', sources: ['pubchem_elements'], passed: true }
      });
      if (item) candidates.push(item);
    }
  }

  /* ---------- magnitude: atomic mass in unified atomic mass units ---------- */
  for (const e of elements) {
    if (!e.massOk) continue;
    const answer = Math.round(e.weight * 1000) / 1000;
    const low = core.roundSignificant(answer * 0.5, 2);
    const high = core.roundSignificant(answer * 2, 2);
    const fmtHint = (x, lang) => String(x).replace('.', lang === 'es' ? ',' : '.');
    const item = core.makeMagnitude({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'element:' + e.symbol + ':atomic-mass', factId: 'element:' + e.symbol + ':identity',
      template: 'atomic-mass', category: 'science', difficulty: e.Z <= 20 ? 2 : 3,
      source: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/', source2: e.wdUrl,
      sourceTitle: core.b('PubChem — ' + e.nameEn + ': atomic mass', 'PubChem — ' + e.nameEs + ': masa atómica'),
      sharedSource: true,
      answer, unit: core.b('u', 'u'),
      question: core.b('Roughly what is the atomic mass of ' + e.nameEn + ' in u?', '¿Cuál es aproximadamente la masa atómica de ' + e.nameEs + ' en u?'),
      hint: core.b('Between ' + fmtHint(low, 'en') + ' and ' + fmtHint(high, 'en') + ' u.', 'Entre ' + fmtHint(low, 'es') + ' y ' + fmtHint(high, 'es') + ' u.'),
      explain: core.b(
        e.nameEn + ' has a standard atomic weight of about ' + fmtEn(e.weight, 3) + ' u (PubChem/Wikidata).',
        e.nameEs + ' tiene un peso atómico estándar de unos ' + fmtEs(e.weight, 3) + ' u (PubChem/Wikidata).'
      ),
      claims: [
        { sourceId: 'pubchem_elements', url: e.pubchemUrl, license: 'Public domain (US Gov)' },
        { sourceId: 'wikidata', url: e.wdUrl, license: 'CC0-1.0' }
      ],
      crossCheck: { method: 'numeric-relative-1pct', sources: ['pubchem_elements', 'wikidata'], passed: true }
    });
    if (item) candidates.push(item);
  }

  /* ---------- sizing: atomic-weight ratios (dual-source mass check) ---------- */
  const massElements = elements.filter((e) => e.massOk);
  const usable = massElements.length;
  const pairCandidates = [];
  for (const heavy of massElements) {
    for (const light of massElements) {
      if (heavy.Z <= light.Z) continue;
      const ratio = heavy.weight / light.weight;
      if (ratio < 2 || ratio > 60) continue;
      if (heavy.Z - light.Z < 2) continue;
      pairCandidates.push({ heavy, light, ratio });
    }
  }
  const pairs = core.stableSortBy(pairCandidates, (p) => p.heavy.symbol + '-' + p.light.symbol, 'elements:sizing').slice(0, 30);
  const usedHeavy = new Set();
  for (const p of pairs) {
    if (usedHeavy.has(p.heavy.symbol)) continue;
    usedHeavy.add(p.heavy.symbol);
    const answer = Math.round(p.ratio * 100) / 100;
    const min = Math.max(0.5, Math.round((answer / 3) * 100) / 100);
    const max = Math.round(answer * 3 * 100) / 100;
    const fmtR = (n) => String(n).replace('.', ',');
    const item = core.makeSizing({
      dataset: 'elements', date: DATE, sourceAccessedAt: accessedAt,
      factKey: 'sizing:element:mass:' + p.heavy.symbol + '-' + p.light.symbol,
      template: 'atomic-weight-ratio', category: 'science', difficulty: p.heavy.Z <= 30 ? 2 : 3,
      source: p.heavy.wdUrl, source2: p.light.pubchemUrl,
      sourceTitle: core.b('Wikidata — ' + p.heavy.nameEn + ' / ' + p.light.nameEn + ': atomic mass', 'Wikidata — ' + p.heavy.nameEs + ' / ' + p.light.nameEs + ': masa atómica'),
      answer, min, max,
      unit: core.b('× heavier', '× más pesado'),
      question: core.b(
        'About how many times heavier is ' + p.heavy.nameEn + ' than ' + p.light.nameEn + '?',
        '¿Cuántas veces más pesado es ' + p.heavy.nameEs + ' que ' + p.light.nameEs + '?'
      ),
      hint: core.b('Between ' + fmtEn(min, 2).replace(/\.00$/, '') + '× and ' + fmtEn(max, 2).replace(/\.00$/, '') + '×.', 'Entre ' + fmtEs(min, 2).replace(/,00$/, '') + ' y ' + fmtEs(max, 2).replace(/,00$/, '') + ' veces.'),
      explain: core.b(
        p.heavy.nameEn + ' has an atomic mass of about ' + fmtEn(p.heavy.weight, 2) + ' u and ' + p.light.nameEn + ' about ' + fmtEn(p.light.weight, 2) + ' u, so roughly ' + fmtEn(answer, 2) + ' times heavier.',
        p.heavy.nameEs + ' tiene una masa atómica de unos ' + fmtEs(p.heavy.weight, 2) + ' u y ' + p.light.nameEs + ' unos ' + fmtEs(p.light.weight, 2) + ' u: unas ' + fmtEs(answer, 2) + ' veces más pesado.'
      ),
      claims: [
        { sourceId: 'wikidata', url: p.heavy.wdUrl, license: 'CC0-1.0' },
        { sourceId: 'pubchem_elements', url: p.heavy.pubchemUrl, license: 'Public domain (US Gov)' },
        { sourceId: 'pubchem_elements', url: p.light.pubchemUrl, license: 'Public domain (US Gov)' }
      ],
      crossCheck: { method: 'numeric-relative-1pct', sources: ['pubchem_elements', 'wikidata'], passed: true }
    });
    if (item) candidates.push(item);
  }

  return { dataset: 'elements', facts, candidates, uncertain };
}

module.exports = { id: 'elements', build };
