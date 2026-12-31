/* Saber — custom backend progress/scores sync, custom presets and tournaments.
   All reads/writes are parameterized PostgreSQL queries scoped by the
   authenticated session user id; writes run in one transaction. Merge rules:

   - settings:      last-writer-wins by clientUpdatedAt
   - daily_results: one row per (user, date); higher score wins, tie -> latest
                    clientUpdatedAt; fun is latest non-null; repair comes from
                    the winning score record
   - runs:          idempotent by (user, clientId); immutable except fun, which
                    is latest non-null by clientUpdatedAt
   - user_presets:  upsert by (user, slug)
   - tournaments:   upsert by (user, id)
*/
'use strict';

const { nowIso, newId, parseJson } = require('./db');

const MAX_SYNC_BODY = 64 * 1024;
const MAX_DAILY_RESULTS = 400;
const MAX_RUNS = 400;
const MAX_PRESETS = 50;
const MAX_TOURNAMENTS = 50;
const MAX_JSON_FIELD = 16 * 1024;
const MAX_DATE_ITEMS = 32;
const MIX_KINDS = ['mc', 'multi', 'numeric', 'mag', 'sizing', 'rarity'];
const RUN_MODES = ['daily', 'practice', 'blitz', 'archive', 'challenge', 'turn', 'golden', 'grid', 'tournament'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_RE = /^[a-z0-9-]{1,44}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const PRESET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TOUR_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isDateKey(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function timestampMs(value) {
  const ms = Date.parse(String(value == null ? '' : value));
  return Number.isFinite(ms) ? ms : NaN;
}

function checkTimestamp(value, field, details) {
  if (typeof value !== 'string' || !value.trim() || value.length > 48 || !Number.isFinite(timestampMs(value))) {
    details.push(field + ' must be an ISO timestamp');
    return null;
  }
  return value.trim();
}

function jsonSize(value) {
  try { return JSON.stringify(value).length; } catch (err) { return Infinity; }
}

function normalizeName(raw, field, details) {
  let en = '';
  let es = '';
  if (typeof raw === 'string') {
    en = raw.trim();
    es = raw.trim();
  } else if (isPlainObject(raw)) {
    en = typeof raw.en === 'string' ? raw.en.trim() : '';
    es = typeof raw.es === 'string' ? raw.es.trim() : '';
  } else if (isPlainObject(raw)) {
    en = typeof raw.nameEn === 'string' ? raw.nameEn.trim() : '';
    es = typeof raw.nameEs === 'string' ? raw.nameEs.trim() : '';
  }
  if ((!en || !es) && isPlainObject(raw)) {
    if (!en && typeof raw.nameEn === 'string') en = raw.nameEn.trim();
    if (!es && typeof raw.nameEs === 'string') es = raw.nameEs.trim();
  }
  if (!en || !es) details.push(field + '.en and ' + field + '.es are required');
  if (en.length > 48 || es.length > 48) details.push(field + ' is too long (max 48)');
  return { en: en.slice(0, 48), es: es.slice(0, 48) };
}

function countPattern(pattern) {
  const counts = {};
  for (const kind of MIX_KINDS) counts[kind] = 0;
  for (const kind of pattern || []) if (Object.prototype.hasOwnProperty.call(counts, kind)) counts[kind] += 1;
  return counts;
}

function validatePreset(raw, index, details) {
  const prefix = 'presets[' + index + ']';
  if (!isPlainObject(raw)) {
    details.push(prefix + ' must be an object');
    return null;
  }
  let slug = '';
  if (typeof raw.slug === 'string') slug = raw.slug.trim();
  else if (typeof raw.id === 'string') slug = raw.id.trim().replace(/^custom-/, '');
  if (!SLUG_RE.test(slug)) {
    details.push(prefix + '.slug must match /^[a-z0-9-]{1,44}$/');
    return null;
  }
  const id = 'custom-' + slug;
  const name = normalizeName(raw.name != null ? raw.name : raw, prefix + '.name', details);
  const catsRaw = Array.isArray(raw.categories) ? raw.categories : null;
  let categories = [];
  if (!catsRaw || !catsRaw.length || catsRaw.length > 13) {
    details.push(prefix + '.categories must be a non-empty array of 1-13 ids');
  } else {
    let all = false;
    for (const c of catsRaw) {
      if (typeof c !== 'string' || (c !== '*' && !/^[a-z0-9-]{1,24}$/.test(c))) {
        details.push(prefix + '.categories contains an invalid category');
        continue;
      }
      if (c === '*') { all = true; break; }
      if (categories.indexOf(c) === -1) categories.push(c);
    }
    if (all) categories = ['*'];
    else if (!categories.length) details.push(prefix + '.categories must include "*" or a category id');
  }
  const configSrc = isPlainObject(raw.config) ? raw.config : raw;
  const patternRaw = Array.isArray(configSrc.pattern) ? configSrc.pattern : null;
  const countsRaw = isPlainObject(configSrc.counts) ? configSrc.counts : null;
  if (!patternRaw && !countsRaw) {
    details.push(prefix + ' requires a pattern or counts recipe');
  }
  let pattern = null;
  if (patternRaw) {
    if (patternRaw.length !== 8) details.push(prefix + '.pattern must contain exactly 8 prompts');
    for (const kind of patternRaw) {
      if (MIX_KINDS.indexOf(kind) === -1) details.push(prefix + '.pattern has unknown question type "' + kind + '"');
    }
    pattern = patternRaw.slice();
  }
  let counts = null;
  if (countsRaw) {
    counts = {};
    let total = 0;
    for (const kind of MIX_KINDS) {
      const n = countsRaw[kind] == null ? 0 : countsRaw[kind];
      if (!Number.isInteger(n) || n < 0) details.push(prefix + '.counts.' + kind + ' must be a non-negative integer');
      counts[kind] = Number.isInteger(n) && n >= 0 ? n : 0;
      total += counts[kind];
    }
    if (total !== 8) details.push(prefix + '.counts must add up to exactly 8 prompts');
  }
  const modesRaw = Array.isArray(configSrc.modes) ? configSrc.modes : null;
  let modes = ['blitz', 'turn', 'golden', 'grid'];
  if (modesRaw) {
    modes = modesRaw.filter((m) => ['blitz', 'turn', 'golden', 'grid'].indexOf(m) !== -1);
  }
  if (!pattern && counts) {
    // Derive the deterministic round-robin pattern used by the client logic.
    const rem = Object.assign({}, counts);
    pattern = [];
    let guard = 0;
    while (pattern.length < 8 && guard < 64) {
      let added = false;
      for (const kind of MIX_KINDS) {
        if (rem[kind] > 0) { pattern.push(kind); rem[kind] -= 1; added = true; }
      }
      if (!added) break;
      guard += 1;
    }
  }
  const config = {};
  if (pattern) config.pattern = pattern;
  if (counts) config.counts = counts;
  config.modes = modes;
  if (jsonSize(config) > 4096) details.push(prefix + ' config is too large');
  let updatedAt = null;
  if (raw.clientUpdatedAt != null || raw.updatedAt != null) {
    updatedAt = checkTimestamp(raw.clientUpdatedAt != null ? raw.clientUpdatedAt : raw.updatedAt, prefix + '.updatedAt', details);
  }
  return {
    id,
    slug,
    name,
    categories,
    config,
    pattern: pattern || [],
    counts: counts || countPattern(pattern || []),
    modes,
    updatedAt
  };
}

function validateTournament(raw, index, details) {
  const prefix = 'tournaments[' + index + ']';
  if (!isPlainObject(raw)) {
    details.push(prefix + ' must be an object');
    return null;
  }
  let id = '';
  if (typeof raw.id === 'string' && TOUR_ID_RE.test(raw.id.trim())) id = raw.id.trim();
  else if (raw.id == null) id = 'tour-' + newId().slice(0, 12);
  else details.push(prefix + '.id is invalid');
  const name = normalizeName(raw.name != null ? raw.name : raw, prefix + '.name', details);
  const presetId = typeof raw.presetId === 'string' ? raw.presetId.trim() : '';
  if (!PRESET_ID_RE.test(presetId)) details.push(prefix + '.presetId is required (max 48 chars)');
  const category = raw.category == null ? 'all' : String(raw.category);
  if (!/^[a-z0-9-]{1,24}$/.test(category)) details.push(prefix + '.category is invalid');
  const days = raw.days == null ? 1 : raw.days;
  if (!Number.isInteger(days) || days < 1 || days > 14) details.push(prefix + '.days must be an integer 1-14');
  let startDate = null;
  if (raw.startDate != null && raw.startDate !== '') {
    if (!isDateKey(raw.startDate)) details.push(prefix + '.startDate must be YYYY-MM-DD');
    else startDate = raw.startDate;
  }
  let doneDays = [];
  if (raw.doneDays != null) {
    if (!Array.isArray(raw.doneDays) || raw.doneDays.length > 14) {
      details.push(prefix + '.doneDays must be an array (max 14)');
    } else {
      for (const d of raw.doneDays) {
        if (!Number.isInteger(d) || d < 0 || d > 13) details.push(prefix + '.doneDays contains an invalid day');
        else if (doneDays.indexOf(d) === -1) doneDays.push(d);
      }
      doneDays.sort((a, b) => a - b);
    }
  }
  let createdAt = null;
  if (raw.createdAt != null) createdAt = checkTimestamp(raw.createdAt, prefix + '.createdAt', details);
  let updatedAt = null;
  if (raw.updatedAt != null) updatedAt = checkTimestamp(raw.updatedAt, prefix + '.updatedAt', details);
  return {
    id,
    name,
    presetId,
    category,
    days,
    startDate,
    doneDays,
    createdAt,
    updatedAt
  };
}

function validateSyncPayload(body, options) {
  const opts = options || {};
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const details = [];
  if (!isPlainObject(body)) {
    return { ok: false, details: ['body must be a JSON object'] };
  }
  const out = {};

  if (body.settings != null) {
    if (!isPlainObject(body.settings)) {
      details.push('settings must be an object');
    } else {
      const s = {};
      if (body.settings.lang != null) {
        if (body.settings.lang !== 'en' && body.settings.lang !== 'es') details.push("settings.lang must be 'en' or 'es'");
        else s.lang = body.settings.lang;
      }
      if (body.settings.mix != null) {
        if (typeof body.settings.mix !== 'string' || !PRESET_ID_RE.test(body.settings.mix)) {
          details.push('settings.mix is invalid');
        } else s.mix = body.settings.mix;
      }
      s.clientUpdatedAt = body.settings.clientUpdatedAt != null
        ? checkTimestamp(body.settings.clientUpdatedAt, 'settings.clientUpdatedAt', details)
        : nowIso(now());
      out.settings = s;
    }
  }

  if (body.dailyResults != null) {
    if (!Array.isArray(body.dailyResults)) {
      details.push('dailyResults must be an array');
    } else if (body.dailyResults.length > MAX_DAILY_RESULTS) {
      details.push('dailyResults exceeds ' + MAX_DAILY_RESULTS + ' entries');
    } else {
      out.dailyResults = [];
      body.dailyResults.forEach((raw, index) => {
        const prefix = 'dailyResults[' + index + ']';
        if (!isPlainObject(raw)) { details.push(prefix + ' must be an object'); return; }
        if (!isDateKey(raw.date)) details.push(prefix + '.date must be YYYY-MM-DD');
        if (typeof raw.preset !== 'string' || !PRESET_ID_RE.test(raw.preset)) details.push(prefix + '.preset is invalid');
        const score = raw.score;
        const maxScore = raw.maxScore;
        if (!Number.isInteger(score) || score < 0 || score > DAILY_MAX_POINTS) details.push(prefix + '.score must be an integer 0-' + DAILY_MAX_POINTS);
        if (!Number.isInteger(maxScore) || maxScore <= 0 || maxScore > DAILY_MAX_POINTS) details.push(prefix + '.maxScore must be an integer 1-' + DAILY_MAX_POINTS);
        if (Number.isInteger(score) && Number.isInteger(maxScore) && score > maxScore) details.push(prefix + '.score cannot exceed maxScore');
        const normalizedDaily = normalizeDailyScale(score, maxScore);
        const marks = raw.marks == null ? [] : raw.marks;
        const items = raw.items == null ? [] : raw.items;
        const answers = raw.answers == null ? [] : raw.answers;
        if (!Array.isArray(marks) || marks.length > MAX_DATE_ITEMS || jsonSize(marks) > MAX_JSON_FIELD) details.push(prefix + '.marks is invalid');
        if (!Array.isArray(items) || items.length > MAX_DATE_ITEMS || jsonSize(items) > MAX_JSON_FIELD) details.push(prefix + '.items is invalid');
        if ((!Array.isArray(answers) && !isPlainObject(answers)) || jsonSize(answers) > MAX_JSON_FIELD) details.push(prefix + '.answers is invalid');
        let fun = null;
        if (raw.fun != null) {
          if (typeof raw.fun !== 'boolean') details.push(prefix + '.fun must be a boolean or null');
          else fun = raw.fun;
        }
        let repair = null;
        if (raw.repair != null) {
          if (!isPlainObject(raw.repair) || jsonSize(raw.repair) > 1024) details.push(prefix + '.repair must be an object or null');
          else repair = raw.repair;
        }
        const clientUpdatedAt = raw.clientUpdatedAt != null
          ? checkTimestamp(raw.clientUpdatedAt, prefix + '.clientUpdatedAt', details)
          : nowIso(now());
        out.dailyResults.push({
          date: raw.date,
          preset: raw.preset,
          score: normalizedDaily.score,
          maxScore: normalizedDaily.maxScore,
          marks,
          items,
          answers,
          fun,
          repair,
          clientUpdatedAt
        });
      });
    }
  }

  if (body.runs != null) {
    if (!Array.isArray(body.runs)) {
      details.push('runs must be an array');
    } else if (body.runs.length > MAX_RUNS) {
      details.push('runs exceeds ' + MAX_RUNS + ' entries');
    } else {
      out.runs = [];
      body.runs.forEach((raw, index) => {
        const prefix = 'runs[' + index + ']';
        if (!isPlainObject(raw)) { details.push(prefix + ' must be an object'); return; }
        if (typeof raw.clientId !== 'string' || !ID_RE.test(raw.clientId)) details.push(prefix + '.clientId must be 1-80 URL-safe chars');
        if (!isDateKey(raw.date)) details.push(prefix + '.date must be YYYY-MM-DD');
        if (typeof raw.mode !== 'string' || RUN_MODES.indexOf(raw.mode) === -1) details.push(prefix + '.mode is invalid');
        if (typeof raw.preset !== 'string' || !PRESET_ID_RE.test(raw.preset)) details.push(prefix + '.preset is invalid');
        const score = raw.score;
        const maxScore = raw.maxScore;
        if (!Number.isInteger(score) || score < 0 || score > DAILY_MAX_POINTS) details.push(prefix + '.score must be an integer 0-' + DAILY_MAX_POINTS);
        if (!Number.isInteger(maxScore) || maxScore < 0 || maxScore > DAILY_MAX_POINTS) details.push(prefix + '.maxScore must be an integer 0-' + DAILY_MAX_POINTS);
        if (Number.isInteger(score) && Number.isInteger(maxScore) && score > maxScore) details.push(prefix + '.score cannot exceed maxScore');
        const normRun = raw.mode === 'daily' && maxScore > 0 ? normalizeDailyScale(score, maxScore) : { score, maxScore };
        let fun = null;
        if (raw.fun != null) {
          if (typeof raw.fun !== 'boolean') details.push(prefix + '.fun must be a boolean or null');
          else fun = raw.fun;
        }
        const clientUpdatedAt = raw.clientUpdatedAt != null
          ? checkTimestamp(raw.clientUpdatedAt, prefix + '.clientUpdatedAt', details)
          : nowIso(now());
        out.runs.push({
          clientId: raw.clientId,
          date: raw.date,
          mode: raw.mode,
          preset: raw.preset,
          score: normRun.score,
          maxScore: normRun.maxScore,
          fun,
          clientUpdatedAt
        });
      });
    }
  }

  if (body.presets != null) {
    if (!Array.isArray(body.presets)) {
      details.push('presets must be an array');
    } else if (body.presets.length > MAX_PRESETS) {
      details.push('presets exceeds ' + MAX_PRESETS + ' entries');
    } else {
      out.presets = body.presets.map((raw, index) => validatePreset(raw, index, details)).filter(Boolean);
    }
  }

  if (body.tournaments != null) {
    if (!Array.isArray(body.tournaments)) {
      details.push('tournaments must be an array');
    } else if (body.tournaments.length > MAX_TOURNAMENTS) {
      details.push('tournaments exceeds ' + MAX_TOURNAMENTS + ' entries');
    } else {
      out.tournaments = body.tournaments.map((raw, index) => validateTournament(raw, index, details)).filter(Boolean);
    }
  }

  if (body.deletedPresets != null) {
    if (!Array.isArray(body.deletedPresets) || body.deletedPresets.length > MAX_PRESETS) {
      details.push('deletedPresets must be an array (max ' + MAX_PRESETS + ')');
    } else {
      out.deletedPresets = [];
      for (const raw of body.deletedPresets) {
        if (typeof raw !== 'string') { details.push('deletedPresets entries must be strings'); continue; }
        const slug = raw.trim().replace(/^custom-/, '');
        if (!SLUG_RE.test(slug)) details.push('deletedPresets entry is invalid: ' + raw.slice(0, 48));
        else out.deletedPresets.push(slug);
      }
    }
  }

  if (body.deletedTournaments != null) {
    if (!Array.isArray(body.deletedTournaments) || body.deletedTournaments.length > MAX_TOURNAMENTS) {
      details.push('deletedTournaments must be an array (max ' + MAX_TOURNAMENTS + ')');
    } else {
      out.deletedTournaments = [];
      for (const raw of body.deletedTournaments) {
        if (typeof raw !== 'string' || !TOUR_ID_RE.test(raw.trim())) details.push('deletedTournaments entry is invalid');
        else out.deletedTournaments.push(raw.trim());
      }
    }
  }

  if (details.length) return { ok: false, details };
  return { ok: true, value: out };
}

const DAILY_MAX_POINTS = 40;

function normalizeDailyScale(score, maxScore) {
  if (!Number.isInteger(score) || !Number.isInteger(maxScore)) return { score, maxScore };
  if (maxScore === DAILY_MAX_POINTS) return { score, maxScore: DAILY_MAX_POINTS };
  if (maxScore <= 0) return { score: 0, maxScore: DAILY_MAX_POINTS };
  const scaled = Math.max(0, Math.min(DAILY_MAX_POINTS, Math.round((score * DAILY_MAX_POINTS) / maxScore)));
  return { score: scaled, maxScore: DAILY_MAX_POINTS };
}

function serializeDailyRow(row) {
  const norm = normalizeDailyScale(row.score, row.max_score);
  return {
    date: row.date,
    preset: row.preset,
    score: norm.score,
    maxScore: norm.maxScore,
    marks: parseJson(row.marks_json, []),
    items: parseJson(row.items_json, []),
    answers: parseJson(row.answers_json, []),
    fun: row.fun == null ? null : !!row.fun,
    repair: parseJson(row.repair_json, null),
    clientUpdatedAt: row.client_updated_at,
    updatedAt: row.updated_at
  };
}

function serializeRunRow(row) {
  return {
    clientId: row.client_id,
    date: row.date,
    mode: row.mode,
    preset: row.preset,
    score: row.score,
    maxScore: row.max_score,
    fun: row.fun == null ? null : !!row.fun,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at
  };
}

function serializePresetRow(row) {
  const config = parseJson(row.config_json, {});
  const categories = parseJson(row.categories_json, ['*']);
  const pattern = Array.isArray(config.pattern) ? config.pattern : [];
  const counts = isPlainObject(config.counts) ? config.counts : countPattern(pattern);
  const modes = Array.isArray(config.modes) ? config.modes : ['blitz', 'turn', 'golden', 'grid'];
  return {
    id: row.id,
    slug: row.slug,
    name: { en: row.name_en, es: row.name_es },
    label: row.name_en,
    desc: null,
    categories,
    counts,
    pattern,
    daily: false,
    builtin: false,
    custom: true,
    modes,
    updatedAt: row.updated_at
  };
}

function serializeTournamentRow(row) {
  const config = parseJson(row.config_json, {});
  return {
    id: row.id,
    name: { en: row.name_en, es: row.name_es },
    presetId: row.preset_id,
    category: row.category,
    days: row.days,
    startDate: row.start_date || null,
    doneDays: Array.isArray(config.doneDays) ? config.doneDays : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function createSyncService(options) {
  const opts = options || {};
  const db = opts.db;
  if (!db) throw new Error('createSyncService requires a db');
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();

  async function getState(userId) {
    const settingsRow = await db.get(
      'SELECT lang, mix, client_updated_at FROM user_settings WHERE user_id = ?',
      [userId]
    );
    const dailyRows = await db.all(
      'SELECT * FROM daily_results WHERE user_id = ? ORDER BY date DESC LIMIT ?',
      [userId, MAX_DAILY_RESULTS]
    );
    const runRows = await db.all(
      'SELECT * FROM runs WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT ?',
      [userId, MAX_RUNS]
    );
    const presetRows = await db.all(
      'SELECT * FROM user_presets WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?',
      [userId, MAX_PRESETS]
    );
    const tournamentRows = await db.all(
      'SELECT * FROM tournaments WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?',
      [userId, MAX_TOURNAMENTS]
    );
    return {
      settings: settingsRow ? {
        lang: settingsRow.lang,
        mix: settingsRow.mix,
        clientUpdatedAt: settingsRow.client_updated_at
      } : null,
      dailyResults: dailyRows.map(serializeDailyRow),
      runs: runRows.map(serializeRunRow),
      presets: presetRows.map(serializePresetRow),
      tournaments: tournamentRows.map(serializeTournamentRow),
      syncedAt: nowIso(now())
    };
  }

  async function mergeSettings(tx, userId, incoming, stamp) {
    const existing = await tx.get('SELECT * FROM user_settings WHERE user_id = ?', [userId]);
    const incomingMs = timestampMs(incoming.clientUpdatedAt);
    if (!existing) {
      await tx.run(
        'INSERT INTO user_settings (user_id, lang, mix, client_updated_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [userId, incoming.lang != null ? incoming.lang : null, incoming.mix != null ? incoming.mix : null, incoming.clientUpdatedAt, stamp]
      );
      return;
    }
    const existingMs = timestampMs(existing.client_updated_at);
    if (incomingMs < existingMs) return;
    await tx.run(
      'UPDATE user_settings SET lang = ?, mix = ?, client_updated_at = ?, updated_at = ? WHERE user_id = ?',
      [
        incoming.lang !== undefined ? incoming.lang : existing.lang,
        incoming.mix !== undefined ? incoming.mix : existing.mix,
        incoming.clientUpdatedAt,
        stamp,
        userId
      ]
    );
  }

  async function mergeDailyResult(tx, userId, rec, stamp) {
    const existing = await tx.get('SELECT * FROM daily_results WHERE user_id = ? AND date = ?', [userId, rec.date]);
    if (!existing) {
      await tx.run(
        'INSERT INTO daily_results (user_id, date, preset, score, max_score, marks_json, items_json, answers_json, fun, repair_json, client_updated_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          userId, rec.date, rec.preset, rec.score, rec.maxScore,
          JSON.stringify(rec.marks), JSON.stringify(rec.items), JSON.stringify(rec.answers),
          rec.fun == null ? null : (rec.fun ? 1 : 0),
          rec.repair == null ? null : JSON.stringify(rec.repair),
          rec.clientUpdatedAt, stamp
        ]
      );
      return;
    }
    const existingMs = timestampMs(existing.client_updated_at);
    const incomingMs = timestampMs(rec.clientUpdatedAt);
    const incomingWinsScore = rec.score > existing.score || (rec.score === existing.score && incomingMs > existingMs);
    let fun = existing.fun == null ? null : !!existing.fun;
    if (rec.fun != null) {
      if (existing.fun == null || incomingMs >= existingMs) fun = rec.fun;
    }
    const version = nowIso(Math.max(existingMs, incomingMs));
    if (incomingWinsScore) {
      await tx.run(
        'UPDATE daily_results SET preset = ?, score = ?, max_score = ?, marks_json = ?, items_json = ?, answers_json = ?, ' +
        'fun = ?, repair_json = ?, client_updated_at = ?, updated_at = ? WHERE user_id = ? AND date = ?',
        [
          rec.preset, rec.score, rec.maxScore,
          JSON.stringify(rec.marks), JSON.stringify(rec.items), JSON.stringify(rec.answers),
          fun == null ? null : (fun ? 1 : 0),
          rec.repair == null ? null : JSON.stringify(rec.repair),
          version, stamp, userId, rec.date
        ]
      );
    } else if ((fun == null ? null : !!fun) !== (existing.fun == null ? null : !!existing.fun)) {
      await tx.run(
        'UPDATE daily_results SET fun = ?, updated_at = ? WHERE user_id = ? AND date = ?',
        [fun == null ? null : (fun ? 1 : 0), stamp, userId, rec.date]
      );
    }
  }

  async function mergeRun(tx, userId, rec, stamp) {
    const existing = await tx.get('SELECT * FROM runs WHERE user_id = ? AND client_id = ?', [userId, rec.clientId]);
    if (!existing) {
      await tx.run(
        'INSERT INTO runs (user_id, client_id, date, mode, preset, score, max_score, fun, client_updated_at, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          userId, rec.clientId, rec.date, rec.mode, rec.preset, rec.score, rec.maxScore,
          rec.fun == null ? null : (rec.fun ? 1 : 0), rec.clientUpdatedAt, stamp
        ]
      );
      return;
    }
    const existingFun = existing.fun == null ? null : !!existing.fun;
    if (rec.fun == null) return;
    const existingMs = timestampMs(existing.client_updated_at);
    const incomingMs = timestampMs(rec.clientUpdatedAt);
    if (existingFun != null && incomingMs < existingMs) return;
    await tx.run(
      'UPDATE runs SET fun = ?, client_updated_at = ? WHERE user_id = ? AND client_id = ?',
      [rec.fun ? 1 : 0, nowIso(Math.max(existingMs, incomingMs)), userId, rec.clientId]
    );
  }

  async function mergePreset(tx, userId, preset, stamp) {
    const existing = await tx.get('SELECT * FROM user_presets WHERE user_id = ? AND slug = ?', [userId, preset.slug]);
    const categoriesJson = JSON.stringify(preset.categories);
    const configJson = JSON.stringify(preset.config);
    if (!existing) {
      await tx.run(
        'INSERT INTO user_presets (user_id, id, slug, name_en, name_es, categories_json, config_json, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, preset.id, preset.slug, preset.name.en, preset.name.es, categoriesJson, configJson, stamp, stamp]
      );
      return;
    }
    await tx.run(
      'UPDATE user_presets SET name_en = ?, name_es = ?, categories_json = ?, config_json = ?, updated_at = ? ' +
      'WHERE user_id = ? AND slug = ?',
      [preset.name.en, preset.name.es, categoriesJson, configJson, stamp, userId, preset.slug]
    );
  }

  async function mergeTournament(tx, userId, tournament, stamp) {
    const configJson = JSON.stringify({ doneDays: tournament.doneDays });
    const existing = await tx.get('SELECT * FROM tournaments WHERE user_id = ? AND id = ?', [userId, tournament.id]);
    if (!existing) {
      await tx.run(
        'INSERT INTO tournaments (user_id, id, name_en, name_es, preset_id, category, days, start_date, config_json, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          userId, tournament.id, tournament.name.en, tournament.name.es, tournament.presetId,
          tournament.category, tournament.days, tournament.startDate, configJson,
          tournament.createdAt || stamp, stamp
        ]
      );
      return;
    }
    await tx.run(
      'UPDATE tournaments SET name_en = ?, name_es = ?, preset_id = ?, category = ?, days = ?, start_date = ?, config_json = ?, updated_at = ? ' +
      'WHERE user_id = ? AND id = ?',
      [
        tournament.name.en, tournament.name.es, tournament.presetId, tournament.category,
        tournament.days, tournament.startDate, configJson, stamp, userId, tournament.id
      ]
    );
  }

  async function applySync(userId, payload) {
    const stamp = nowIso(now());
    await db.transaction(async (tx) => {
      if (payload.settings) await mergeSettings(tx, userId, payload.settings, stamp);
      for (const rec of payload.dailyResults || []) await mergeDailyResult(tx, userId, rec, stamp);
      for (const rec of payload.runs || []) await mergeRun(tx, userId, rec, stamp);
      for (const preset of payload.presets || []) await mergePreset(tx, userId, preset, stamp);
      for (const tournament of payload.tournaments || []) await mergeTournament(tx, userId, tournament, stamp);
      for (const slug of payload.deletedPresets || []) {
        await tx.run('DELETE FROM user_presets WHERE user_id = ? AND slug = ?', [userId, slug]);
      }
      for (const id of payload.deletedTournaments || []) {
        await tx.run('DELETE FROM tournaments WHERE user_id = ? AND id = ?', [userId, id]);
      }
    });
    return getState(userId);
  }

  return { getState, applySync };
}

module.exports = {
  createSyncService,
  validateSyncPayload,
  countPattern,
  serializeDailyRow,
  serializeRunRow,
  serializePresetRow,
  serializeTournamentRow,
  MAX_SYNC_BODY,
  MAX_DAILY_RESULTS,
  MAX_RUNS,
  MAX_PRESETS,
  MAX_TOURNAMENTS,
  RUN_MODES,
  MIX_KINDS
};
