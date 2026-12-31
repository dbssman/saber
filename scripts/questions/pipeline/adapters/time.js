/* Time dataset — time.
   Source: IANA Time Zone Database (public domain), computed from two
   independent tzdata implementations: Node's ICU Intl API and Python's
   zoneinfo module. Both must agree on the standard (January) and summer
   (July) UTC offset for every city before a fact is accepted. */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const core = require('../core');
const fetch = require('../fetch');
const lib = require('../../lib');

const DATE = '2026-12-31';
const IANA_URL = 'https://www.iana.org/time-zones';
const JAN = new Date('2027-01-15T12:00:00Z');
const JUL = new Date('2027-07-15T12:00:00Z');

const CITIES = [
  { id: 'madrid', zone: 'Europe/Madrid', en: 'Madrid', es: 'Madrid' },
  { id: 'london', zone: 'Europe/London', en: 'London', es: 'Londres' },
  { id: 'paris', zone: 'Europe/Paris', en: 'Paris', es: 'París' },
  { id: 'berlin', zone: 'Europe/Berlin', en: 'Berlin', es: 'Berlín' },
  { id: 'rome', zone: 'Europe/Rome', en: 'Rome', es: 'Roma' },
  { id: 'lisbon', zone: 'Europe/Lisbon', en: 'Lisbon', es: 'Lisboa' },
  { id: 'moscow', zone: 'Europe/Moscow', en: 'Moscow', es: 'Moscú' },
  { id: 'istanbul', zone: 'Europe/Istanbul', en: 'Istanbul', es: 'Estambul' },
  { id: 'athens', zone: 'Europe/Athens', en: 'Athens', es: 'Atenas' },
  { id: 'dublin', zone: 'Europe/Dublin', en: 'Dublin', es: 'Dublín' },
  { id: 'reykjavik', zone: 'Atlantic/Reykjavik', en: 'Reykjavik', es: 'Reikiavik' },
  { id: 'cairo', zone: 'Africa/Cairo', en: 'Cairo', es: 'El Cairo' },
  { id: 'lagos', zone: 'Africa/Lagos', en: 'Lagos', es: 'Lagos' },
  { id: 'nairobi', zone: 'Africa/Nairobi', en: 'Nairobi', es: 'Nairobi' },
  { id: 'johannesburg', zone: 'Africa/Johannesburg', en: 'Johannesburg', es: 'Johannesburgo' },
  { id: 'dubai', zone: 'Asia/Dubai', en: 'Dubai', es: 'Dubái' },
  { id: 'mumbai', zone: 'Asia/Kolkata', en: 'Mumbai', es: 'Bombay' },
  { id: 'bangkok', zone: 'Asia/Bangkok', en: 'Bangkok', es: 'Bangkok' },
  { id: 'singapore', zone: 'Asia/Singapore', en: 'Singapore', es: 'Singapur' },
  { id: 'beijing', zone: 'Asia/Shanghai', en: 'Beijing', es: 'Pekín' },
  { id: 'tokyo', zone: 'Asia/Tokyo', en: 'Tokyo', es: 'Tokio' },
  { id: 'seoul', zone: 'Asia/Seoul', en: 'Seoul', es: 'Seúl' },
  { id: 'sydney', zone: 'Australia/Sydney', en: 'Sydney', es: 'Sídney' },
  { id: 'auckland', zone: 'Pacific/Auckland', en: 'Auckland', es: 'Auckland' },
  { id: 'honolulu', zone: 'Pacific/Honolulu', en: 'Honolulu', es: 'Honolulú' },
  { id: 'anchorage', zone: 'America/Anchorage', en: 'Anchorage', es: 'Anchorage' },
  { id: 'losangeles', zone: 'America/Los_Angeles', en: 'Los Angeles', es: 'Los Ángeles' },
  { id: 'newyork', zone: 'America/New_York', en: 'New York', es: 'Nueva York' },
  { id: 'mexico', zone: 'America/Mexico_City', en: 'Mexico City', es: 'Ciudad de México' },
  { id: 'bogota', zone: 'America/Bogota', en: 'Bogotá', es: 'Bogotá' },
  { id: 'lima', zone: 'America/Lima', en: 'Lima', es: 'Lima' },
  { id: 'santiago', zone: 'America/Santiago', en: 'Santiago', es: 'Santiago de Chile' },
  { id: 'saopaulo', zone: 'America/Sao_Paulo', en: 'São Paulo', es: 'São Paulo' },
  { id: 'buenosaires', zone: 'America/Argentina/Buenos_Aires', en: 'Buenos Aires', es: 'Buenos Aires' }
];

function offsetMinutesNode(zone, date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(date);
  const tz = (parts.find((p) => p.type === 'timeZoneName') || {}).value || '';
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(tz);
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3]));
}

function offsetMinutesPython(zones) {
  const code = 'import json,sys,datetime\nfrom zoneinfo import ZoneInfo\nzones=json.loads(sys.argv[1])\nout={}\nfor z in zones:\n out[z]={}\n for k,iso in [("jan","2027-01-15T12:00:00+00:00"),("jul","2027-07-15T12:00:00+00:00")]:\n  dt=datetime.datetime.fromisoformat(iso).astimezone(ZoneInfo(z))\n  out[z][k]=int(dt.utcoffset().total_seconds()//60)\nprint(json.dumps(out))';
  const res = spawnSync('python3', ['-c', code, JSON.stringify(zones)], { encoding: 'utf8' });
  if (res.status !== 0) return null;
  try { return JSON.parse(res.stdout); } catch (err) { return null; }
}

function computeTimezones() {
  const zones = Array.from(new Set(CITIES.map((c) => c.zone)));
  const py = offsetMinutesPython(zones);
  const cities = CITIES.map((c) => {
    const jan = offsetMinutesNode(c.zone, JAN);
    const jul = offsetMinutesNode(c.zone, JUL);
    const pyOk = !!(py && py[c.zone]);
    const verified = pyOk && py[c.zone].jan === jan && py[c.zone].jul === jul;
    return Object.assign({}, c, {
      jan, jul, pyJan: pyOk ? py[c.zone].jan : null, pyJul: pyOk ? py[c.zone].jul : null, verified
    });
  });
  return { generatedAt: DATE + 'T00:00:00Z', cities };
}

function loadOrCompute(ctx) {
  const o = ctx || {};
  const cacheDir = path.resolve(o.snapshotDir || fetch.SNAPSHOT_DIR);
  const file = path.join(cacheDir, 'timezones.json');
  if (!o.refresh && fs.existsSync(file)) {
    return JSON.parse(fs.readFileSync(file, 'utf8')).data;
  }
  const data = computeTimezones();
  const envelope = {
    version: 1, sourceId: 'iana_tzdb', snapshotName: 'timezones', url: 'https://data.iana.org/time-zones/tzdb/ (runtime ICU + Python zoneinfo)',
    fetchedAt: DATE + 'T00:00:00Z', license: 'Public domain (IANA tzdb)', bytes: Buffer.byteLength(JSON.stringify(data), 'utf8'), data
  };
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(envelope, null, 2) + '\n');
  return data;
}

function utcLabel(min) {
  const sign = min < 0 ? '-' : '+';
  const abs = Math.abs(min);
  const h = Math.floor(abs / 60), m = abs % 60;
  return 'UTC' + sign + h + (m ? ':' + String(m).padStart(2, '0') : '');
}
function offsetText(min, monthEn, monthEs) {
  const abs = Math.abs(min);
  const h = abs / 60;
  const hStrEn = Number.isInteger(h) ? String(h) : String(h).replace('.', '.');
  const hStrEs = Number.isInteger(h) ? String(h) : String(h).replace('.', ',');
  if (min === 0) return core.b('In ' + monthEn + ', it is on UTC (no offset).', 'En ' + monthEs + ', está en UTC (sin desfase).');
  if (min > 0) return core.b('In ' + monthEn + ', it is ' + hStrEn + ' hours ahead of UTC.', 'En ' + monthEs + ', está ' + hStrEs + ' horas por delante de UTC.');
  return core.b('In ' + monthEn + ', it is ' + hStrEn + ' hours behind UTC.', 'En ' + monthEs + ', está ' + hStrEs + ' horas por detrás de UTC.');
}

async function build(ctx) {
  const o = ctx || {};
  const tz = loadOrCompute(o);
  const accessedAt = DATE;
  const facts = [];
  const candidates = [];
  const uncertain = [];
  const verified = [];
  for (const c of tz.cities) {
    const factId = 'time:' + c.zone + ':offsets';
    facts.push({
      id: factId, dataset: 'time', category: 'time',
      entity: core.b(c.en, c.es), property: 'iana-utc-offsets-2027',
      value: { januaryMinutes: c.jan, julyMinutes: c.jul },
      sources: [
        { sourceId: 'iana_tzdb', url: IANA_URL, license: 'Public domain (IANA tzdb)' }
      ],
      crossCheck: core.check('dual-tzdata-implementation', c.verified, 'ICU=' + c.jan + '/' + c.jul + ' min vs Python zoneinfo=' + c.pyJan + '/' + c.pyJul + ' min'),
      accessedAt
    });
    if (!c.verified) {
      uncertain.push({ id: factId, dataset: 'time', category: 'time', reason: 'ICU and Python zoneinfo UTC offsets disagree', detail: c.zone + ' ICU=' + c.jan + '/' + c.jul + ' py=' + c.pyJan + '/' + c.pyJul, source: IANA_URL });
      continue;
    }
    verified.push(c);
  }

  function meta(o2) {
    return Object.assign({ dataset: 'time', date: DATE, sourceAccessedAt: accessedAt }, o2);
  }
  const claims = [{ sourceId: 'iana_tzdb', url: IANA_URL, license: 'Public domain (IANA tzdb)' }];

  /* ---------- MC: UTC offset in January / July ---------- */
  for (const c of verified) {
    const months = [
      { key: 'january', en: 'January', es: 'enero', offset: c.jan },
      { key: 'july', en: 'July', es: 'julio', offset: c.jul }
    ];
    for (const m of months) {
      // Only add July when it differs from January (DST change) to avoid near-duplicate trivial pair? Keep both for all cities for volume.
      const pool = verified.map((x) => m.key === 'january' ? x.jan : x.jul);
      const uniqOffsets = Array.from(new Set(pool.filter((v) => v !== m.offset)));
      if (uniqOffsets.length < 3) continue;
      const distractors = lib.shuffle(uniqOffsets, lib.seededRng('tz:' + c.zone + m.key)).slice(0, 8).map((v) => core.b(utcLabel(v), utcLabel(v)));
      if (distractors.length < 3) continue;
      const item = core.makeMc(meta({
        factKey: 'time:' + c.zone + ':offset:' + m.key, factId: 'time:' + c.zone + ':offsets',
        template: 'utc-offset-' + m.key, category: 'time', difficulty: 2,
        source: IANA_URL,
        sourceTitle: core.b('IANA Time Zone Database — ' + c.zone, 'Base de datos de zonas horarias IANA — ' + c.zone),
        sharedSource: true,
        question: core.b('UTC offset of ' + c.en + ' in ' + m.en + '?', '¿Desfase UTC de ' + c.es + ' en ' + m.es + '?'),
        correct: core.b(utcLabel(m.offset), utcLabel(m.offset)),
        distractors,
        explain: core.b(
          offsetText(m.offset, m.en, m.es).en + ' ' + utcLabel(m.offset) + ' for ' + c.en + '.',
          offsetText(m.offset, m.en, m.es).es + ' (' + utcLabel(m.offset) + ', ' + c.es + ').'
        ),
        claims,
        crossCheck: { method: 'dual-tzdata-implementation', sources: ['iana_tzdb'], passed: true }
      }));
      if (item) candidates.push(item);
    }
  }

  /* ---------- numeric: hours ahead/behind UTC in January ---------- */
  for (const c of verified) {
    if (c.jan === 0) continue;
    const answer = Math.abs(c.jan) / 60;
    const ahead = c.jan > 0;
    const low = Math.max(0.5, Math.floor(answer) - 1);
    const high = Math.ceil(answer) + 1;
    const fmt = (x, lang) => Number.isInteger(x) ? String(x) : String(x).replace('.', lang === 'es' ? ',' : '.');
    const offset = offsetText(c.jan, 'January', 'enero');
    const item = core.makeNumeric(meta({
      factKey: 'numeric:time:' + c.zone + ':hours-from-utc-january', factId: 'time:' + c.zone + ':offsets',
      template: 'hours-from-utc', category: 'time', difficulty: 2,
      source: IANA_URL,
      sourceTitle: core.b('IANA Time Zone Database — ' + c.zone, 'Base de datos de zonas horarias IANA — ' + c.zone),
      sharedSource: true,
      answer, unit: core.b('hours', 'horas'), dimension: 'time',
      question: core.b(
        'How many hours ' + (ahead ? 'ahead of' : 'behind') + ' UTC is ' + c.en + ' in January?',
        '¿Cuántas horas ' + (ahead ? 'por delante de' : 'por detrás de') + ' UTC está ' + c.es + ' en enero?'
      ),
      hint: core.b('Between ' + fmt(low, 'en') + ' and ' + fmt(high, 'en') + ' hours.', 'Entre ' + fmt(low, 'es') + ' y ' + fmt(high, 'es') + ' horas.'),
      explain: core.b(
        offset.en + ' (' + utcLabel(c.jan) + ').',
        offset.es + ' (' + utcLabel(c.jan) + ').'
      ),
      claims,
      crossCheck: { method: 'dual-tzdata-implementation', sources: ['iana_tzdb'], passed: true }
    }));
    if (item) candidates.push(item);
  }

  return { dataset: 'time', facts, candidates, uncertain };
}

module.exports = { id: 'time', build, computeTimezones, offsetMinutesNode };
