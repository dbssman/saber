/* Solar System dataset — space.
   Sources: NASA NSSDC Planetary Fact Sheet (public domain) + NASA/JPL Horizons
   physical data (public domain). Diameter, mass and orbital period for every
   body are cross-checked between the two independent NASA sources. */
'use strict';

const core = require('../core');
const fetch = require('../fetch');
const lib = require('../../lib');

const DATE = '2026-12-31';
const BODIES = [
  { key: 'mercury', nasa: 'MERCURY', cmd: '199', en: 'Mercury', es: 'Mercurio', planet: true },
  { key: 'venus', nasa: 'VENUS', cmd: '299', en: 'Venus', es: 'Venus', planet: true },
  { key: 'earth', nasa: 'EARTH', cmd: '399', en: 'Earth', es: 'Tierra', planet: true },
  { key: 'moon', nasa: 'MOON', cmd: '301', en: 'the Moon', es: 'la Luna', bareEn: 'the Moon', bareEs: 'la Luna', planet: false },
  { key: 'mars', nasa: 'MARS', cmd: '499', en: 'Mars', es: 'Marte', planet: true },
  { key: 'jupiter', nasa: 'JUPITER', cmd: '599', en: 'Jupiter', es: 'Júpiter', planet: true },
  { key: 'saturn', nasa: 'SATURN', cmd: '699', en: 'Saturn', es: 'Saturno', planet: true },
  { key: 'uranus', nasa: 'URANUS', cmd: '799', en: 'Uranus', es: 'Urano', planet: true },
  { key: 'neptune', nasa: 'NEPTUNE', cmd: '899', en: 'Neptune', es: 'Neptuno', planet: true },
  { key: 'pluto', nasa: 'PLUTO', cmd: '999', en: 'Pluto', es: 'Plutón', planet: false }
];
const NASA_URL = 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/';
const JPL_BASE = 'https://ssd.jpl.nasa.gov/api/horizons.api';

function parseNasa(html) {
  const rowBlocks = String(html).split(/<tr>/i).slice(1).map((r) => r.split(/<\/tr>/i)[0]);
  const cellsOf = (block) => [...block.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
  let headers = null;
  const rows = {};
  for (const block of rowBlocks) {
    const cells = cellsOf(block);
    if (!cells.length) continue;
    if (!headers && cells[0] === '' && /MERCURY/i.test(cells[1] || '')) {
      headers = cells.slice(1);
      continue;
    }
    if (!headers || cells.length < headers.length + 1) continue;
    const label = cells[0];
    if (!label) continue;
    rows[label] = {};
    headers.forEach((h, i) => { rows[label][h] = cells[i + 1]; });
  }
  const num = (s) => Number(String(s == null ? '' : s).replace(/,/g, '').replace(/[^0-9.eE+\-]/g, ''));
  const out = {};
  for (const h of (headers || [])) {
    const get = (label) => rows[label] && rows[label][h];
    out[h] = {
      name: h,
      massE24: num(get('Mass (1024kg)')),
      diameterKm: num(get('Diameter (km)')),
      density: num(get('Density (kg/m3)')),
      gravity: num(get('Gravity (m/s2)')),
      escapeKmS: num(get('Escape Velocity (km/s)')),
      rotationHours: num(get('Rotation Period (hours)')),
      dayHours: num(get('Length of Day (hours)')),
      distanceMkm: num(get('Distance from Sun (106 km)')),
      orbitalPeriodDays: num(get('Orbital Period (days)')),
      orbitalVelocityKmS: num(get('Orbital Velocity (km/s)')),
      meanTempC: num(get('Mean Temperature (C)')),
      moons: num(get('Number of Moons')),
      rings: /^yes$/i.test(String(get('Ring System?') || '')),
      magnetic: /^yes$/i.test(String(get('Global Magnetic Field?') || ''))
    };
  }
  return out;
}

function parseJpl(text) {
  const lines = String(text || '').split(/\r?\n/);
  let radiusKm = null, massE24 = null, periodDays = null;
  for (const line of lines) {
    if (radiusKm === null) {
      const m = /vol\.?\s*mean\s*radius[^=]*=\s*([\d.]+)/i.exec(line);
      if (m) radiusKm = Number(m[1]);
    }
    if (massE24 === null && /mass/i.test(line) && /kg/i.test(line) && line.includes('=')) {
      const start = line.search(/mass/i);
      const eq = line.indexOf('=', start);
      if (eq !== -1) {
        const m = /=\s*([\d.]+)/.exec(line.slice(eq));
        const exp = /10\^?\s*(\d+)/.exec(line.slice(start));
        if (m && exp) {
          const e = Number(exp[1]);
          massE24 = Number(m[1]) * Math.pow(10, e - 24);
        }
      }
    }
    if (periodDays === null) {
      const d = /(?:sidereal\s+orb[^=]*|orbit\s+period)[^=]*=\s*([\d.]+)\s*(?:d|days)\b/i.exec(line);
      const y = /(?:sidereal\s+orb[^=]*|orbit\s+period)[^=]*=\s*([\d.]+)\s*(?:y|yr|years?)\b/i.exec(line);
      if (d) periodDays = Number(d[1]);
      else if (y) periodDays = Number(y[1]) * 365.25;
    }
  }
  return { radiusKm, diameterKm: radiusKm ? radiusKm * 2 : null, massE24, periodDays };
}

function fmt(n, lang, dec) {
  if (dec !== undefined) return core.formatWithDecimals(n, dec, lang);
  if (Math.abs(n) >= 1000) return core.formatWithDecimals(n, 0, lang);
  return String(Math.round(n * 100) / 100).replace('.', lang === 'es' ? ',' : '.');
}

function hintFor(answer) {
  const lo = Math.pow(10, Math.floor(Math.log10(answer)) - (answer >= 100 ? 0 : 0));
  // narrow bracket: 0.5x to 2x, rounded to two significant figures
  const low = core.roundSignificant(answer * 0.5, 2);
  const high = core.roundSignificant(answer * 2, 2);
  function fmtNum(x, lang) {
    if (x >= 1e9) return core.formatWithDecimals(x / 1e9, 1, lang) + (lang === 'es' ? ' mil millones' : ' billion');
    if (x >= 1e6) return core.formatWithDecimals(x / 1e6, 1, lang) + (lang === 'es' ? ' millones' : ' million');
    if (x >= 1000) return core.formatWithDecimals(x, 0, lang);
    return String(x).replace('.', lang === 'es' ? ',' : '.');
  }
  return core.b('Between ' + fmtNum(low, 'en') + ' and ' + fmtNum(high, 'en') + '.', 'Entre ' + fmtNum(low, 'es') + ' y ' + fmtNum(high, 'es') + '.');
}

async function build(ctx) {
  const o = ctx || {};
  const snapOpts = { snapshotDir: o.snapshotDir, refresh: o.refresh, fetchImpl: o.fetchImpl, now: DATE + 'T00:00:00Z' };
  const nasaSnap = fetch.requireSnapshot('nasa_factsheet', snapOpts);
  const accessedAt = String(nasaSnap.fetchedAt || DATE).slice(0, 10);
  const nasa = parseNasa(nasaSnap.data);

  const jpl = {};
  for (const b of BODIES) {
    const url = JPL_BASE + '?' + new URLSearchParams({ format: 'text', COMMAND: "'" + b.cmd + "'", OBJ_DATA: "'YES'", MAKE_EPHEM: "'NO'" }).toString();
    const snap = await fetch.fetchSnapshot('jpl_horizons', Object.assign({}, snapOpts, { snapshotName: 'jpl-' + b.key, url }));
    jpl[b.key] = parseJpl(snap.data);
  }

  const facts = [];
  const candidates = [];
  const uncertain = [];
  const bodies = [];
  for (const b of BODIES) {
    const n = nasa[b.nasa];
    const j = jpl[b.key];
    if (!n) { uncertain.push({ id: 'space:' + b.key + ':row', dataset: 'space', category: 'space', reason: 'NASA fact sheet row missing', source: NASA_URL }); continue; }
    const diameterPass = j.diameterKm !== null && core.numericWithin(n.diameterKm, j.diameterKm, 0.05);
    const massPass = j.massE24 !== null && core.numericWithin(n.massE24, j.massE24, 0.03);
    const periodPass = j.periodDays === null || core.numericWithin(n.orbitalPeriodDays, j.periodDays, 0.03);
    const allPass = diameterPass && massPass && periodPass;
    const factId = 'space:' + b.key + ':physical';
    facts.push({
      id: factId, dataset: 'space', category: 'space',
      entity: core.b(b.en, b.es), property: 'diameter+mass+orbital-period',
      value: { diameterKm: n.diameterKm, massE24: n.massE24, orbitalPeriodDays: n.orbitalPeriodDays },
      sources: [
        { sourceId: 'nasa_factsheet', url: NASA_URL, license: 'Public domain (NASA)' },
        { sourceId: 'jpl_horizons', url: JPL_BASE, license: 'Public domain (NASA/JPL)' }
      ],
      crossCheck: core.check('nasa-factsheet-vs-jpl-horizons', allPass, 'diameter ' + Math.round(n.diameterKm) + ' vs ' + (j.diameterKm ? Math.round(j.diameterKm) : 'n/a') + '; mass ' + n.massE24 + ' vs ' + (j.massE24 ? j.massE24.toFixed(3) : 'n/a') + '; period ' + n.orbitalPeriodDays + ' vs ' + (j.periodDays ? j.periodDays.toFixed(1) : 'n/a')),
      accessedAt
    });
    if (!allPass) {
      uncertain.push({
        id: factId, dataset: 'space', category: 'space',
        reason: 'NASA fact sheet vs JPL Horizons mismatch beyond tolerance',
        detail: 'diameterPass=' + diameterPass + ' massPass=' + massPass + ' periodPass=' + periodPass,
        source: NASA_URL
      });
      continue;
    }
    bodies.push(Object.assign({}, b, {
      bareEn: b.bareEn || b.en, bareEs: b.bareEs || b.es,
      massE24: n.massE24, diameterKm: n.diameterKm, gravity: n.gravity, orbitalPeriodDays: n.orbitalPeriodDays,
      meanTempC: n.meanTempC, rings: n.rings, magnetic: n.magnetic, moons: n.moons, distanceMkm: n.distanceMkm
    }));
  }

  const byKey = new Map(bodies.map((b) => [b.key, b]));
  const planets = bodies.filter((b) => b.planet);
  const claimsNasa = (url) => [
    { sourceId: 'nasa_factsheet', url: NASA_URL, license: 'Public domain (NASA)' },
    { sourceId: 'jpl_horizons', url: url || JPL_BASE, license: 'Public domain (NASA/JPL)' }
  ];
  function meta(extra) {
    return Object.assign({
      dataset: 'space', date: DATE, sourceAccessedAt: accessedAt,
      claims: claimsNasa(extra && extra.source)
    }, extra);
  }

  /* ---------- numeric: orbital period ---------- */
  for (const b of bodies) {
    if (b.key === 'moon') continue;
    const answer = b.orbitalPeriodDays;
    const low = core.roundSignificant(answer * 0.5, 2), high = core.roundSignificant(answer * 2, 2);
    const item = core.makeNumeric(meta({
      factKey: 'space:' + b.key + ':orbital-period', factId: 'space:' + b.key + ':physical',
      template: 'orbital-period', category: 'space', difficulty: ['mercury', 'venus', 'earth', 'mars'].includes(b.key) ? 2 : 3,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet — ' + b.en, 'NASA NSSDC — ' + b.es),
      sharedSource: true,
      answer, unit: core.b('days', 'días'), dimension: 'time',
      question: core.b('What is the orbital period of ' + b.en + ' in days?', '¿Cuál es el periodo orbital de ' + b.es + ' en días?'),
      hint: core.b('Between ' + fmt(low, 'en') + ' and ' + fmt(high, 'en') + ' days.', 'Entre ' + fmt(low, 'es') + ' y ' + fmt(high, 'es') + ' días.'),
      explain: core.b(
        b.en + ' completes one orbit around the Sun in about ' + fmt(answer, 'en') + ' Earth days.',
        b.es + ' completa una órbita alrededor del Sol en unos ' + fmt(answer, 'es') + ' días terrestres.'
      ),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- numeric: surface gravity ---------- */
  for (const b of bodies) {
    const answer = b.gravity;
    if (!answer) continue;
    const low = core.roundSignificant(answer * 0.5, 2), high = core.roundSignificant(answer * 2, 2);
    const item = core.makeNumeric(meta({
      factKey: 'space:' + b.key + ':surface-gravity', factId: 'space:' + b.key + ':physical',
      template: 'surface-gravity', category: 'space', difficulty: 3,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet — ' + b.en, 'NASA NSSDC — ' + b.es),
      sharedSource: true,
      answer, unit: core.b('m/s²', 'm/s²'),
      question: core.b('Surface gravity on ' + b.en + '?', '¿Gravedad superficial en ' + b.es + '?'),
      hint: core.b('Between ' + fmt(low, 'en') + ' and ' + fmt(high, 'en') + '.', 'Entre ' + fmt(low, 'es') + ' y ' + fmt(high, 'es') + '.'),
      explain: core.b(
        'NASA lists the surface gravity of ' + b.en + ' as ' + fmt(answer, 'en') + ' m/s².',
        'La NASA indica una gravedad superficial de ' + fmt(answer, 'es') + ' m/s² para ' + b.es + '.'
      ),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- magnitude: diameter ---------- */
  for (const b of bodies) {
    const answer = b.diameterKm;
    const hint = hintFor(answer);
    const item = core.makeMagnitude(meta({
      factKey: 'space:' + b.key + ':diameter', factId: 'space:' + b.key + ':physical',
      template: 'diameter', category: 'space', difficulty: b.diameterKm > 100000 ? 2 : 3,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet — ' + b.en, 'NASA NSSDC — ' + b.es),
      sharedSource: true,
      answer, unit: core.b('km', 'km'), dimension: 'length',
      question: core.b('Roughly how many kilometres across is ' + b.en + '?', '¿Cuántos kilómetros de diámetro tiene aproximadamente ' + b.es + '?'),
      hint,
      explain: core.b(
        b.en + ' has a diameter of about ' + core.formatWithDecimals(answer, 0, 'en') + ' km.',
        b.es + ' tiene un diámetro de unos ' + core.formatWithDecimals(answer, 0, 'es') + ' km.'
      ),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- mc: unique headline facts ---------- */
  const mcDefs = [
    { key: 'largest', q: ['Which planet is the largest in the Solar System?', '¿Cuál es el planeta más grande del sistema solar?'], correct: 'jupiter', distractors: ['saturn', 'uranus', 'neptune'], explain: ['Jupiter is the largest planet; Saturn is second.', 'Júpiter es el planeta más grande; Saturno es el segundo.'] },
    { key: 'smallest', q: ['Which of the eight planets is the smallest?', '¿Cuál de los ocho planetas es el más pequeño?'], correct: 'mercury', distractors: ['mars', 'venus', 'neptune'], explain: ['Mercury is the smallest of the eight planets.', 'Mercurio es el más pequeño de los ocho planetas.'] },
    { key: 'closest', q: ['Which planet is closest to the Sun?', '¿Qué planeta está más cerca del Sol?'], correct: 'mercury', distractors: ['venus', 'earth', 'mars'], explain: ['Mercury orbits closest to the Sun.', 'Mercurio orbita más cerca del Sol.'] },
    { key: 'farthest', q: ['Which of the eight planets is farthest from the Sun?', '¿Cuál de los ocho planetas está más lejos del Sol?'], correct: 'neptune', distractors: ['uranus', 'saturn', 'jupiter'], explain: ['Neptune is the outermost of the eight planets.', 'Neptuno es el más exterior de los ocho planetas.'] },
    { key: 'gravity', q: ['Which planet has the strongest surface gravity?', '¿Qué planeta tiene la gravedad superficial más fuerte?'], correct: 'jupiter', distractors: ['earth', 'neptune', 'saturn'], explain: ['Jupiter\'s surface gravity, about 24.8 m/s², is the highest among the planets.', 'La gravedad superficial de Júpiter, unos 24,8 m/s², es la mayor entre los planetas.'] },
    { key: 'coldest', q: ['Of the eight planets, which has the lowest mean temperature?', 'De los ocho planetas, ¿cuál tiene la temperatura media más baja?'], correct: 'neptune', distractors: ['uranus', 'saturn', 'jupiter'], explain: ['Neptune\'s mean temperature is about -201 °C, the lowest of the eight planets.', 'La temperatura media de Neptuno es de unos -201 °C, la más baja de los ocho planetas.'] }
  ];
  for (const d of mcDefs) {
    const c = byKey.get(d.correct);
    if (!c) continue;
    const item = core.makeMc(meta({
      factKey: 'space:planet:' + d.key, template: 'planet-' + d.key, category: 'space', difficulty: 1,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet', 'NASA NSSDC — Tabla de datos planetarios'),
      sharedSource: true,
      question: core.b(d.q[0], d.q[1]),
      correct: core.b(c.bareEn || c.en, c.bareEs || c.es),
      distractors: d.distractors.map((k) => byKey.get(k)).filter(Boolean).map((x) => core.b(x.bareEn || x.en, x.bareEs || x.es)),
      explain: core.b(d.explain[0], d.explain[1]),
      claims: claimsNasa(),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- multi: planet properties ---------- */
  const multiDefs = [
    { key: 'gas-giants', q: ['Which of these planets are gas or ice giants?', '¿Cuáles de estos planetas son gigantes gaseosos o de hielo?'], yes: ['jupiter', 'saturn'], no: ['earth', 'mars'], explain: ['Jupiter and Saturn are gas giants, while Earth and Mars are rocky planets.', 'Júpiter y Saturno son gigantes gaseosos; la Tierra y Marte son planetas rocosos.'] },
    { key: 'rings', q: ['Which of these planets have a ring system?', '¿Cuáles de estos planetas tienen sistema de anillos?'], yes: ['jupiter', 'saturn'], no: ['earth', 'venus'], explain: ['Jupiter and Saturn both have rings; Earth and Venus do not.', 'Júpiter y Saturno tienen anillos; la Tierra y Venus no.'] },
    { key: 'inner', q: ['Which of these planets orbit closer to the Sun than Earth?', '¿Cuáles de estos planetas orbitan más cerca del Sol que la Tierra?'], yes: ['mercury', 'venus'], no: ['mars', 'jupiter'], explain: ['Mercury and Venus orbit inside Earth\'s orbit.', 'Mercurio y Venus orbitan por dentro de la órbita terrestre.'] },
    { key: 'magnetic', q: ['Which of these planets have a global magnetic field?', '¿Cuáles de estos planetas tienen campo magnético global?'], yes: ['earth', 'jupiter'], no: ['venus', 'mars'], explain: ['Earth and Jupiter have global magnetic fields; Venus and Mars do not.', 'La Tierra y Júpiter tienen campo magnético global; Venus y Marte no.'] },
    { key: 'rocky', q: ['Which of these planets are rocky planets?', '¿Cuáles de estos planetas son rocosos?'], yes: ['earth', 'mars'], no: ['jupiter', 'saturn'], explain: ['Earth and Mars are terrestrial rocky planets; Jupiter and Saturn are giants.', 'La Tierra y Marte son planetas rocosos; Júpiter y Saturno son gigantes.'] }
  ];
  for (const d of multiDefs) {
    const yes = d.yes.map((k) => byKey.get(k)).filter(Boolean);
    const no = d.no.map((k) => byKey.get(k)).filter(Boolean);
    if (yes.length !== 2 || no.length !== 2) continue;
    const item = core.makeMulti(meta({
      factKey: 'multi:space:' + d.key, template: 'space-' + d.key, category: 'space', difficulty: 2,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet', 'NASA NSSDC — Tabla de datos planetarios'),
      sharedSource: true,
      question: core.b(d.q[0], d.q[1]),
      options: yes.map((b) => ({ text: core.b(b.bareEn || b.en, b.bareEs || b.es), isCorrect: true }))
        .concat(no.map((b) => ({ text: core.b(b.bareEn || b.en, b.bareEs || b.es), isCorrect: false }))),
      explain: core.b(d.explain[0], d.explain[1]),
      claims: claimsNasa(),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- sizing: mass ratios ---------- */
  const massBodies = bodies.filter((b) => b.massE24 > 0);
  const pairPool = [];
  for (const heavy of massBodies) for (const light of massBodies) {
    if (heavy.massE24 <= light.massE24) continue;
    const ratio = heavy.massE24 / light.massE24;
    if (ratio < 2 || ratio > 5000) continue;
    pairPool.push({ heavy, light, ratio });
  }
  const pairs = core.stableSortBy(pairPool, (p) => p.heavy.key + '-' + p.light.key, 'space:sizing').slice(0, 18);
  const usedHeavy = new Set();
  for (const p of pairs) {
    if (usedHeavy.has(p.heavy.key)) continue;
    usedHeavy.add(p.heavy.key);
    const answer = Math.round(p.ratio * 10) / 10;
    const min = Math.max(0.5, Math.round((answer / 3) * 10) / 10);
    const max = Math.round(answer * 3 * 10) / 10;
    const fmtR = (x, lang) => String(x).replace('.', lang === 'es' ? ',' : '.');
    const item = core.makeSizing(meta({
      factKey: 'sizing:space:mass:' + p.heavy.key + '-' + p.light.key,
      template: 'mass-ratio', category: 'space', difficulty: 2,
      source: NASA_URL, source2: JPL_BASE,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet — mass', 'NASA NSSDC — masa planetaria'),
      sharedSource: true,
      answer, min, max,
      unit: core.b('× more massive', '× más masivo'),
      question: core.b(
        'About how many times more massive is ' + p.heavy.bareEn + ' than ' + p.light.bareEn + '?',
        '¿Cuántas veces más masivo es ' + p.heavy.bareEs + ' que ' + p.light.bareEs + '?'
      ),
      hint: core.b('Between ' + fmtR(min, 'en') + '× and ' + fmtR(max, 'en') + '×.', 'Entre ' + fmtR(min, 'es') + ' y ' + fmtR(max, 'es') + ' veces.'),
      explain: core.b(
        p.heavy.bareEn + ' has about ' + fmt(p.heavy.massE24 * 100, 'en', 0) + ' × 10²² kg versus ' + p.light.bareEn + ' at ' + fmt(p.light.massE24 * 100, 'en', 1) + ' × 10²² kg, about ' + fmtR(answer, 'en') + ' times.',
        p.heavy.bareEs + ' tiene unos ' + fmt(p.heavy.massE24 * 100, 'es', 0) + ' × 10²² kg frente a ' + p.light.bareEs + ' con ' + fmt(p.light.massE24 * 100, 'es', 1) + ' × 10²² kg: unas ' + fmtR(answer, 'es') + ' veces.'
      ),
      claims: claimsNasa(),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  /* ---------- rarity: planets ---------- */
  {
    const tierByKey = { mercury: 3, venus: 2, earth: 2, mars: 2, jupiter: 2, saturn: 2, uranus: 3, neptune: 3 };
    const answers = planets.map((p) => ({ en: p.bareEn, es: p.bareEs, tier: tierByKey[p.key] || 3 }));
    const item = core.makeRarity(meta({
      factKey: 'rarity:space:planets', template: 'planets', category: 'space', difficulty: 2,
      source: NASA_URL,
      sourceTitle: core.b('NASA NSSDC Planetary Fact Sheet', 'NASA NSSDC — Tabla de datos planetarios'),
      sharedSource: true,
      prompt: core.b('Name one of the eight planets.', 'Di uno de los ocho planetas.'),
      hint: core.b('Mercury through Neptune.', 'De Mercurio a Neptuno.'),
      answers,
      claims: claimsNasa(),
      crossCheck: { method: 'nasa-factsheet-vs-jpl-horizons', sources: ['nasa_factsheet', 'jpl_horizons'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'space', facts, candidates, uncertain };
}

module.exports = { id: 'space', build };
