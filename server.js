#!/usr/bin/env node
/* Saber PoC — zero-dependency static + live-groups server.
   Run: node server.js   (PORT env or 4173, HOST env or 127.0.0.1)
   The Groups API is in-memory: rooms live for 12 h of inactivity and reset on restart.
   Scoring is authoritative on the server (same pure logic as the solo game). */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./logic.js');
const D = require('./questions.js');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 64 * 1024;
const GROUP_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_PLAYERS = 40;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 6;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function makeStore() { return { groups: new Map() }; }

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
function scoreAnswer(kind, item, raw) {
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
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return { pts: 0, guess: null, skipped: true };
    if (!isPlainScalar(raw)) return { error: 'bad_answer' };
    const guess = L.parseNumber(raw);
    if (!isFinite(guess) || guess <= 0) return { error: 'bad_answer' };
    return { pts: L.magPoints(guess, item.answer), guess };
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

/* ---------- public state (never leaks unrevealed answers or bearer tokens) ----------
   Players authenticate with secret `id` (playerId); all public payloads only
   expose a separate per-player `pubId`, so guests can never impersonate the host. */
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
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (c) => {
      if (tooLarge) return; // keep draining instead of destroying the socket before the 413 response
      size += c.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('too large'), { status: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return;
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (e) {
        reject(Object.assign(new Error('bad json'), { status: 400 }));
      }
    });
    req.on('error', (err) => { if (!tooLarge) reject(err); });
  });
}

function touch(group) { group.updatedAt = Date.now(); }
function markSeen(group) { group.seenAt = Date.now(); }

/* ---------- API ---------- */
async function handleApi(req, res, store, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api','groups',CODE,...]
  const method = req.method || 'GET';

  if (parts.length === 2 && parts[1] === 'health') {
    if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' });
    return sendJson(res, 200, { ok: true, app: 'saber', groups: store.groups.size, now: Date.now() });
  }
  if (parts[1] !== 'groups') return sendJson(res, 404, { error: 'not_found' });

  // POST /api/groups — create
  if (parts.length === 2 && method === 'POST') {
    let body;
    try { body = await readJson(req); } catch (e) { return sendJson(res, e.status || 400, { error: e.status === 413 ? 'too_large' : 'bad_request' }); }
    const name = cleanName(body.name, 48);
    const hostName = cleanName(body.hostName, 24);
    if (!name) return sendJson(res, 400, { error: 'group_name_required' });
    if (!hostName) return sendJson(res, 400, { error: 'name_required' });
    const code = newCode(store);
    const hostId = newId();
    const now = Date.now();
    const group = {
      code, name, hostId, preset: L.presetOf(body.preset || 'classic'),
      players: [{ id: hostId, pubId: newId(), name: hostName, joinedAt: now }],
      session: null, createdAt: now, updatedAt: now, seenAt: now
    };
    store.groups.set(code, group);
    return sendJson(res, 201, { code, playerId: hostId, group: publicGroup(group, hostId) });
  }

  const code = normalizeCode(parts[2]);
  const group = code && store.groups.get(code);
  if (parts.length === 2) return sendJson(res, 405, { error: 'method_not_allowed' });
  if (!group) return sendJson(res, 404, { error: 'not_found' });

  // GET /api/groups/:code?pid=...
  if (parts.length === 3 && method === 'GET') {
    const pid = url.searchParams.get('pid') || '';
    markSeen(group); // polling counts as activity for the 12 h TTL without changing updatedAt
    return sendJson(res, 200, { group: publicGroup(group, pid) });
  }

  const action = parts[3];
  if (parts.length !== 4) return sendJson(res, 404, { error: 'not_found' });
  if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' });

  let body;
  try { body = await readJson(req); } catch (e) { return sendJson(res, e.status || 400, { error: e.status === 413 ? 'too_large' : 'bad_request' }); }
  const pid = String(body.playerId || '');
  const player = group.players.find((p) => p.id === pid);

  if (action === 'join') {
    // Reconnect with an existing playerId, or add a new player.
    if (pid) {
      const existing = group.players.find((p) => p.id === pid);
      if (existing) {
        const nm = cleanName(body.name, 24);
        if (nm) existing.name = nm;
        touch(group);
        return sendJson(res, 200, { code: group.code, playerId: existing.id, group: publicGroup(group, existing.id) });
      }
    }
    const name = cleanName(body.name, 24);
    if (!name) return sendJson(res, 400, { error: 'name_required' });
    if (group.players.length >= MAX_PLAYERS) return sendJson(res, 409, { error: 'group_full' });
    const np = { id: newId(), pubId: newId(), name, joinedAt: Date.now() };
    group.players.push(np);
    touch(group);
    return sendJson(res, 201, { code: group.code, playerId: np.id, group: publicGroup(group, np.id) });
  }

  if (!player) return sendJson(res, 403, { error: 'not_in_group' });

  if (action === 'start') {
    if (player.id !== group.hostId) return sendJson(res, 403, { error: 'not_host' });
    const prev = group.session;
    if (prev && prev.phase !== 'done') return sendJson(res, 409, { error: 'session_active' });
    const rematch = !!body.rematch && !!(prev && Array.isArray(prev.mix));
    const preset = L.presetOf(rematch ? prev.preset : (body.preset || group.preset || 'classic'));
    const seed = L.hashString(group.code + ':' + Date.now() + ':' + crypto.randomBytes(6).toString('hex'));
    const mix = rematch ? prev.mix : L.practiceMix(D, L.mulberry32(seed), preset).map((x) => ({ kind: x.kind, id: x.item.id }));
    group.preset = preset;
    group.session = {
      id: newId(), preset, mix, qIndex: 0, phase: 'answer',
      startedAt: Date.now(), doneAt: null, answers: {}
    };
    touch(group);
    return sendJson(res, 200, { group: publicGroup(group, player.id) });
  }

  if (action === 'answer') {
    const s = group.session;
    if (!s) return sendJson(res, 409, { error: 'no_session' });
    if (body.sessionId && body.sessionId !== s.id) return sendJson(res, 409, { error: 'stale_session' });
    if (s.phase !== 'answer') return sendJson(res, 409, { error: 'not_answering' });
    const qi = Number(body.qIndex);
    if (!Number.isInteger(qi) || qi !== s.qIndex) return sendJson(res, 409, { error: 'stale_question' });
    s.answers[qi] = s.answers[qi] || {};
    if (s.answers[qi][player.id]) return sendJson(res, 409, { error: 'already_answered' });
    const ref = s.mix[qi];
    const item = findItem(ref.kind, ref.id);
    if (!item) return sendJson(res, 500, { error: 'bad_content' });
    const scored = scoreAnswer(ref.kind, item, body.raw);
    if (scored.error) return sendJson(res, 400, { error: scored.error });
    scored.at = Date.now();
    s.answers[qi][player.id] = scored;
    touch(group);
    return sendJson(res, 200, { ok: true });
  }

  if (action === 'reveal') {
    if (player.id !== group.hostId) return sendJson(res, 403, { error: 'not_host' });
    const s = group.session;
    if (!s) return sendJson(res, 409, { error: 'no_session' });
    if (s.phase === 'reveal') return sendJson(res, 200, { group: publicGroup(group, player.id) });
    if (s.phase !== 'answer') return sendJson(res, 409, { error: 'wrong_phase' });
    s.phase = 'reveal';
    s.revealedAt = Date.now();
    touch(group);
    return sendJson(res, 200, { group: publicGroup(group, player.id) });
  }

  if (action === 'next') {
    if (player.id !== group.hostId) return sendJson(res, 403, { error: 'not_host' });
    const s = group.session;
    if (!s) return sendJson(res, 409, { error: 'no_session' });
    if (s.phase === 'done') return sendJson(res, 200, { group: publicGroup(group, player.id) });
    if (s.phase !== 'reveal') return sendJson(res, 409, { error: 'wrong_phase' });
    if (s.qIndex + 1 >= s.mix.length) {
      s.phase = 'done';
      s.doneAt = Date.now();
    } else {
      s.qIndex += 1;
      s.phase = 'answer';
    }
    touch(group);
    return sendJson(res, 200, { group: publicGroup(group, player.id) });
  }

  return sendJson(res, 404, { error: 'not_found' });
}

/* ---------- static files ---------- */
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.indexOf('\0') !== -1) { res.writeHead(400); return res.end('Bad request'); }

  const target = path.normalize(path.join(ROOT, pathname));
  const within = target === ROOT || target.startsWith(ROOT + path.sep);
  const hidden = pathname.split('/').some((seg) => seg.startsWith('.'));
  if (!within || hidden) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = /\.(html|js|css)$/.test(ext) ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
  });
}

function createSaberServer() {
  const store = makeStore();
  const janitor = setInterval(() => {
    const cutoff = Date.now() - GROUP_TTL_MS;
    for (const [code, g] of store.groups) if (Math.max(g.updatedAt || 0, g.seenAt || 0) < cutoff) store.groups.delete(code);
  }, 30 * 60 * 1000);
  if (janitor.unref) janitor.unref();

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) {
      res.writeHead(400); return res.end('Bad request');
    }
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, store, url).catch((err) => {
        const status = err && err.status ? err.status : 500;
        if (!res.headersSent) sendJson(res, status, { error: status === 413 ? 'too_large' : (status === 500 ? 'server_error' : 'bad_request') });
        else try { res.end(); } catch (e) {}
      });
      return;
    }
    serveStatic(req, res, url);
  });

  return { server, store, storeGroups: store.groups };
}

if (require.main === module) {
  const { server } = createSaberServer();
  server.listen(PORT, HOST, () => {
    console.log('Saber server listening on http://' + HOST + ':' + PORT + ' (static + /api groups)');
  });
}

module.exports = { createSaberServer };
