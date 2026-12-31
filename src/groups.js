/* Saber — live groups API (PostgreSQL persistence via the shared db wrapper).
   Mounted from src/server.js at /api/groups...; scoring is authoritative on the
   server using public/logic.js + public/questions.js. Rooms live for 12 h of
   inactivity (polling refreshes the TTL). When a backend db is supplied the
   room state is persisted to the `groups` table and finished matches/scores to
   `group_matches`, so groups and scores survive server restarts.

   Privacy/security model:
   - each player gets a secret bearer `playerId` (96-bit random, returned only
     to that player on create/join/reconnect);
   - every public room payload exposes a separate random `pubId` instead, so
     reading the room state can never impersonate the host or another player;
   - unrevealed answers/points are stripped from public state until reveal. */
'use strict';

const crypto = require('crypto');
const L = require('../public/logic.js');
const D = require('../public/questions.js');
const { nowIso } = require('./db');

const MAX_BODY = 64 * 1024;
const GROUP_TTL_MS = 12 * 60 * 60 * 1000;
const GROUP_MATCH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30 * 60 * 1000;
const MAX_PLAYERS = 40;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 6;

function makeStore(options) {
  const opts = options || {};
  const ttlMs = Number(opts.ttlMs) > 0 ? Number(opts.ttlMs) : GROUP_TTL_MS;
  const matchTtlMs = Number(opts.matchTtlMs) > 0 ? Number(opts.matchTtlMs) : GROUP_MATCH_TTL_MS;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const autoSweep = opts.autoSweep !== false;
  const sweepIntervalMs = opts.sweepIntervalMs === 0
    ? 0
    : (Number(opts.sweepIntervalMs) > 0 ? Number(opts.sweepIntervalMs) : SWEEP_INTERVAL_MS);
  const db = opts.db || null;
  const groups = new Map();
  let initError = null;

  function lastActivity(group) {
    return Math.max(group.updatedAt || 0, group.seenAt || 0);
  }
  async function removeRow(code) {
    if (!db) return;
    try { await db.run('DELETE FROM groups WHERE code = ?', [code]); } catch (err) { /* ignore */ }
  }
  async function persist(group) {
    if (!db || !group || !group.code) return;
    const nowMs = now();
    const expires = nowIso(lastActivity(group) + ttlMs);
    try {
      await db.run(
        'INSERT INTO groups (code, state_json, created_at, updated_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT (code) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at, ' +
        'seen_at = excluded.seen_at, expires_at = excluded.expires_at',
        [
          group.code,
          JSON.stringify(group),
          nowIso(group.createdAt || nowMs),
          nowIso(group.updatedAt || nowMs),
          nowIso(group.seenAt || group.updatedAt || nowMs),
          expires
        ]
      );
    } catch (err) { /* persistence must never break live gameplay */ }
  }
  async function loadRow(code) {
    if (!db) return null;
    let row = null;
    try { row = await db.get('SELECT state_json FROM groups WHERE code = ?', [code]); } catch (err) { row = null; }
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.state_json);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.players)) {
        await removeRow(code);
        return null;
      }
      return parsed;
    } catch (err) {
      await removeRow(code);
      return null;
    }
  }
  async function cleanup(at) {
    const t = at == null ? now() : at;
    const cutoff = t - ttlMs;
    let removed = 0;
    for (const [code, group] of groups) {
      if (lastActivity(group) < cutoff) {
        groups.delete(code);
        await removeRow(code);
        removed++;
      }
    }
    if (db) {
      try { await db.run('DELETE FROM groups WHERE expires_at <= ?', [nowIso(t)]); } catch (err) { /* ignore */ }
      // Finished match snapshots contain display names and answers: keep them
      // only for the retention window (30 days by default).
      try { await db.run('DELETE FROM group_matches WHERE created_at <= ?', [nowIso(t - matchTtlMs)]); } catch (err) { /* ignore */ }
    }
    return removed;
  }
  async function get(code) {
    let group = groups.get(code);
    if (!group && db) {
      const loaded = await loadRow(code);
      if (!loaded) return null;
      group = loaded;
      if (lastActivity(group) < now() - ttlMs) {
        await removeRow(code);
        return null;
      }
      groups.set(code, group);
    }
    if (!group) return null;
    if (lastActivity(group) < now() - ttlMs) {
      groups.delete(code);
      await removeRow(code);
      return null;
    }
    return group;
  }

  let ready = Promise.resolve();
  if (db) {
    ready = (async () => {
      try {
        await db.ready;
        const rows = await db.all('SELECT code, state_json FROM groups');
        for (const row of rows) {
          try {
            const parsed = JSON.parse(row.state_json);
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.players) && parsed.code) {
              groups.set(parsed.code, parsed);
            }
          } catch (err) { /* skip corrupt row */ }
        }
        await cleanup();
      } catch (err) {
        initError = err;
      }
    })();
  }

  let timer = null;
  if (autoSweep && sweepIntervalMs > 0) {
    timer = setInterval(() => { cleanup().catch(() => {}); }, sweepIntervalMs);
    if (timer.unref) timer.unref();
  }

  async function save(group) {
    await persist(group);
    return group;
  }

  async function saveMatch(group) {
    if (!db || !group || !group.session) return;
    const s = group.session;
    if (s.phase !== 'done') return;
    const pub = publicSession(group);
    const players = group.players.map((p) => ({ id: p.pubId, name: p.name }));
    const doneAt = s.doneAt || now();
    const startedAt = s.startedAt || null;
    try {
      await db.run(
        'INSERT INTO group_matches (code, session_id, preset, started_at, done_at, player_count, players_json, results_json, totals_json, winner_ids_json, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session_id) DO NOTHING',
        [
          group.code,
          s.id,
          s.preset,
          startedAt == null ? null : nowIso(startedAt),
          nowIso(doneAt),
          players.length,
          JSON.stringify(players),
          JSON.stringify(pub.results || {}),
          JSON.stringify(pub.totals || {}),
          JSON.stringify(pub.winnerIds || []),
          nowIso(now())
        ]
      );
    } catch (err) { /* match history must never break gameplay */ }
  }

  return {
    groups,
    ttlMs,
    now,
    ready,
    get initError() { return initError; },
    cleanup,
    get,
    save,
    saveMatch,
    size() { return groups.size; },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }
  };
}

/* Live rooms currently render only the two legacy 90-prompt presets
   (classic 4·2·2 / naming 2·2·4). New kinds are solo/game-mode only until the
   room UI learns to render them, so unknown presets safely fall back to classic. */
function groupPreset(value) {
  return value === 'naming' ? 'naming' : 'classic';
}

function findItem(kind, id) {
  const bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
  for (let i = 0; i < bank.length; i++) if (bank[i].id === id) return bank[i];
  return null;
}

function cleanName(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function newCode(store) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const bytes = crypto.randomBytes(CODE_LEN);
    let code = '';
    for (let i = 0; i < CODE_LEN; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    if (!store.groups.has(code)) return code;
  }
  throw new Error('could not allocate a group code');
}

function newId() { return crypto.randomBytes(12).toString('hex'); }

function normalizeCode(raw) {
  return String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
}

/* ---------- scoring (authoritative, reuses pure logic) ---------- */
function isPlainScalar(raw) { return typeof raw === 'number' || typeof raw === 'string'; }

/* `unitId` is optional: legacy payloads omit it and are scored in the item's
   canonical unit; convertible estimate items can send any unit offered by
   L.unitsForItem(item) and are converted to the canonical unit before scoring.
   The stored result keeps both the raw/entered value + unit and the canonical
   guess so reveal can display what the player actually typed. */
function scoreAnswer(kind, item, raw, unitId, lang) {
  if (kind === 'mc') {
    // Reject null / '' / booleans / objects: Number(null) and Number('') are 0 (option A).
    if (!isPlainScalar(raw) || (typeof raw === 'string' && raw.trim() === '')) return { error: 'bad_answer' };
    const chosen = Number(raw);
    if (!Number.isInteger(chosen) || chosen < 0 || chosen >= item.options.length) {
      return { error: 'bad_answer' };
    }
    return { pts: chosen === item.correct ? 5 : 0, chosen };
  }
  if (kind === 'mag') {
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) {
      return { pts: 0, guess: null, entered: null, unitId: null, skipped: true };
    }
    if (!isPlainScalar(raw)) return { error: 'bad_answer' };
    let selectedUnit = null;
    if (unitId != null && unitId !== '') {
      if (typeof unitId !== 'string') return { error: 'bad_answer' };
      selectedUnit = unitId;
    }
    const resolved = L.resolveMagnitudeGuess(raw, selectedUnit, item, lang === 'es' ? 'es' : 'en');
    if (!resolved.ok) return { error: 'bad_answer' };
    return {
      pts: L.magPoints(resolved.value, item.answer),
      guess: resolved.value,
      entered: resolved.entered,
      unitId: resolved.unitId,
      raw: resolved.raw
    };
  }
  if (raw != null && !isPlainScalar(raw)) return { error: 'bad_answer' };
  const txt = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!txt) return { pts: 0, text: '', matched: null, skipped: true };
  const m = L.matchRarity(item, txt);
  return {
    pts: m ? L.rarityPoints(m.answer.tier) : 0,
    text: txt,
    matched: m ? m.answer.en : null,
    matchKind: m ? m.kind : null,
    skipped: false
  };
}

/* ---------- public state (never leaks unrevealed answers or bearer tokens) ---------- */
function pubMap(group) {
  const map = {};
  group.players.forEach((p) => { map[p.id] = p.pubId; });
  return map;
}

function currentAnsweredIds(group) {
  const s = group.session;
  if (!s || s.phase !== 'answer') return [];
  const by = s.answers[s.qIndex] || {};
  const map = pubMap(group);
  return Object.keys(by).map((pid) => map[pid]).filter(Boolean);
}

function computeTotals(group) {
  const s = group.session;
  const out = {};
  const map = pubMap(group);
  group.players.forEach((p) => { out[p.pubId] = 0; });
  if (!s) return out;
  Object.keys(s.answers).forEach((key) => {
    const qi = Number(key);
    const visible = qi < s.qIndex || s.phase !== 'answer';
    if (!visible) return;
    const byPlayer = s.answers[key];
    Object.keys(byPlayer).forEach((pid) => {
      const pub = map[pid];
      if (pub && out[pub] != null) out[pub] += byPlayer[pid].pts || 0;
    });
  });
  return out;
}

function publicSession(group) {
  const s = group.session;
  if (!s) return null;
  const done = s.phase === 'done';
  const items = done ? s.mix : s.mix.slice(0, s.qIndex + 1);
  const map = pubMap(group);
  const results = {};
  Object.keys(s.answers).forEach((key) => {
    const qi = Number(key);
    const visible = qi < s.qIndex || s.phase !== 'answer';
    if (!visible) return;
    const byPub = {};
    const bySecret = s.answers[key];
    Object.keys(bySecret).forEach((pid) => {
      const pub = map[pid];
      if (pub) byPub[pub] = bySecret[pid];
    });
    results[key] = byPub;
  });
  const totals = computeTotals(group);
  let winnerIds = null;
  if (done) {
    let max = -1;
    group.players.forEach((p) => { if ((totals[p.pubId] || 0) > max) max = totals[p.pubId] || 0; });
    winnerIds = group.players.filter((p) => (totals[p.pubId] || 0) === max).map((p) => p.pubId);
  }
  return {
    id: s.id,
    preset: s.preset,
    qIndex: s.qIndex,
    phase: s.phase,
    total: s.mix.length,
    items: items,
    answeredIds: currentAnsweredIds(group),
    results: results,
    totals: totals,
    winnerIds: winnerIds,
    startedAt: s.startedAt,
    doneAt: s.doneAt || null
  };
}

function publicGroup(group, viewerId) {
  const host = group.players.find((p) => p.id === group.hostId);
  const viewer = viewerId ? group.players.find((p) => p.id === viewerId) : null;
  return {
    code: group.code,
    name: group.name,
    hostId: host ? host.pubId : null,
    preset: group.preset,
    isHost: !!viewer && viewer.id === group.hostId,
    selfId: viewer ? viewer.pubId : null,
    players: group.players.map((p) => ({ id: p.pubId, name: p.name, isHost: p.id === group.hostId })),
    session: publicSession(group),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt
  };
}

/* ---------- HTTP helpers ---------- */
function fallbackSendJson(req, res, status, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {}));
  if (req.method === 'HEAD') return res.end();
  return res.end(body);
}

/* Reads a JSON body with a hard 64 KB cap. Empty bodies resolve to {} (so
   missing fields produce normal validation errors); malformed JSON rejects
   with 400 and oversized bodies with 413, both as JSON responses. */
function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let tooLarge = false;
    let size = 0;
    const chunks = [];
    function fail(status, message) {
      if (settled) return;
      settled = true;
      reject(Object.assign(new Error(message), { status }));
    }
    const declared = Number(req.headers && req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      tooLarge = true;
      req.resume();
      fail(413, 'too large');
      return;
    }
    req.on('data', (c) => {
      if (tooLarge || settled) return; // keep draining instead of destroying the socket
      size += c.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        fail(413, 'too large');
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge || settled) return;
      if (!chunks.length) {
        settled = true;
        return resolve({});
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        settled = true;
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (e) {
        fail(400, 'bad json');
      }
    });
    req.on('error', (err) => {
      if (tooLarge || settled) return;
      settled = true;
      reject(err);
    });
  });
}

function createGroupsApi(options) {
  const opts = options || {};
  const store = opts.store || makeStore();
  const sendJson = typeof opts.sendJson === 'function' ? opts.sendJson : fallbackSendJson;

  async function touch(group) {
    group.updatedAt = store.now();
    if (typeof store.save === 'function') await store.save(group);
  }
  async function markSeen(group) {
    group.seenAt = store.now();
    if (typeof store.save === 'function') await store.save(group);
  }

  async function handle(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api','groups',CODE,...]
    const method = req.method || 'GET';

    if (parts[1] !== 'groups') return sendJson(req, res, 404, { error: 'not_found' });
    if (store.ready) await store.ready;
    if (store.initError) throw store.initError;

    // POST /api/groups — create
    if (parts.length === 2) {
      if (method !== 'POST') return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
      let body;
      try { body = await readJson(req, MAX_BODY); } catch (e) {
        return sendJson(req, res, e.status || 400, { error: e.status === 413 ? 'too_large' : 'bad_request' });
      }
      const name = cleanName(body.name, 48);
      const hostName = cleanName(body.hostName, 24);
      if (!name) return sendJson(req, res, 400, { error: 'group_name_required' });
      if (!hostName) return sendJson(req, res, 400, { error: 'name_required' });
      const code = newCode(store);
      const hostId = newId();
      const now = store.now();
      const group = {
        code, name, hostId, preset: groupPreset(body.preset),
        players: [{ id: hostId, pubId: newId(), name: hostName, joinedAt: now }],
        session: null, createdAt: now, updatedAt: now, seenAt: now
      };
      store.groups.set(code, group);
      if (typeof store.save === 'function') await store.save(group);
      return sendJson(req, res, 201, { code, playerId: hostId, group: publicGroup(group, hostId) });
    }

    const code = normalizeCode(parts[2]);
    const group = code && await store.get(code);
    if (!group) return sendJson(req, res, 404, { error: 'not_found' });

    // GET /api/groups/:code?pid=...
    if (parts.length === 3 && method === 'GET') {
      const pid = url.searchParams.get('pid') || '';
      await markSeen(group); // polling counts as activity for the 12 h TTL without changing updatedAt
      return sendJson(req, res, 200, { group: publicGroup(group, pid) });
    }

    const action = parts[3];
    if (parts.length !== 4) return sendJson(req, res, 404, { error: 'not_found' });
    if (method !== 'POST') return sendJson(req, res, 405, { error: 'method_not_allowed' });

    let body;
    try { body = await readJson(req, MAX_BODY); } catch (e) {
      return sendJson(req, res, e.status || 400, { error: e.status === 413 ? 'too_large' : 'bad_request' });
    }
    const pid = String(body.playerId || '');
    const player = group.players.find((p) => p.id === pid);

    if (action === 'join') {
      // Reconnect with an existing playerId, or add a new player.
      if (pid) {
        const existing = group.players.find((p) => p.id === pid);
        if (existing) {
          const nm = cleanName(body.name, 24);
          if (nm) existing.name = nm;
          await touch(group);
          return sendJson(req, res, 200, { code: group.code, playerId: existing.id, group: publicGroup(group, existing.id) });
        }
      }
      const name = cleanName(body.name, 24);
      if (!name) return sendJson(req, res, 400, { error: 'name_required' });
      if (group.players.length >= MAX_PLAYERS) return sendJson(req, res, 409, { error: 'group_full' });
      const np = { id: newId(), pubId: newId(), name, joinedAt: store.now() };
      group.players.push(np);
      await touch(group);
      return sendJson(req, res, 201, { code: group.code, playerId: np.id, group: publicGroup(group, np.id) });
    }

    if (!player) return sendJson(req, res, 403, { error: 'not_in_group' });

    if (action === 'start') {
      if (player.id !== group.hostId) return sendJson(req, res, 403, { error: 'not_host' });
      const prev = group.session;
      if (prev && prev.phase !== 'done') return sendJson(req, res, 409, { error: 'session_active' });
      const rematch = !!body.rematch && !!(prev && Array.isArray(prev.mix));
      const preset = groupPreset(rematch ? prev.preset : (body.preset || group.preset || 'classic'));
      const seed = L.hashString(group.code + ':' + store.now() + ':' + crypto.randomBytes(6).toString('hex'));
      const mix = rematch ? prev.mix : L.practiceMix(D, L.mulberry32(seed), preset).map((x) => ({ kind: x.kind, id: x.item.id }));
      group.preset = preset;
      group.session = {
        id: newId(), preset, mix, qIndex: 0, phase: 'answer',
        startedAt: store.now(), doneAt: null, answers: {}
      };
      await touch(group);
      return sendJson(req, res, 200, { group: publicGroup(group, player.id) });
    }

    if (action === 'answer') {
      const s = group.session;
      if (!s) return sendJson(req, res, 409, { error: 'no_session' });
      if (body.sessionId && body.sessionId !== s.id) return sendJson(req, res, 409, { error: 'stale_session' });
      if (s.phase !== 'answer') return sendJson(req, res, 409, { error: 'not_answering' });
      const qi = Number(body.qIndex);
      if (!Number.isInteger(qi) || qi !== s.qIndex) return sendJson(req, res, 409, { error: 'stale_question' });
      s.answers[qi] = s.answers[qi] || {};
      if (s.answers[qi][player.id]) return sendJson(req, res, 409, { error: 'already_answered' });
      const ref = s.mix[qi];
      const item = findItem(ref.kind, ref.id);
      if (!item) return sendJson(req, res, 500, { error: 'bad_content' });
      const scored = scoreAnswer(ref.kind, item, body.raw, body.unitId, body.lang);
      if (scored.error) return sendJson(req, res, 400, { error: scored.error });
      scored.at = store.now();
      s.answers[qi][player.id] = scored;
      await touch(group);
      return sendJson(req, res, 200, { ok: true });
    }

    if (action === 'reveal') {
      if (player.id !== group.hostId) return sendJson(req, res, 403, { error: 'not_host' });
      const s = group.session;
      if (!s) return sendJson(req, res, 409, { error: 'no_session' });
      if (s.phase === 'reveal') return sendJson(req, res, 200, { group: publicGroup(group, player.id) });
      if (s.phase !== 'answer') return sendJson(req, res, 409, { error: 'wrong_phase' });
      s.phase = 'reveal';
      s.revealedAt = store.now();
      await touch(group);
      return sendJson(req, res, 200, { group: publicGroup(group, player.id) });
    }

    if (action === 'next') {
      if (player.id !== group.hostId) return sendJson(req, res, 403, { error: 'not_host' });
      const s = group.session;
      if (!s) return sendJson(req, res, 409, { error: 'no_session' });
      if (s.phase === 'done') return sendJson(req, res, 200, { group: publicGroup(group, player.id) });
      if (s.phase !== 'reveal') return sendJson(req, res, 409, { error: 'wrong_phase' });
      if (s.qIndex + 1 >= s.mix.length) {
        s.phase = 'done';
        s.doneAt = store.now();
        if (typeof store.saveMatch === 'function') await store.saveMatch(group);
      } else {
        s.qIndex += 1;
        s.phase = 'answer';
      }
      await touch(group);
      return sendJson(req, res, 200, { group: publicGroup(group, player.id) });
    }

    return sendJson(req, res, 404, { error: 'not_found' });
  }

  return { handle, store, groups: store.groups };
}

module.exports = {
  createGroupsStore: makeStore,
  createGroupsApi,
  scoreAnswer,
  cleanName,
  normalizeCode,
  GROUP_TTL_MS,
  GROUP_MATCH_TTL_MS,
  MAX_PLAYERS,
  MAX_BODY
};
