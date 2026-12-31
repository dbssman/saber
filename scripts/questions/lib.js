/* Saber — shared helpers for the question pipeline (zero dependencies, Node 18+).
   Used by validate.js, build.js, generate.js, promote.js and rework.js. */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const KINDS = ['mc', 'multi', 'numeric', 'magnitude', 'sizing', 'rarity'];
const STATUSES = ['draft', 'published', 'retired'];

const DEFAULT_PATHS = {
  bank: path.join(ROOT, 'content', 'bank'),
  seeds: path.join(ROOT, 'content', 'seeds'),
  drafts: path.join(ROOT, 'content', 'drafts'),
  public: path.join(ROOT, 'public'),
  reworkLog: path.join(ROOT, 'content', 'rework-log.json')
};

/* ---------------- text helpers ---------------- */

/** Lowercase, strip diacritics and punctuation (keeps consistency with public/logic.js). */
function normalizeText(s) {
  if (s == null) return '';
  return String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  // English function words (content-token near-duplicate detection)
  'the', 'and', 'for', 'from', 'that', 'this', 'with', 'you', 'your', 'are', 'was', 'were',
  'which', 'what', 'who', 'whom', 'whose', 'how', 'why', 'when', 'where', 'does', 'did',
  'have', 'has', 'had', 'into', 'a', 'an', 'is', 'be', 'been', 'being', 'of', 'in', 'on',
  'at', 'to', 'by', 'or', 'as', 'it', 'its', 'can', 'could', 'will', 'would', 'should',
  'may', 'might', 'must', 'not', 'no', 'than', 'then', 'there', 'here', 'also', 'over',
  'under', 'about', 'after', 'before', 'between', 'during', 'through', 'above', 'below',
  'each', 'every', 'some', 'any', 'all', 'more', 'most', 'other', 'such', 'only', 'own',
  'same', 'so', 'too', 'very', 'just', 'now', 'up', 'down', 'out', 'off', 'again', 'further',
  'once', 'do', 'done', 'these', 'those', 'their', 'them', 'they', 'we', 'our', 'us', 'he',
  'she', 'his', 'her', 'him', 'one', 'two', 'many', 'much', 'approximately', 'exactly',
  'identify', 'select', 'choose', 'won', 'win', 'wins', 'winning', 'took', 'take', 'takes',
  'taken', 'received', 'receive', 'receives', 'given', 'gave', 'give', 'named', 'called',
  'known', 'regarded', 'considered', 'held', 'hold', 'played', 'play', 'became', 'become',
  'made', 'make', 'set', 'born', 'died', 'die', 'live', 'lived', 'located', 'found', 'lies',
  'lie', 'belong', 'belongs', 'containing', 'contains', 'include', 'includes', 'including',
  'features', 'feature', 'stands', 'stand', 'using', 'used', 'use', 'formed', 'forms', 'form',
  'name', 'names', 'list', 'mention', 'give', 'like', 'such', 'e.g',
  // Spanish function words
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'y',
  'o', 'u', 'e', 'que', 'cual', 'cuales', 'quien', 'quienes', 'como', 'cuando', 'donde',
  'por', 'para', 'con', 'sin', 'sus', 'su', 'son', 'es', 'fue', 'era', 'ser', 'estar',
  'esta', 'estan', 'este', 'estos', 'estas', 'eso', 'esa', 'esos', 'esas', 'mas', 'pero',
  'segun', 'cada', 'entre', 'tiene', 'tienen', 'hay', 'se', 'lo', 'le', 'les', 'nos', 'te',
  'me', 'si', 'no', 'ya', 'muy', 'tambien', 'tan', 'todo', 'toda', 'todos', 'todas', 'otro',
  'otra', 'otros', 'otras', 'mismo', 'misma', 'desde', 'hasta', 'sobre', 'tras', 'ante',
  'bajo', 'contra', 'hacia', 'durante', 'mediante', 'cuyo', 'cuya', 'cuyos', 'cuyas',
  'cuantos', 'cuantas', 'cuanto', 'cuanta', 'aproximadamente', 'exactamente', 'elige',
  'escoge', 'selecciona', 'gano', 'ganaron', 'gana', 'ganar', 'recibio', 'recibieron',
  'recibe', 'recibir', 'toma', 'tomo', 'toman', 'tomar', 'nombrado', 'nombrada', 'llamo',
  'llama', 'llamado', 'llamada', 'conocido', 'conocida', 'considera', 'considerado',
  'celebra', 'celebraron', 'celebrar', 'jugo', 'jugaron', 'juega', 'jugar', 'hizo', 'hacen',
  'hacer', 'nacio', 'nacieron', 'nacer', 'murio', 'murieron', 'vivir', 'vive', 'encuentra',
  'encuentran', 'encontrar', 'forma', 'forman', 'pertenece', 'pertenecen', 'pertenecer',
  'incluye', 'incluyen', 'incluir', 'contiene', 'contienen', 'contener', 'usa', 'usan',
  'usar', 'utiliza', 'utilizan', 'utilizar', 'di', 'dime', 'nombra', 'menciona', 'nombre'
]);

/** Content tokens used for near-duplicate detection. */
function contentTokens(s) {
  const out = [];
  normalizeText(s).split(' ').forEach((w) => {
    // Keep short tokens too (chemical symbols like H/He, country codes, years)
    // so template-generated questions that differ only by a symbol are not
    // mistaken for near-duplicates.
    if (w && !STOP_WORDS.has(w)) out.push(w);
  });
  return out;
}

function jaccard(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  sa.forEach((x) => { if (sb.has(x)) inter += 1; });
  return inter / (sa.size + sb.size - inter);
}

/* ---------------- deterministic hashing / RNG ---------------- */

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function hash8(str) {
  return sha256Hex(str).slice(0, 8);
}

/** Mulberry32 PRNG seeded from a string (same primitive as public/logic.js). */
function seededRng(seedString) {
  const h = sha256Hex(seedString).slice(0, 8);
  let a = parseInt(h, 16) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/* ---------------- args ---------------- */

/** Minimal CLI parser: boolean flags + `--key value` / `--key=value` (repeatable keys become arrays). */
function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  const positionals = [];
  function add(key, val) {
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      if (!Array.isArray(values[key])) values[key] = [values[key]];
      values[key].push(val);
    } else {
      values[key] = val;
    }
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      for (let j = i + 1; j < argv.length; j++) positionals.push(argv[j]);
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        add(arg.slice(2, eq), arg.slice(eq + 1));
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          add(key, next);
          i += 1;
        } else {
          flags.add(key);
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return {
    positionals,
    has: (k) => flags.has(k) || Object.prototype.hasOwnProperty.call(values, k),
    get: (k, dflt) => (Object.prototype.hasOwnProperty.call(values, k) ? (Array.isArray(values[k]) ? values[k][values[k].length - 1] : values[k]) : dflt),
    all: (k) => {
      if (!Object.prototype.hasOwnProperty.call(values, k)) return [];
      return Array.isArray(values[k]) ? values[k] : [values[k]];
    }
  };
}

/* ---------------- files ---------------- */

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function bankFile(bankDir, kind) {
  return path.join(bankDir, kind + '.json');
}

/** Read all three bank files. Returns `{ banks, errors }` without throwing on missing/invalid JSON. */
function readBanks(bankDir) {
  const banks = {};
  const errors = [];
  for (const kind of KINDS) {
    const file = bankFile(bankDir, kind);
    if (!fs.existsSync(file)) {
      errors.push('Missing bank file: ' + file);
      banks[kind] = null;
      continue;
    }
    try {
      banks[kind] = readJson(file);
    } catch (err) {
      errors.push('Invalid JSON in ' + file + ': ' + err.message);
      banks[kind] = null;
    }
  }
  return { banks, errors };
}

/* ---------------- runtime projection ---------------- */

function bilingual(obj) {
  return { en: obj.en, es: obj.es };
}

function runtimeAnswer(a) {
  const out = { en: a.en, es: a.es, tier: a.tier };
  if (Array.isArray(a.aliases) && a.aliases.length) out.aliases = a.aliases.slice();
  if (Array.isArray(a.synonyms) && a.synonyms.length) out.synonyms = a.synonyms.slice();
  return out;
}

/** Strip editorial metadata to the exact runtime item shape the app expects. */
function toRuntimeItem(kind, item) {
  function attachShared(out) {
    if (Number.isInteger(item.difficulty) && item.difficulty >= 1 && item.difficulty <= 3) {
      out.difficulty = item.difficulty;
    }
    if (Array.isArray(item.categories) && item.categories.length) {
      out.categories = item.categories.slice();
    }
    if (typeof item.factKey === 'string' && item.factKey.trim()) {
      out.factKey = item.factKey.trim();
    }
    if (Array.isArray(item.variants) && item.variants.length) {
      out.variants = item.variants.map(bilingual);
    }
    if (typeof item.source === 'string' && item.source.trim()) {
      out.source = item.source.trim();
    }
    if (item.sourceTitle && typeof item.sourceTitle === 'object' && item.sourceTitle.en && item.sourceTitle.es) {
      out.sourceTitle = bilingual(item.sourceTitle);
    }
    return out;
  }
  if (kind === 'mc') {
    return attachShared({
      id: item.id,
      category: item.category,
      correct: item.correct,
      question: bilingual(item.question),
      options: item.options.map(bilingual),
      explain: bilingual(item.explain)
    });
  }
  if (kind === 'multi') {
    return attachShared({
      id: item.id,
      category: item.category,
      correct: item.correct.slice(),
      question: bilingual(item.question),
      options: item.options.map(bilingual),
      explain: bilingual(item.explain)
    });
  }
  if (kind === 'magnitude' || kind === 'numeric') {
    const out = {
      id: item.id,
      category: item.category,
      answer: item.answer,
      unit: bilingual(item.unit)
    };
    if (item.dimension !== undefined) out.dimension = item.dimension;
    out.question = bilingual(item.question);
    out.hint = bilingual(item.hint);
    out.explain = bilingual(item.explain);
    return attachShared(out);
  }
  if (kind === 'sizing') {
    return attachShared({
      id: item.id,
      category: item.category,
      answer: item.answer,
      min: item.min,
      max: item.max,
      unit: bilingual(item.unit),
      question: bilingual(item.question),
      hint: bilingual(item.hint),
      explain: bilingual(item.explain)
    });
  }
  return attachShared({
    id: item.id,
    category: item.category,
    prompt: bilingual(item.prompt),
    hint: bilingual(item.hint),
    answers: item.answers.map(runtimeAnswer)
  });
}

/** Published items only, in bank order, projected to runtime shape. */
function runtimeData(banks) {
  const data = {};
  for (const kind of KINDS) {
    const bank = banks[kind];
    const items = bank && Array.isArray(bank.items) ? bank.items : [];
    data[kind] = items.filter((it) => it && it.status === 'published').map((it) => toRuntimeItem(kind, it));
  }
  return data;
}

/** Retired items only, in bank order, projected to the same runtime shape.
    Old archive/challenge links keep resolving against this map even though
    retired items are excluded from the live `questions.js` bank. */
function legacyData(banks) {
  const data = {};
  for (const kind of KINDS) {
    const bank = banks[kind];
    const items = bank && Array.isArray(bank.items) ? bank.items : [];
    data[kind] = items.filter((it) => it && it.status === 'retired').map((it) => toRuntimeItem(kind, it));
  }
  return data;
}

module.exports = {
  ROOT,
  KINDS,
  STATUSES,
  DEFAULT_PATHS,
  normalizeText,
  contentTokens,
  jaccard,
  sha256Hex,
  hash8,
  seededRng,
  shuffle,
  clone,
  parseArgs,
  readJson,
  writeJson,
  bankFile,
  readBanks,
  toRuntimeItem,
  runtimeData,
  legacyData
};
