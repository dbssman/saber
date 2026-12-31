/* Species taxonomy dataset — biology.
   Sources: Wikidata (CC0, EN/ES common names + class membership) and GBIF
   Species API backbone taxonomy (CC BY 4.0). Every species is cross-checked:
   the class reported by GBIF must equal the Wikidata class and the scientific
   name must match the GBIF canonical name. */
'use strict';

const fs = require('fs');
const path = require('path');
const core = require('../core');
const fetch = require('../fetch');
const wd = require('../wikidata');
const lib = require('../../lib');

const DATE = '2026-12-31';
const CLASSES = [
  { slug: 'mammal', q: 'Q7377', taxon: 'Mammalia', en: 'mammal', enPl: 'mammals', enIndef: 'a mammal', es: 'mamífero', esPl: 'mamíferos', esIndef: 'un mamífero' },
  { slug: 'bird', q: 'Q5113', taxon: 'Aves', en: 'bird', enPl: 'birds', enIndef: 'a bird', es: 'ave', esPl: 'aves', esIndef: 'un ave' },
  { slug: 'amphibian', q: 'Q10908', taxon: 'Amphibia', en: 'amphibian', enPl: 'amphibians', enIndef: 'an amphibian', es: 'anfibio', esPl: 'anfibios', esIndef: 'un anfibio' },
  { slug: 'ray-finned-fish', q: 'Q127282', taxon: 'Actinopterygii', en: 'ray-finned fish', enPl: 'ray-finned fish', enIndef: 'a ray-finned fish', es: 'pez óseo', esPl: 'peces óseos', esIndef: 'un pez óseo' }
];

function cleanName(s) {
  return String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function commonName(label, wikiUrl, taxon) {
  let lab = cleanName(cap(label));
  if (lab && lib.normalizeText(lab) !== lib.normalizeText(taxon)) return lab;
  const title = wd.wikiTitle(wikiUrl);
  if (title) {
    const t = cleanName(title.replace(/_/g, ' '));
    if (t && lib.normalizeText(t) !== lib.normalizeText(taxon)) return cap(t);
  }
  return '';
}

async function loadSpeciesSnapshots(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const cacheDir = path.resolve(o.snapshotDir || fetch.SNAPSHOT_DIR);
  const combinedFile = path.join(cacheDir, 'gbif-species-matches.json');
  const done = {};
  const raw = [];
  for (const cls of CLASSES) {
    const q = `SELECT ?item ?itemEn ?itemEs ?taxon ?enwiki ?eswiki WHERE {
      ?item wdt:P31 wd:Q16521; wdt:P105 wd:Q7432; wdt:P171+ wd:${cls.q}; wdt:P225 ?taxon; wikibase:sitelinks ?sl.
      FILTER(?sl > 45)
      ?item rdfs:label ?itemEn. FILTER(lang(?itemEn)="en")
      ?item rdfs:label ?itemEs. FILTER(lang(?itemEs)="es")
      OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
      OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
    } ORDER BY ?item LIMIT 45`;
    let data;
    try {
      data = await fetch.wikidataQuery('species_' + cls.slug, q, snapOpts);
    } catch (err) {
      if (o.refresh) throw err;
      data = { results: { bindings: [] } };
    }
    for (const r of wd.bindings(data)) {
      const taxon = String(r.taxon || '').trim();
      const qid = wd.qid(r.item);
      const nameEn = commonName(r.itemEn, r.enwiki, taxon);
      const nameEs = commonName(r.itemEs, r.eswiki, taxon);
      if (!taxon || !qid || !nameEn || !nameEs) continue;
      raw.push({ qid, taxon, nameEn, nameEs, classQ: cls.q, classSlug: cls.slug, wikiEn: r.enwiki || null });
    }
  }
  // Dedupe by taxon/id.
  const seen = new Set();
  const speciesList = [];
  for (const s of raw) {
    const k = s.qid + '|' + s.taxon;
    if (seen.has(k)) continue;
    seen.add(k);
    speciesList.push(s);
  }
  // GBIF matches (combined snapshot; only missing taxa are fetched).
  if (!o.refresh && fs.existsSync(combinedFile)) {
    const cached = JSON.parse(fs.readFileSync(combinedFile, 'utf8')).data || {};
    Object.keys(cached).forEach((k) => { done[k] = cached[k]; });
  }
  const tmpName = '_gbif_working';
  const gbifBase = 'https://api.gbif.org/v1/species/match';
  let changed = false;
  for (const s of speciesList) {
    if (done[s.taxon] && !o.refresh) continue;
    const url = gbifBase + '?name=' + encodeURIComponent(s.taxon);
    try {
      const snap = await fetch.fetchSnapshot('gbif', {
        snapshotName: tmpName,
        url,
        snapshotDir: o.snapshotDir,
        refresh: true,
        fetchImpl: o.fetchImpl,
        now: DATE + 'T00:00:00Z'
      });
      const d = snap.data || {};
      done[s.taxon] = {
        usageKey: d.usageKey || null,
        canonicalName: d.canonicalName || null,
        rank: d.rank || null,
        status: d.status || null,
        kingdom: d.kingdom || null,
        phylum: d.phylum || null,
        class: d.class || null,
        order: d.order || null,
        family: d.family || null,
        genus: d.genus || null
      };
      changed = true;
    } catch (err) {
      done[s.taxon] = { error: err.message };
      changed = true;
    }
  }
  try { fs.unlinkSync(path.join(cacheDir, tmpName + '.json')); } catch (err) { /* ignore */ }
  if (changed || !fs.existsSync(combinedFile)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const envelope = {
      version: 1, sourceId: 'gbif', snapshotName: 'gbif-species-matches',
      url: 'https://api.gbif.org/v1/species/match (batched species list)',
      fetchedAt: DATE + 'T00:00:00Z', license: 'CC-BY-4.0 (GBIF backbone taxonomy)',
      bytes: Buffer.byteLength(JSON.stringify(done), 'utf8'), data: done
    };
    fs.writeFileSync(combinedFile, JSON.stringify(envelope, null, 2) + '\n');
  }
  return done;
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const gbif = await loadSpeciesSnapshots(o);
  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const species = [];

  // Re-read Wikidata species rows deterministically (same queries, now cached).
  for (const cls of CLASSES) {
    const q = `SELECT ?item ?itemEn ?itemEs ?taxon ?enwiki ?eswiki WHERE {
      ?item wdt:P31 wd:Q16521; wdt:P105 wd:Q7432; wdt:P171+ wd:${cls.q}; wdt:P225 ?taxon; wikibase:sitelinks ?sl.
      FILTER(?sl > 45)
      ?item rdfs:label ?itemEn. FILTER(lang(?itemEn)="en")
      ?item rdfs:label ?itemEs. FILTER(lang(?itemEs)="es")
      OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>. }
      OPTIONAL { ?eswiki schema:about ?item; schema:isPartOf <https://es.wikipedia.org/>. }
    } ORDER BY ?item LIMIT 45`;
    const data = await fetch.wikidataQuery('species_' + cls.slug, q, snapOpts);
    for (const r of wd.bindings(data)) {
      const taxon = String(r.taxon || '').trim();
      const qid = wd.qid(r.item);
      const nameEn = commonName(r.itemEn, r.enwiki, taxon);
      const nameEs = commonName(r.itemEs, r.eswiki, taxon);
      if (!taxon || !qid || !nameEn || !nameEs) continue;
      const g = gbif[taxon];
      const factId = 'species:' + taxon.replace(/\s+/g, '_') + ':class';
      const wdUrl = 'https://www.wikidata.org/wiki/' + qid;
      const gbifUrl = g && g.usageKey ? 'https://www.gbif.org/species/' + g.usageKey : 'https://api.gbif.org/v1/species/match?name=' + encodeURIComponent(taxon);
      const passClass = g && g.class && lib.normalizeText(g.class) === lib.normalizeText(cls.taxon);
      const passName = g && g.canonicalName && lib.normalizeText(g.canonicalName) === lib.normalizeText(taxon);
      const pass = !!(passClass && passName && g.usageKey);
      facts.push({
        id: factId, dataset: 'species', category: 'biology',
        entity: core.b(nameEn, nameEs), property: 'taxonomic-class',
        value: { classEn: cls.en, classEs: cls.es, taxon },
        sources: [
          { sourceId: 'wikidata', url: wdUrl, license: 'CC0-1.0' },
          { sourceId: 'gbif', url: gbifUrl, license: 'CC-BY-4.0' }
        ],
        crossCheck: core.check('gbif-class-match', pass, 'Wikidata class ' + cls.taxon + ' / GBIF class ' + (g && g.class) + '; GBIF canonical name ' + (g && g.canonicalName)),
        accessedAt
      });
      if (!pass) {
        uncertain.push({ id: factId, dataset: 'species', category: 'biology', reason: 'GBIF taxonomy match failed or class mismatch', detail: 'GBIF=' + JSON.stringify(g || null), source: wdUrl });
        continue;
      }
      species.push({
        qid, taxon, nameEn, nameEs, cls, wdUrl, gbifUrl,
        usageKey: g.usageKey
      });
    }
  }
  // Deduplicate species by taxon + normalized names.
  const uniq = [];
  const seen = new Set();
  for (const s of species) {
    const k = lib.normalizeText(s.nameEn) + '|' + lib.normalizeText(s.taxon);
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(s);
  }
  const byClass = new Map(CLASSES.map((c) => [c.slug, uniq.filter((s) => s.cls.slug === c.slug)]));

  function claims(s) {
    return [
      { sourceId: 'wikidata', url: s.wdUrl, license: 'CC0-1.0' },
      { sourceId: 'gbif', url: s.gbifUrl, license: 'CC-BY-4.0' }
    ];
  }
  function meta(o2) {
    return Object.assign({ dataset: 'species', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }

  /* ---------- MC: species -> class (two per-species phrasings) ---------- */
  const allClassOptions = CLASSES.map((c) => ({ en: c.en, es: c.es, slug: c.slug }));
  for (const s of uniq) {
    const distractors = allClassOptions.filter((c) => c.slug !== s.cls.slug).map((c) => core.b(c.en, c.es));
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'species:' + s.taxon.replace(/\s+/g, '_') + ':class-b', factId: 'species:' + s.taxon.replace(/\s+/g, '_') + ':class',
      template: 'species-class-b', category: 'biology', difficulty: 1,
      source: s.wdUrl, source2: s.gbifUrl,
      sourceTitle: core.b('Wikidata — ' + s.nameEn + ' (' + s.taxon + ')', 'Wikidata — ' + s.nameEs + ' (' + s.taxon + ')'),
      question: core.b('The ' + s.nameEn.toLowerCase() + ' belongs to which animal class?', '¿A qué clase de animal pertenece ' + s.nameEs + '?'),
      correct: core.b(s.cls.en, s.cls.es),
      distractors,
      explain: core.b(
        s.nameEn + ' (' + s.taxon + ') is ' + s.cls.enIndef + '.',
        s.nameEs + ' (' + s.taxon + ') es ' + s.cls.esIndef + '.'
      ),
      claims: claims(s),
      crossCheck: { method: 'gbif-class-match', sources: ['wikidata', 'gbif'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- MC: taxonomic class of a species ---------- */
  const classNames = CLASSES.map((c) => ({ en: c.en, es: c.es, slug: c.slug }));
  for (const s of uniq) {
    const distractors = classNames.filter((c) => c.slug !== s.cls.slug)
      .map((c) => core.b(c.en, c.es));
    // need 3 distractors: exactly 4 remaining classes (5 classes total) -> good
    if (distractors.length < 3) continue;
    const item = core.makeMc(meta({
      factKey: 'species:' + s.taxon.replace(/\s+/g, '_') + ':class-name', factId: 'species:' + s.taxon.replace(/\s+/g, '_') + ':class',
      template: 'name-class', category: 'biology', difficulty: 2,
      source: s.gbifUrl, source2: s.wdUrl,
      sourceTitle: core.b('GBIF — ' + s.taxon, 'GBIF — ' + s.taxon),
      question: core.b('Which taxonomic class includes ' + s.nameEn + '?', '¿Qué clase taxonómica incluye ' + s.nameEs + '?'),
      correct: core.b(s.cls.en, s.cls.es),
      distractors,
      explain: core.b(
        s.nameEn + ' (' + s.taxon + ') is classified as ' + s.cls.enIndef + '.',
        s.nameEs + ' (' + s.taxon + ') se clasifica como ' + s.cls.esIndef + '.'
      ),
      claims: claims(s),
      crossCheck: { method: 'gbif-class-match', sources: ['wikidata', 'gbif'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: one per class ---------- */
  for (const cls of CLASSES) {
    const members = byClass.get(cls.slug) || [];
    const others = uniq.filter((s) => s.cls.slug !== cls.slug);
    if (members.length < 2 || others.length < 2) continue;
    const [a, b] = lib.shuffle(members, lib.seededRng('spm:' + cls.slug)).slice(0, 2);
    const [c, d] = lib.shuffle(others, lib.seededRng('spmo:' + cls.slug)).slice(0, 2);
    const item = core.makeMulti(meta({
      factKey: 'multi:species:' + cls.slug, template: 'class-group', category: 'biology', difficulty: 1,
      source: a.wdUrl, source2: a.gbifUrl,
      sourceTitle: core.b('Wikidata / GBIF — ' + cls.enPl, 'Wikidata / GBIF — ' + cls.esPl),
      question: core.b('Which of these animals are ' + cls.enPl + '?', '¿Cuáles de estos animales son ' + cls.esPl + '?'),
      options: [
        { text: core.b(a.nameEn, a.nameEs), isCorrect: true },
        { text: core.b(b.nameEn, b.nameEs), isCorrect: true },
        { text: core.b(c.nameEn, c.nameEs), isCorrect: false },
        { text: core.b(d.nameEn, d.nameEs), isCorrect: false }
      ],
      explain: core.b(
        a.nameEn + ' and ' + b.nameEn + ' are ' + cls.enPl + '; ' + c.nameEn + ' and ' + d.nameEn + ' are not.',
        a.nameEs + ' y ' + b.nameEs + ' son ' + cls.esPl + '; ' + c.nameEs + ' y ' + d.nameEs + ' no lo son.'
      ),
      claims: claims(a),
      crossCheck: { method: 'gbif-class-match', sources: ['wikidata', 'gbif'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'species', facts, candidates, uncertain };
}

module.exports = { id: 'species', build };
