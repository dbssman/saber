#!/usr/bin/env node
/* Saber — static server + custom backend (PostgreSQL persistence).
   Run: node src/server.js   (PORT env or 4173, HOST env or 127.0.0.1 in dev,
   0.0.0.0 when NODE_ENV=production)
   Static assets are served from public/ only. The custom backend stores all
   persistent data in PostgreSQL (src/db.js + src/migrations/): Google OAuth and
   HttpOnly cookie sessions (src/auth.js), score/progress sync + custom presets
   and tournaments (src/sync.js), suggestions, and live groups with match-score
   persistence (src/groups.js).

   SEO: GET / and /index.html render public/index.html with SITE_URL injected into
   canonical/hreflang/Open Graph/Twitter/JSON-LD (and a Spanish head for ?lang=es),
   caching the template and rendered pages in memory. GET /robots.txt and
   GET /sitemap.xml are generated from the same SITE_URL. See docs/SEO.md.

   Production hardening: strict self-only CSP, security headers, gzip for
   compressible responses, cache policy, structured request logs, request
   timeouts and graceful shutdown. See docs/DEPLOYMENT.md and docs/BACKEND.md.

   APIs (zero dependencies):
     GET  /api/health              liveness/readiness probe (features, groups count)
     GET  /api/config              public auth config (Google enabled boolean only)
     GET  /api/auth/google/start   begin Google OAuth (PKCE + state + nonce)
     GET  /api/auth/google/callback finish Google OAuth, set HttpOnly session cookie
     GET  /api/auth/me             current session user
     POST /api/auth/logout         revoke session + clear cookie
     DELETE /api/auth/account      delete account (cascades synced data)
     GET  /api/auth/export         export profile/progress/suggestions
     GET  /api/sync                merged progress/scores/settings/presets/tournaments
     POST /api/sync                merge local progress/scores (<= 64 KB)
     POST /api/suggestions         validate + store name-one suggestions
     POST /api/groups ...          live groups & sessions API (persistent rooms) */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { loadConfig, getAuthConfig, getConsentConfig } = require('./config');
const { openDatabase, nowIso } = require('./db');
const { createAuthService, parseCookies, SESSION_COOKIE } = require('./auth');
const { createSyncService, validateSyncPayload, MAX_SYNC_BODY } = require('./sync');
const { createGroupsApi, createGroupsStore } = require('./groups');
const { createMaintenanceScheduler } = require('./retention');
const legal = require('./legal');
const seo = require('./seo');
const APP_VERSION = require('../package.json').version;

const PUBLIC_ROOT = path.join(__dirname, '..', 'public');
const INDEX_FILE = path.join(PUBLIC_ROOT, 'index.html');

const SUGGESTIONS_BODY_LIMIT = 8 * 1024; // 8 KB max JSON body
const DEFAULT_RATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 30 };
const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;
const PROMPT_ID_RE = /^[a-z0-9-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const DEFAULT_HEADERS_TIMEOUT_MS = 15000;
const SHUTDOWN_TIMEOUT_MS = 10000;
const GZIP_MIN_BYTES = 1024;
const LONG_CACHE_SECONDS = 30 * 24 * 60 * 60; // 30 days for fonts/icons/og-image

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

const COMPRESSIBLE_TYPES = new Set([
  'text/html',
  'text/javascript',
  'application/javascript',
  'text/css',
  'application/json',
  'image/svg+xml',
  'application/xml',
  'text/xml',
  'text/plain',
  'application/manifest+json'
]);

/* ---------------- logging ---------------- */

const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/* Structured single-line JSON logger. Silent when NODE_ENV=test or
   LOG_LEVEL=silent. Request logs only ever carry method, pathname (no query),
   status, durationMs and requestId — never headers, bodies or tokens. */
function createLogger(options) {
  const opts = options || {};
  const env = opts.env || process.env;
  const requested = opts.level !== undefined
    ? opts.level
    : (env && env.LOG_LEVEL ? env.LOG_LEVEL : ((env && env.NODE_ENV === 'test') ? 'silent' : 'info'));
  const rawLevel = String(requested || 'info').trim().toLowerCase();
  const level = Object.prototype.hasOwnProperty.call(LOG_LEVELS, rawLevel) ? rawLevel : 'info';
  const threshold = LOG_LEVELS[level];
  const stream = opts.stream || process.stdout;
  const now = typeof opts.now === 'function' ? opts.now : () => new Date();

  function timestamp() {
    try {
      const value = now();
      const date = value instanceof Date ? value : new Date(value);
      if (!Number.isNaN(date.getTime())) return date.toISOString();
    } catch (err) { /* fall through */ }
    return new Date().toISOString();
  }

  function write(lvl, message, fields) {
    if (LOG_LEVELS[lvl] < threshold) return;
    if (!stream || typeof stream.write !== 'function') return;
    let line;
    try {
      const record = { ts: timestamp(), level: lvl };
      if (message && typeof message === 'object') Object.assign(record, message);
      else record.msg = message == null ? '' : String(message);
      if (fields && typeof fields === 'object') Object.assign(record, fields);
      else if (fields !== undefined) record.detail = fields;
      line = JSON.stringify(record);
    } catch (err) {
      line = JSON.stringify({ ts: new Date().toISOString(), level: lvl, msg: String(message) });
    }
    try { stream.write(line + '\n'); } catch (err) { /* logging must never break requests */ }
  }

  return {
    level,
    enabled: threshold < LOG_LEVELS.silent,
    debug(message, fields) { write('debug', message, fields); },
    info(message, fields) { write('info', message, fields); },
    warn(message, fields) { write('warn', message, fields); },
    error(message, fields) { write('error', message, fields); }
  };
}

/* ---------------- security headers / CSP ---------------- */

/* Strict self-only CSP compatible with the PWA, service worker, self-hosted
   fonts and Google avatar images. All auth/API requests are same-origin. */
function buildCsp() {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://lh3.googleusercontent.com https://*.googleusercontent.com",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "manifest-src 'self'",
    "worker-src 'self'"
  ].join('; ');
}

function isHttpsRequest(req) {
  if (req && req.socket && req.socket.encrypted) return true;
  const proto = req && req.headers ? req.headers['x-forwarded-proto'] : '';
  if (typeof proto === 'string') {
    const first = proto.split(',')[0].trim().toLowerCase();
    if (first === 'https') return true;
  }
  return false;
}

function buildSecurityHeaders(req) {
  const headers = {
    'Content-Security-Policy': buildCsp(),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups'
  };
  if (isHttpsRequest(req)) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function applySecurityHeaders(req, res) {
  const headers = buildSecurityHeaders(req);
  for (const name of Object.keys(headers)) res.setHeader(name, headers[name]);
  // Never advertise the framework/server. Node does not add this by default,
  // but keep the guarantee explicit if a proxy or future code sets it.
  res.removeHeader('X-Powered-By');
  return headers;
}

/* ---------------- compression helpers ---------------- */

function isCompressibleType(contentType) {
  const base = String(contentType || '').split(';')[0].trim().toLowerCase();
  return COMPRESSIBLE_TYPES.has(base);
}

/* Returns true when Accept-Encoding explicitly accepts gzip (q > 0). */
function acceptsGzip(header) {
  if (!header) return false;
  const raw = Array.isArray(header) ? header.join(',') : String(header);
  let explicitGzip = null;
  let wildcard = null;
  for (const part of raw.split(',')) {
    const pieces = part.trim().toLowerCase().split(';').map((p) => p.trim());
    const name = pieces.shift();
    if (!name) continue;
    let q = 1;
    for (const piece of pieces) {
      const match = /^q=([0-9.]+)$/.exec(piece);
      if (match) q = Number(match[1]);
    }
    if (!Number.isFinite(q)) q = 0;
    if (name === 'gzip') explicitGzip = q > 0;
    else if (name === '*') wildcard = q > 0;
  }
  if (explicitGzip !== null) return explicitGzip;
  return wildcard === true;
}

function appendVary(existing, value) {
  if (!existing) return value;
  const parts = String(existing).split(',').map((p) => p.trim().toLowerCase());
  if (parts.indexOf(value.toLowerCase()) !== -1) return existing;
  return existing + ', ' + value;
}

/* Applies gzip (for compressible bodies > 1 KB when accepted) and always adds
   Vary: Accept-Encoding for compressible content types. Returns the final
   headers + payload so GET and HEAD advertise identical headers. */
function finalizeBody(req, headers, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  const out = Object.assign({}, headers);
  const contentType = out['Content-Type'] || out['content-type'] || '';
  const compressible = isCompressibleType(contentType);
  if (compressible) out['Vary'] = appendVary(out['Vary'], 'Accept-Encoding');
  let payload = buf;
  const accepted = req && req.headers ? req.headers['accept-encoding'] : '';
  if (compressible && buf.length > GZIP_MIN_BYTES && acceptsGzip(accepted)) {
    payload = zlib.gzipSync(buf, { level: 6 });
    out['Content-Encoding'] = 'gzip';
  }
  out['Content-Length'] = payload.length;
  return { headers: out, payload };
}

function sendBody(req, res, status, headers, body) {
  const final = finalizeBody(req, headers, body);
  res.writeHead(status, final.headers);
  if (req.method === 'HEAD') return res.end();
  return res.end(final.payload);
}

function sendJson(req, res, status, body, extraHeaders) {
  const payload = JSON.stringify(body);
  return sendBody(req, res, status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, extraHeaders || {}), payload);
}

function methodNotAllowed(res) {
  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
  res.end('Method not allowed');
}

/* ---------------- API helpers ---------------- */

function clientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

/* Reads a JSON request body with a hard byte limit. Resolves with one of
   { value } | { tooLarge: true } | { invalidJson: true } | { aborted: true }. */
function readJsonBody(req, limit) {
  return new Promise((resolve) => {
    let done = false;
    function finish(result) {
      if (done) return;
      done = true;
      resolve(result);
    }
    const declared = Number(req.headers && req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      finish({ tooLarge: true });
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        req.removeAllListeners('data');
        req.removeAllListeners('end');
        req.resume();
        finish({ tooLarge: true });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        finish({ invalidJson: true });
        return;
      }
      try {
        finish({ value: JSON.parse(raw) });
      } catch (err) {
        finish({ invalidJson: true });
      }
    });
    req.on('error', () => finish({ aborted: true }));
    req.on('aborted', () => finish({ aborted: true }));
  });
}

function validateSuggestion(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, details: ['body must be a JSON object'] };
  }
  const details = [];
  let promptId = '';
  if (typeof body.promptId !== 'string' || !PROMPT_ID_RE.test(body.promptId)) {
    details.push('promptId must match /^[a-z0-9-]{1,40}$/');
  } else {
    promptId = body.promptId;
  }
  let text = '';
  if (typeof body.text !== 'string') {
    details.push('text must be a string');
  } else {
    text = body.text.trim();
    if (text.length < 1 || text.length > 200) {
      details.push('text must be 1-200 characters after trimming');
    }
  }
  let lang = '';
  if (body.lang !== 'en' && body.lang !== 'es') {
    details.push("lang must be 'en' or 'es'");
  } else {
    lang = body.lang;
  }
  let date = '';
  if (body.date != null && body.date !== '') {
    if (typeof body.date !== 'string' || !DATE_RE.test(body.date)) {
      details.push('date must be YYYY-MM-DD when provided');
    } else {
      date = body.date;
    }
  }
  if (details.length) return { ok: false, details: details };
  return { ok: true, value: { promptId, text, lang, date } };
}

/* Simple in-memory fixed-window per-IP limiter. Returns null when disabled. */
function createRateLimiter(rule, now) {
  if (rule === false || rule === null) return null;
  const cfg = (rule && typeof rule === 'object') ? rule : DEFAULT_RATE_LIMIT;
  const windowMs = Math.max(1, Number(cfg.windowMs) || DEFAULT_RATE_LIMIT.windowMs);
  const max = Math.max(1, Math.floor(Number(cfg.max) || DEFAULT_RATE_LIMIT.max));
  const buckets = new Map();
  return {
    check(key) {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket || t >= bucket.resetAt) {
        if (buckets.size > 500) {
          buckets.forEach((value, k) => { if (t >= value.resetAt) buckets.delete(k); });
        }
        bucket = { count: 0, resetAt: t + windowMs };
        buckets.set(key, bucket);
      }
      if (bucket.count >= max) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - t) / 1000)) };
      }
      bucket.count += 1;
      return { allowed: true, remaining: max - bucket.count };
    }
  };
}

/* fetch() with an AbortController based timeout (~8 s by default). */
async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const finalInit = Object.assign({}, init);
  if (controller) finalInit.signal = controller.signal;
  let timer = null;
  const timeoutPromise = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      if (controller) {
        try { controller.abort(); } catch (err) { /* ignore */ }
      }
      const err = new Error('upstream_timeout');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetchImpl(url, finalInit), timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- static files ---------------- */

const gzipFileCache = new Map();

function getGzippedFile(target, stat) {
  const key = target + ':' + stat.mtimeMs + ':' + stat.size;
  const hit = gzipFileCache.get(key);
  if (hit) return hit;
  const buf = fs.readFileSync(target);
  const gz = zlib.gzipSync(buf, { level: 6 });
  if (gzipFileCache.size > 80) gzipFileCache.clear();
  gzipFileCache.set(key, gz);
  return gz;
}

function serveStatic(req, res, url, getIndexHtml) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.indexOf('\0') !== -1) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }

  const target = path.normalize(path.join(PUBLIC_ROOT, pathname));
  const within = target === PUBLIC_ROOT || target.startsWith(PUBLIC_ROOT + path.sep);
  const hidden = pathname.split('/').some((seg) => seg.startsWith('.'));
  if (!within || hidden) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  // The shell is rendered per language with the runtime SITE_URL (cached in memory).
  if (target === INDEX_FILE) {
    const lang = url.searchParams.get('lang') === 'es' ? 'es' : 'en';
    const html = getIndexHtml(lang);
    if (html == null) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Internal error');
    }
    return sendBody(req, res, 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache'
    }, html);
  }

  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    // HTML/JS/CSS and the web app manifest must revalidate (sw.js updates and
    // new manifest icons are picked up); fonts/icons/og-image live longer in HTTP caches.
    const noCache = /\.(html|js|css)$/.test(ext) || ext === '.webmanifest';
    const longCache = /\.(png|svg|ico|woff2?)$/.test(ext);
    const cache = noCache ? 'no-cache' : (longCache ? 'public, max-age=' + LONG_CACHE_SECONDS : 'public, max-age=3600');
    const headers = {
      'Content-Type': type,
      'Cache-Control': cache
    };
    if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';

    const compressible = isCompressibleType(type);
    const wantGzip = compressible && st.size > GZIP_MIN_BYTES && acceptsGzip(req.headers['accept-encoding']);
    if (!wantGzip) {
      if (compressible) headers['Vary'] = 'Accept-Encoding';
      headers['Content-Length'] = st.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(target);
      stream.on('error', () => {
        try { res.destroy(); } catch (e) { /* ignore */ }
      });
      stream.pipe(res);
      return;
    }

    let gz;
    try {
      gz = getGzippedFile(target, st);
    } catch (readErr) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Internal error');
    }
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = appendVary(headers['Vary'], 'Accept-Encoding');
    headers['Content-Length'] = gz.length;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    return res.end(gz);
  });
}

/* ---------------- server factory ---------------- */

/* Accepts createSaberServer() (env config), createSaberServer({ config }),
   createSaberServer({ siteUrl }) or a config object — backwards compatible.
   Extra server-only options (not part of config): fetchImpl, now, logger,
   suggestionsRateLimit ({ windowMs, max } | false), upstreamTimeoutMs. */
function resolveConfig(options) {
  if (!options) return loadConfig(process.env);
  const base = loadConfig(options.env || process.env);
  if (options.config) return Object.assign({}, base, options.config);
  return Object.assign({}, base, options);
}

function createSaberServer(options) {
  const config = resolveConfig(options);
  const opts = options || {};
  const authConfig = getAuthConfig(config);
  const logger = opts.logger || createLogger({
    env: { NODE_ENV: config.nodeEnv, LOG_LEVEL: config.logLevel }
  });
  const fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init));
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const db = opts.db || openDatabase(config.databaseUrl ? { url: config.databaseUrl } : { path: ':memory:' });
  const ownsDb = !opts.db;
  const authService = createAuthService({
    db,
    config,
    fetchImpl,
    now,
    logger,
    upstreamTimeoutMs: opts.upstreamTimeoutMs,
    google: opts.google
  });
  const syncService = createSyncService({ db, now });
  const groupsApi = createGroupsApi({
    store: opts.groupsStore || createGroupsStore({ db }),
    sendJson
  });
  const rateRule = opts.suggestionsRateLimit !== undefined
    ? opts.suggestionsRateLimit
    : (opts.rateLimit !== undefined ? opts.rateLimit : DEFAULT_RATE_LIMIT);
  const limiter = createRateLimiter(rateRule, now);
  const maintenance = createMaintenanceScheduler({
    db,
    logger,
    now,
    intervalMs: opts.maintenanceIntervalMs
  });
  maintenance.start();

  // Report partial Google OAuth configuration once at startup (auth stays off).
  const rawClientId = String(config.googleClientId == null ? '' : config.googleClientId).trim();
  const rawClientSecret = String(config.googleClientSecret == null ? '' : config.googleClientSecret).trim();
  if ((rawClientId || rawClientSecret) && !authConfig.authEnabled && typeof logger.warn === 'function') {
    logger.warn('Saber: Google auth disabled — set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable sign-in.');
  }

  const siteUrl = seo.normalizeSiteUrl(config.siteUrl, 'http://localhost:' + (config.port || 4173));

  function isAllowedOrigin(req) {
    const origin = req && req.headers && req.headers.origin;
    if (!origin) return true; // non-browser clients; SameSite=Lax still protects browser writes
    let expected = '';
    try { expected = new URL(siteUrl).origin; } catch (err) { expected = ''; }
    if (expected && origin === expected) return true;
    const host = req.headers && req.headers.host;
    if (host) {
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      if (origin === proto + '://' + host) return true;
    }
    return false;
  }

  let indexTemplate = null;
  const htmlCache = new Map();
  function getIndexHtml(lang) {
    const key = lang === 'es' ? 'es' : 'en';
    if (!htmlCache.has(key)) {
      try {
        if (indexTemplate === null) indexTemplate = fs.readFileSync(INDEX_FILE, 'utf8');
        htmlCache.set(key, seo.renderIndexHtml(indexTemplate, { siteUrl, lang: key }));
      } catch (err) {
        return null;
      }
    }
    return htmlCache.get(key);
  }

  function handleConfig(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    }
    return sendJson(req, res, 200, {
      ok: true,
      authEnabled: authConfig.authEnabled,
      provider: 'google',
      consent: getConsentConfig(config)
    });
  }

  async function handleSuggestions(req, res) {
    if (req.method !== 'POST') {
      return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    }
    if (!isAllowedOrigin(req)) {
      req.resume();
      return sendJson(req, res, 403, { error: 'forbidden_origin' });
    }
    if (limiter) {
      const limited = limiter.check(clientIp(req));
      if (!limited.allowed) {
        req.resume();
        return sendJson(req, res, 429, { error: 'rate_limited' }, { 'Retry-After': String(limited.retryAfterSec) });
      }
    }
    const parsed = await readJsonBody(req, SUGGESTIONS_BODY_LIMIT);
    if (parsed.tooLarge) return sendJson(req, res, 413, { error: 'payload_too_large' });
    if (parsed.aborted) return;
    if (parsed.invalidJson) {
      return sendJson(req, res, 400, { error: 'invalid_payload', details: ['body must be valid JSON'] });
    }
    const validation = validateSuggestion(parsed.value);
    if (!validation.ok) {
      return sendJson(req, res, 400, { error: 'invalid_payload', details: validation.details });
    }
    const payload = validation.value;

    // Signed-in suggestions attach the session user (derived server-side from
    // the HttpOnly cookie). Guests store user_id NULL. A stale/invalid cookie
    // returns 401 so the client can refresh its auth state.
    const cookies = parseCookies(req.headers && req.headers.cookie);
    let userId = null;
    if (cookies[SESSION_COOKIE]) {
      const session = await authService.getSessionUser(req);
      if (!session) return sendJson(req, res, 401, { error: 'invalid_session' });
      userId = session.user.id;
    }
    try {
      const inserted = await db.get(
        'INSERT INTO question_suggestions (user_id, prompt_id, suggestion, lang, status, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
        [userId, payload.promptId, payload.text, payload.lang, 'pending', nowIso(now())]
      );
      return sendJson(req, res, 201, { ok: true, stored: true, id: Number(inserted.id) });
    } catch (err) {
      if (typeof logger.error === 'function') logger.error('Saber: suggestion insert failed: ' + (err && err.message ? err.message : err));
      return sendJson(req, res, 500, { error: 'storage_error' });
    }
  }

  async function handleAuth(req, res, url) {
    const pathname = url.pathname;
    if (pathname === '/api/auth/google/start') {
      if (req.method !== 'GET') return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
      return authService.startGoogle(req, res, url, sendJson);
    }
    if (pathname === '/api/auth/google/callback') {
      if (req.method !== 'GET') return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
      return authService.googleCallback(req, res, url, sendJson);
    }
    if (pathname === '/api/auth/me') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
      }
      const session = await authService.getSessionUser(req);
      return sendJson(req, res, 200, session
        ? { authenticated: true, user: session.user }
        : { authenticated: false, user: null });
    }
    if (pathname === '/api/auth/logout') {
      if (req.method !== 'POST') return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
      req.resume();
      if (!isAllowedOrigin(req)) return sendJson(req, res, 403, { error: 'forbidden_origin' });
      const result = await authService.logout(req);
      res.writeHead(204, { 'Cache-Control': 'no-store', 'Set-Cookie': [result.setCookie] });
      return res.end();
    }
    if (pathname === '/api/auth/account') {
      if (req.method !== 'DELETE' && req.method !== 'POST') {
        return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'DELETE' });
      }
      if (!isAllowedOrigin(req)) {
        req.resume();
        return sendJson(req, res, 403, { error: 'forbidden_origin' });
      }
      const parsed = await readJsonBody(req, SUGGESTIONS_BODY_LIMIT);
      if (parsed.tooLarge) return sendJson(req, res, 413, { error: 'payload_too_large' });
      if (parsed.aborted) return;
      if (parsed.invalidJson) {
        return sendJson(req, res, 400, { error: 'invalid_payload', details: ['body must be valid JSON'] });
      }
      try {
        const result = await authService.deleteAccount(req, parsed.value);
        res.writeHead(204, { 'Cache-Control': 'no-store', 'Set-Cookie': [result.setCookie] });
        return res.end();
      } catch (err) {
        if (err && err.code && err.status) {
          return sendJson(req, res, err.status, { error: err.code, details: err.details });
        }
        throw err;
      }
    }
    if (pathname === '/api/auth/export') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
      }
      try {
        return sendJson(req, res, 200, await authService.exportData(req));
      } catch (err) {
        if (err && err.code && err.status) {
          return sendJson(req, res, err.status, { error: err.code, details: err.details });
        }
        throw err;
      }
    }
    return sendJson(req, res, 404, { error: 'not_found' });
  }

  async function handleSync(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, POST' });
    }
    const session = await authService.getSessionUser(req);
    if (!session) {
      if (req.method === 'POST') req.resume();
      return sendJson(req, res, 401, { error: 'unauthorized' });
    }
    if (req.method === 'GET') {
      const state = await syncService.getState(session.user.id);
      return sendJson(req, res, 200, Object.assign({ ok: true, user: session.user }, state));
    }
    if (!isAllowedOrigin(req)) {
      req.resume();
      return sendJson(req, res, 403, { error: 'forbidden_origin' });
    }
    const parsed = await readJsonBody(req, MAX_SYNC_BODY);
    if (parsed.tooLarge) return sendJson(req, res, 413, { error: 'payload_too_large' });
    if (parsed.aborted) return;
    if (parsed.invalidJson) {
      return sendJson(req, res, 400, { error: 'invalid_payload', details: ['body must be valid JSON'] });
    }
    const validation = validateSyncPayload(parsed.value, { now });
    if (!validation.ok) {
      return sendJson(req, res, 400, { error: 'invalid_payload', details: validation.details });
    }
    try {
      const state = await syncService.applySync(session.user.id, validation.value);
      return sendJson(req, res, 200, Object.assign({ ok: true, user: session.user }, state));
    } catch (err) {
      if (typeof logger.error === 'function') logger.error('Saber: sync write failed: ' + (err && err.message ? err.message : err));
      return sendJson(req, res, 500, { error: 'storage_error' });
    }
  }

  async function handleApi(req, res, url) {
    if (url.pathname === '/api/health') {
      if (req.method !== 'GET') return sendJson(req, res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
      if (groupsApi.store.ready) await groupsApi.store.ready;
      await groupsApi.store.cleanup();
      return sendJson(req, res, 200, {
        ok: true,
        app: 'saber',
        now: Date.now(),
        version: APP_VERSION,
        uptime: Math.round(process.uptime()),
        groups: groupsApi.store.size(),
        features: {
          auth: authConfig.authEnabled,
          suggestions: true,
          groups: true,
          sync: true
        }
      });
    }
    if (url.pathname === '/api/config') {
      return handleConfig(req, res);
    }
    if (url.pathname === '/api/auth' || url.pathname.startsWith('/api/auth/')) {
      return handleAuth(req, res, url);
    }
    if (url.pathname === '/api/sync') {
      return handleSync(req, res);
    }
    if (url.pathname === '/api/suggestions') {
      return handleSuggestions(req, res);
    }
    if (url.pathname === '/api/groups' || url.pathname.startsWith('/api/groups/')) {
      return groupsApi.handle(req, res, url);
    }
    return sendJson(req, res, 404, { error: 'not_found' });
  }

  async function handleRequest(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad request');
    }
    req._saberPathname = url.pathname;
    if (url.pathname.startsWith('/api/')) {
      return handleApi(req, res, url);
    }
    if (url.pathname === '/robots.txt') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
      return sendBody(req, res, 200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      }, seo.buildRobotsTxt(siteUrl));
    }
    if (url.pathname === '/sitemap.xml') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
      return sendBody(req, res, 200, {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600'
      }, seo.buildSitemapXml(siteUrl));
    }
    // Crawlable, server-rendered legal pages (EN + Spain-Spanish) with runtime
    // SITE_URL metadata and configurable operator identity placeholders.
    const legalRoute = legal.resolveLegalPath(url.pathname);
    if (legalRoute) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
      const html = legal.renderLegalPage(legalRoute.page.id, legalRoute.lang, { siteUrl, config });
      if (html == null) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Internal error');
      }
      return sendBody(req, res, 200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Language': legalRoute.lang
      }, html);
    }
    return serveStatic(req, res, url, getIndexHtml);
  }

  const server = http.createServer((req, res) => {
    const started = process.hrtime.bigint();
    const requestId = crypto.randomBytes(6).toString('hex');
    res.setHeader('X-Request-Id', requestId);
    applySecurityHeaders(req, res);

    let logged = false;
    function logRequest() {
      if (logged || typeof logger.info !== 'function') return;
      logged = true;
      let pathname = req._saberPathname;
      if (!pathname) {
        try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) { pathname = '<invalid>'; }
      }
      const durationMs = Math.round(Number(process.hrtime.bigint() - started) / 1e4) / 100;
      logger.info('request', {
        method: req.method,
        path: pathname,
        status: res.statusCode,
        durationMs,
        requestId
      });
    }
    res.on('finish', logRequest);

    Promise.resolve()
      .then(() => handleRequest(req, res))
      .catch((err) => {
        if (typeof logger.error === 'function') {
          logger.error('Saber: request failed: ' + (err && err.message ? err.message : err), {
            requestId,
            path: req._saberPathname || '<invalid>'
          });
        }
        if (!res.headersSent) {
          if (req._saberPathname && req._saberPathname.startsWith('/api/')) {
            return sendJson(req, res, 500, { error: 'internal_error' });
          }
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Internal error');
        }
        try { res.end(); } catch (e) { /* ignore */ }
      });
  });

  server.requestTimeout = Number(opts.requestTimeoutMs) > 0 ? Number(opts.requestTimeoutMs) : DEFAULT_REQUEST_TIMEOUT_MS;
  const headersTimeout = Number(opts.headersTimeoutMs) > 0 ? Number(opts.headersTimeoutMs) : DEFAULT_HEADERS_TIMEOUT_MS;
  server.headersTimeout = Math.min(server.requestTimeout, headersTimeout);

  server.on('clientError', (err, socket) => {
    if (typeof logger.debug === 'function') {
      logger.debug('client error', { code: err && err.code ? err.code : 'unknown' });
    }
    if (!socket || socket.destroyed || !socket.writable) return;
    const body = 'Bad request';
    socket.end(
      'HTTP/1.1 400 Bad Request\r\n' +
      'Connection: close\r\n' +
      'Content-Type: text/plain; charset=utf-8\r\n' +
      'Content-Length: ' + Buffer.byteLength(body) + '\r\n' +
      'X-Content-Type-Options: nosniff\r\n' +
      '\r\n' + body
    );
  });
  server.on('error', (err) => {
    if (typeof logger.error === 'function') {
      logger.error('Saber server error: ' + (err && err.message ? err.message : err), {
        code: err && err.code ? err.code : 'unknown'
      });
    }
  });

  server.on('close', () => {
    maintenance.stop();
    if (groupsApi.store && typeof groupsApi.store.stop === 'function') groupsApi.store.stop();
    if (ownsDb && db && typeof db.close === 'function') {
      Promise.resolve().then(() => db.close()).catch(() => {});
    }
  });

  return {
    server,
    config,
    logger,
    groups: groupsApi.store,
    storeGroups: groupsApi.store.groups,
    db,
    auth: authService,
    sync: syncService,
    maintenance
  };
}

/* ---------------- graceful shutdown / start helper ---------------- */

/* Closes the HTTP server, stops accepting new connections, closes idle
   keep-alive sockets and force-closes remaining connections after timeoutMs. */
function createGracefulShutdown(server, options) {
  const opts = options || {};
  const logger = opts.logger || createLogger();
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : SHUTDOWN_TIMEOUT_MS;
  let closing = null;

  function close() {
    if (closing) return closing;
    closing = new Promise((resolve) => {
      let settled = false;
      let timer = null;
      function finish(result) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      }
      try {
        server.close((err) => {
          if (err && err.code !== 'ERR_SERVER_NOT_RUNNING' && typeof logger.error === 'function') {
            logger.error('Saber: error while closing server: ' + err.message);
          }
          finish({ closed: !err || err.code === 'ERR_SERVER_NOT_RUNNING', forced: false, error: err || null });
        });
      } catch (err) {
        finish({ closed: false, forced: false, error: err });
        return;
      }
      if (typeof server.closeIdleConnections === 'function') {
        try { server.closeIdleConnections(); } catch (err) { /* ignore */ }
      }
      timer = setTimeout(() => {
        if (typeof server.closeAllConnections === 'function') {
          try { server.closeAllConnections(); } catch (err) { /* ignore */ }
        }
        if (typeof logger.warn === 'function') {
          logger.warn('Saber: graceful shutdown timed out; closed remaining connections', { timeoutMs });
        }
        finish({ closed: false, forced: true, error: new Error('shutdown_timeout') });
      }, timeoutMs);
      if (timer.unref) timer.unref();
    });
    return closing;
  }

  return { close, timeoutMs };
}

/* Starts the server and resolves with bound host/port + a close() helper.
   Handles listen errors as rejected promises instead of crashing the process.
   Set installSignals: true (CLI) to handle SIGTERM/SIGINT gracefully. */
async function startServer(options) {
  const opts = options || {};
  const env = Object.assign({}, opts.env || process.env);
  if (opts.port !== undefined && opts.port !== null) env.PORT = String(opts.port);
  if (opts.host !== undefined && opts.host !== null) env.HOST = String(opts.host);
  if (opts.siteUrl !== undefined && opts.siteUrl !== null) env.SITE_URL = String(opts.siteUrl);
  if (opts.nodeEnv !== undefined && opts.nodeEnv !== null && !opts.env) env.NODE_ENV = String(opts.nodeEnv);
  const serverOptions = Object.assign({}, opts, { env });
  if (opts.config) serverOptions.config = Object.assign({}, opts.config);
  const created = createSaberServer(serverOptions);
  const { server, config, logger } = created;
  if (created.db && created.db.ready) {
    await created.db.ready;
  }
  if (created.maintenance && typeof created.maintenance.runNow === 'function') {
    await created.maintenance.runNow();
  }

  await new Promise((resolve, reject) => {
    function cleanup() {
      server.removeListener('error', onError);
      server.removeListener('listening', onListening);
    }
    function onError(err) { cleanup(); reject(err); }
    function onListening() { cleanup(); resolve(); }
    server.once('error', onError);
    server.once('listening', onListening);
    try {
      server.listen(config.port, config.host);
    } catch (err) {
      cleanup();
      reject(err);
    }
  });

  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : config.port;
  const boundHost = address && typeof address === 'object' ? address.address : config.host;
  const displayHost = boundHost.indexOf(':') !== -1 && boundHost.charAt(0) !== '[' ? '[' + boundHost + ']' : boundHost;
  const url = 'http://' + displayHost + ':' + boundPort;
  const shutdown = createGracefulShutdown(server, {
    logger,
    timeoutMs: opts.shutdownTimeoutMs
  });

  if (typeof logger.info === 'function') {
    logger.info('listening', {
      url,
      host: boundHost,
      port: boundPort,
      nodeEnv: config.nodeEnv,
      authEnabled: getAuthConfig(config).authEnabled
    });
  }

  let shuttingDown = false;
  function handleSignal(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (typeof logger.info === 'function') logger.info('shutdown', { signal });
    shutdown.close().then((result) => {
      if (typeof logger.info === 'function') {
        logger.info('shutdown complete', { signal, closed: result.closed, forced: result.forced });
      }
      if (opts.exitOnSignal !== false && typeof process.exit === 'function') {
        process.exit(result.forced ? 1 : 0);
      }
    });
  }
  if (opts.installSignals) {
    process.once('SIGTERM', () => handleSignal('SIGTERM'));
    process.once('SIGINT', () => handleSignal('SIGINT'));
  }

  return {
    server,
    config,
    logger,
    host: boundHost,
    port: boundPort,
    url,
    close: shutdown.close,
    shutdown
  };
}

if (require.main === module) {
  startServer({ installSignals: true }).then((instance) => {
    // The structured "listening" log already includes the bound URL; keep a
    // short human-readable line for local operators as well.
    if (instance.logger && instance.logger.enabled) {
      console.log('Saber server listening on ' + instance.url + ' (static app + /api/groups)');
    }
  }).catch((err) => {
    console.error('Saber failed to start: ' + (err && err.message ? err.message : err));
    process.exit(1);
  });
}

module.exports = {
  createSaberServer,
  startServer,
  createGracefulShutdown,
  createLogger,
  buildCsp,
  buildSecurityHeaders,
  isHttpsRequest,
  acceptsGzip,
  validateSuggestion,
  createRateLimiter,
  APP_VERSION
};
