#!/usr/bin/env node
/* Saber — zero-dependency static server for the solo app.
   Run: node src/server.js   (PORT env or 4173, HOST env or 127.0.0.1)
   Static assets are served from public/ only. Groups & live sessions live on the
   `groups` branch in ~/source/saber-groups — see docs/WORKTREES.md.

   SEO: GET / and /index.html render public/index.html with SITE_URL injected into
   canonical/hreflang/Open Graph/Twitter/JSON-LD (and a Spanish head for ?lang=es),
   caching the template and rendered pages in memory. GET /robots.txt and
   GET /sitemap.xml are generated from the same SITE_URL. See docs/SEO.md.

   APIs (zero dependencies):
     GET  /api/health       liveness probe
     GET  /api/config       public Supabase URL + anon key only when both env vars are set
     POST /api/suggestions  validate + relay name-one suggestions to Supabase REST
                            (202 local-only when Supabase is unconfigured). See docs/SUPABASE.md. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig, getSupabaseConfig } = require('./config');
const seo = require('./seo');

const PUBLIC_ROOT = path.join(__dirname, '..', 'public');
const INDEX_FILE = path.join(PUBLIC_ROOT, 'index.html');

const SUGGESTIONS_BODY_LIMIT = 8 * 1024; // 8 KB max JSON body
const DEFAULT_RATE_LIMIT = { windowMs: 10 * 60 * 1000, max: 30 };
const DEFAULT_UPSTREAM_TIMEOUT_MS = 8000;
const PROMPT_ID_RE = /^[a-z0-9-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

function sendJson(res, status, body, extraHeaders) {
  const payload = JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders || {}));
  res.end(payload);
}

function sendBody(req, res, status, headers, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, Object.assign({
    'Content-Length': buf.length,
    'X-Content-Type-Options': 'nosniff'
  }, headers));
  if (req.method === 'HEAD') return res.end();
  res.end(buf);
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

function sendBodyless(req, res, status, headers) {
  res.writeHead(status, Object.assign({ 'X-Content-Type-Options': 'nosniff' }, headers || {}));
  res.end();
}

function serveStatic(req, res, url, getIndexHtml) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch (e) { pathname = '/'; }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.indexOf('\0') !== -1) { res.writeHead(400); return res.end('Bad request'); }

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
    // new manifest icons are picked up); fonts/images can live longer in HTTP caches.
    const noCache = /\.(html|js|css)$/.test(ext) || ext === '.webmanifest';
    const longCache = /\.(png|svg|ico|woff2?)$/.test(ext);
    const cache = noCache ? 'no-cache' : (longCache ? 'public, max-age=604800' : 'public, max-age=3600');
    const headers = {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    };
    if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
  });
}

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
  const logger = opts.logger || console;
  const fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init));
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const timeoutMs = Number(opts.upstreamTimeoutMs) > 0 ? Number(opts.upstreamTimeoutMs) : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const rateRule = opts.suggestionsRateLimit !== undefined
    ? opts.suggestionsRateLimit
    : (opts.rateLimit !== undefined ? opts.rateLimit : DEFAULT_RATE_LIMIT);
  const limiter = createRateLimiter(rateRule, now);

  // Warn once when Supabase settings are half-configured (auth stays disabled).
  const rawUrl = String(config.supabaseUrl == null ? '' : config.supabaseUrl).trim();
  const rawKey = String(config.supabaseAnonKey == null ? '' : config.supabaseAnonKey).trim();
  const publicSupabase = getSupabaseConfig(config);
  if (((rawUrl && !rawKey) || (!rawUrl && rawKey) || (rawUrl && rawKey && !publicSupabase.authEnabled)) &&
      typeof logger.warn === 'function') {
    logger.warn('Saber: Supabase auth disabled — set both SUPABASE_URL (http/https) and SUPABASE_ANON_KEY to enable login. Partial or invalid config is ignored.');
  }

  const siteUrl = seo.normalizeSiteUrl(config.siteUrl, 'http://localhost:' + (config.port || 4173));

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
      return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    }
    const body = {
      ok: true,
      authEnabled: publicSupabase.authEnabled,
      supabaseUrl: publicSupabase.supabaseUrl,
      supabaseAnonKey: publicSupabase.supabaseAnonKey
    };
    if (req.method === 'HEAD') {
      const payload = JSON.stringify(body);
      return sendBodyless(req, res, 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(payload),
        'Cache-Control': 'no-store'
      });
    }
    return sendJson(res, 200, body);
  }

  async function handleSuggestions(req, res) {
    if (req.method !== 'POST') {
      return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
    }
    if (limiter) {
      const limited = limiter.check(clientIp(req));
      if (!limited.allowed) {
        req.resume();
        return sendJson(res, 429, { error: 'rate_limited' }, { 'Retry-After': String(limited.retryAfterSec) });
      }
    }
    const parsed = await readJsonBody(req, SUGGESTIONS_BODY_LIMIT);
    if (parsed.tooLarge) return sendJson(res, 413, { error: 'payload_too_large' });
    if (parsed.aborted) return;
    if (parsed.invalidJson) {
      return sendJson(res, 400, { error: 'invalid_payload', details: ['body must be valid JSON'] });
    }
    const validation = validateSuggestion(parsed.value);
    if (!validation.ok) {
      return sendJson(res, 400, { error: 'invalid_payload', details: validation.details });
    }
    const payload = validation.value;

    if (!publicSupabase.authEnabled) {
      return sendJson(res, 202, { ok: true, stored: false, reason: 'not_configured' });
    }

    // Optional player session: verify the bearer token with Supabase Auth.
    // An invalid/expired token gets 401 so the client can clear its session
    // instead of silently storing the suggestion as anonymous.
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    let userToken = null;
    let userId = null;
    if (authHeader) {
      const match = /^Bearer\s+(.+)$/i.exec(String(authHeader).trim());
      if (!match || !match[1].trim()) return sendJson(res, 401, { error: 'invalid_token' });
      userToken = match[1].trim();
      let userRes;
      try {
        userRes = await fetchWithTimeout(fetchImpl, publicSupabase.supabaseUrl + '/auth/v1/user', {
          method: 'GET',
          headers: {
            apikey: publicSupabase.supabaseAnonKey,
            Authorization: 'Bearer ' + userToken,
            Accept: 'application/json'
          }
        }, timeoutMs);
      } catch (err) {
        return sendJson(res, 502, { error: 'upstream_error' });
      }
      if (!userRes.ok) {
        if (userRes.status >= 400 && userRes.status < 500 && userRes.status !== 429) {
          return sendJson(res, 401, { error: 'invalid_token' });
        }
        return sendJson(res, 502, { error: 'upstream_error' });
      }
      let userData = null;
      try { userData = await userRes.json(); } catch (err) { userData = null; }
      const userObj = userData && userData.user && typeof userData.user === 'object' ? userData.user : userData;
      if (!userObj || typeof userObj.id !== 'string' || !userObj.id.trim()) {
        return sendJson(res, 401, { error: 'invalid_token' });
      }
      userId = userObj.id.trim();
    }

    const insertBody = {
      prompt_id: payload.promptId,
      suggestion: payload.text,
      lang: payload.lang,
      user_id: userId
    };
    let insertRes;
    try {
      insertRes = await fetchWithTimeout(fetchImpl, publicSupabase.supabaseUrl + '/rest/v1/question_suggestions', {
        method: 'POST',
        headers: {
          apikey: publicSupabase.supabaseAnonKey,
          // Use the player's JWT when present so RLS sees auth.uid(); guests
          // authenticate with the public anon key and send user_id null.
          Authorization: 'Bearer ' + (userToken || publicSupabase.supabaseAnonKey),
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
          Accept: 'application/json'
        },
        body: JSON.stringify(insertBody)
      }, timeoutMs);
    } catch (err) {
      return sendJson(res, 502, { error: 'upstream_error' });
    }
    // We do not need the response body; cancel it to release the socket.
    try {
      if (insertRes && insertRes.body && typeof insertRes.body.cancel === 'function' && !insertRes.bodyUsed) {
        await insertRes.body.cancel();
      }
    } catch (err) { /* ignore */ }
    if (insertRes.status === 200 || insertRes.status === 201 || insertRes.status === 204) {
      return sendJson(res, 201, { ok: true, stored: true });
    }
    return sendJson(res, 502, { error: 'upstream_error' });
  }

  function handleApi(req, res, url) {
    if (url.pathname === '/api/health') {
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
      return sendJson(res, 200, { ok: true, app: 'saber', now: Date.now() });
    }
    if (url.pathname === '/api/config') {
      return handleConfig(req, res);
    }
    if (url.pathname === '/api/suggestions') {
      handleSuggestions(req, res).catch((err) => {
        if (typeof logger.error === 'function') logger.error('Saber: /api/suggestions failed: ' + (err && err.message ? err.message : err));
        if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
        else { try { res.end(); } catch (e) { /* ignore */ } }
      });
      return;
    }
    return sendJson(res, 404, { error: 'not_found' });
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) {
      res.writeHead(400); return res.end('Bad request');
    }
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url);
      return;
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
    serveStatic(req, res, url, getIndexHtml);
  });
  return { server };
}

if (require.main === module) {
  const config = loadConfig();
  const { server } = createSaberServer({ config });
  server.listen(config.port, config.host, () => {
    console.log('Saber server listening on http://' + config.host + ':' + config.port + ' (static app; live groups: see docs/WORKTREES.md)');
    const pub = getSupabaseConfig(config);
    console.log('Supabase auth: ' + (pub.authEnabled ? 'enabled (' + pub.supabaseUrl + ')' : 'not configured — playing local-only'));
  });
}

module.exports = { createSaberServer, validateSuggestion, createRateLimiter };
