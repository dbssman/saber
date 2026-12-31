/* Saber — custom backend authentication (Google OAuth 2.0 / OIDC + opaque
   HttpOnly cookie sessions). Uses Node built-ins only.

   Security model:
   - Authorization Code flow with PKCE (S256), state and OIDC nonce.
   - The login transaction is bound to the browser with a short-lived HttpOnly
     cookie pointing at an oauth_transactions row (10 minutes, single use).
   - Google token exchange happens server-side with redirects disabled and a
     timeout; only the ID token is used (Google access/refresh tokens are never
     stored).
   - The ID token signature is verified against Google's JWKS (RS256); issuer,
     audience, expiry and nonce are validated; `sub` is the stable user key.
   - Sessions are opaque 256-bit random tokens; only SHA-256(token) is stored.
     The cookie is HttpOnly, SameSite=Lax, Path=/, Secure on HTTPS.
   - No tokens or secrets are ever logged or exposed to client JavaScript. */
'use strict';

const crypto = require('crypto');
const { nowIso, newId, sha256Hex } = require('./db');

const SESSION_COOKIE = 'saber_session';
const OAUTH_COOKIE = 'saber_oauth';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const OAUTH_MAX_AGE_SEC = 10 * 60;
const DEFAULT_UA_TIMEOUT_MS = 8000;
const JWKS_CACHE_MS = 60 * 60 * 1000;

const DEFAULT_GOOGLE = {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com']
};

class AuthError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.name = 'AuthError';
    this.status = status || 400;
    this.code = code || 'auth_error';
    this.details = Array.isArray(details) ? details : undefined;
  }
}

function base64Url(buffer) {
  return Buffer.from(buffer).toString('base64url');
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function createPkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function parseCookies(header) {
  const out = Object.create(null);
  if (!header) return out;
  const raw = Array.isArray(header) ? header.join(';') : String(header);
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (!name || Object.prototype.hasOwnProperty.call(out, name)) continue;
    let value = part.slice(idx + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try { value = decodeURIComponent(value); } catch (err) { /* keep raw */ }
    out[name] = value;
  }
  return out;
}

function buildCookie(name, value, options) {
  const opts = options || {};
  const parts = [name + '=' + value];
  parts.push('Path=' + (opts.path || '/'));
  if (opts.maxAge != null) parts.push('Max-Age=' + Math.max(0, Math.floor(opts.maxAge)));
  parts.push('HttpOnly');
  parts.push('SameSite=' + (opts.sameSite || 'Lax'));
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(name, options) {
  const opts = Object.assign({}, options || {}, { maxAge: 0 });
  return buildCookie(name, '', opts);
}

/* Only same-origin relative paths are allowed as post-login destinations.
   Rejects absolute URLs, protocol-relative //host, backslashes/control chars. */
function validateReturnTo(raw) {
  if (typeof raw !== 'string') return '/';
  const s = raw.trim();
  if (!s || s.length > 512) return '/';
  if (s[0] !== '/') return '/';
  if (s[1] === '/' || s[1] === '\\') return '/';
  if (/[\u0000-\u001f\u007f\\]/.test(s)) return '/';
  try {
    const parsed = new URL(s, 'http://localhost');
    if (parsed.origin !== 'http://localhost') return '/';
    return parsed.pathname + parsed.search + parsed.hash;
  } catch (err) {
    return '/';
  }
}

function appendAuthQuery(returnTo, params) {
  const safe = validateReturnTo(returnTo);
  const parsed = new URL(safe, 'http://localhost');
  for (const key of Object.keys(params || {})) {
    if (params[key] == null) parsed.searchParams.delete(key);
    else parsed.searchParams.set(key, String(params[key]));
  }
  const search = parsed.searchParams.toString();
  return parsed.pathname + (search ? '?' + search : '') + parsed.hash;
}

function isHttpsSiteUrl(siteUrl) {
  try {
    return new URL(String(siteUrl || '')).protocol === 'https:';
  } catch (err) {
    return false;
  }
}

function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const finalInit = Object.assign({ redirect: 'error' }, init || {});
  if (controller) finalInit.signal = controller.signal;
  let timer = null;
  const timeoutPromise = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      if (controller) { try { controller.abort(); } catch (err) { /* ignore */ } }
      const err = new Error('upstream_timeout');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([fetchImpl(url, finalInit), timeoutPromise]).finally(() => clearTimeout(timer));
}

function decodeJwtPart(part) {
  try {
    return JSON.parse(Buffer.from(String(part), 'base64url').toString('utf8'));
  } catch (err) {
    throw new AuthError(400, 'invalid_token', 'malformed JWT');
  }
}

async function loadJwks(options, nowMs) {
  if (options.jwks) {
    return Array.isArray(options.jwks) ? options.jwks : (Array.isArray(options.jwks.keys) ? options.jwks.keys : []);
  }
  const cache = options.jwksCache;
  if (cache && Array.isArray(cache.keys) && (!cache.fetchedAt || nowMs - cache.fetchedAt < JWKS_CACHE_MS)) {
    return cache.keys;
  }
  const fetchImpl = options.fetchImpl || ((url, init) => fetch(url, init));
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_UA_TIMEOUT_MS;
  let res;
  try {
    res = await fetchWithTimeout(fetchImpl, options.jwksUrl, { method: 'GET', headers: { Accept: 'application/json' } }, timeoutMs);
  } catch (err) {
    throw new AuthError(502, 'jwks_unavailable', 'could not fetch signing keys');
  }
  if (!res || !res.ok) throw new AuthError(502, 'jwks_unavailable', 'could not fetch signing keys');
  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  const keys = data && Array.isArray(data.keys) ? data.keys : [];
  if (!keys.length) throw new AuthError(502, 'jwks_unavailable', 'empty signing key set');
  if (cache) {
    cache.keys = keys;
    cache.fetchedAt = nowMs;
  }
  return keys;
}

function verifyRs256Signature(signingInput, signatureBuf, jwk) {
  if (!jwk || jwk.kty !== 'RSA') return false;
  let publicKey;
  try {
    publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  } catch (err) {
    return false;
  }
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    return verifier.verify(publicKey, signatureBuf);
  } catch (err) {
    return false;
  }
}

/* Verifies a Google ID token: signature (RS256 via JWKS), iss, aud, exp, nonce
   and sub. Returns the validated claims. */
async function verifyGoogleIdToken(idToken, options) {
  const opts = options || {};
  if (typeof idToken !== 'string' || !idToken) throw new AuthError(400, 'invalid_token', 'missing id_token');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new AuthError(400, 'invalid_token', 'malformed id_token');
  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (!header || typeof header !== 'object' || header.alg !== 'RS256') {
    throw new AuthError(400, 'invalid_token', 'unsupported token algorithm');
  }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) {
    throw new AuthError(400, 'invalid_token', 'malformed claims');
  }
  const nowMs = typeof opts.now === 'function' ? opts.now() : (typeof opts.nowMs === 'number' ? opts.nowMs : Date.now());
  const nowSec = Math.floor(nowMs / 1000);
  const keys = await loadJwks(opts, nowMs);
  let candidates = keys;
  if (header.kid) candidates = keys.filter((k) => k && k.kid === header.kid);
  if (!candidates.length && header.kid) {
    // Cached JWKS may have rotated; refresh once.
    if (opts.jwksCache) opts.jwksCache.fetchedAt = 0;
    const refreshed = await loadJwks(opts, nowMs);
    candidates = refreshed.filter((k) => k && k.kid === header.kid);
  }
  if (!candidates.length) throw new AuthError(400, 'invalid_signature', 'unknown signing key');
  const signingInput = Buffer.from(parts[0] + '.' + parts[1], 'utf8');
  const signature = Buffer.from(parts[2], 'base64url');
  const valid = candidates.some((jwk) => verifyRs256Signature(signingInput, signature, jwk));
  if (!valid) throw new AuthError(400, 'invalid_signature', 'bad token signature');

  const issuers = Array.isArray(opts.issuers) && opts.issuers.length
    ? opts.issuers
    : DEFAULT_GOOGLE.issuers;
  if (!issuers.includes(claims.iss)) throw new AuthError(400, 'invalid_issuer', 'bad issuer');
  const aud = claims.aud;
  const audOk = typeof aud === 'string' ? aud === opts.clientId : (Array.isArray(aud) && aud.includes(opts.clientId));
  if (!opts.clientId || !audOk) throw new AuthError(400, 'invalid_audience', 'bad audience');
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= nowSec) {
    throw new AuthError(400, 'token_expired', 'token expired');
  }
  if (claims.iat != null && (typeof claims.iat !== 'number' || claims.iat > nowSec + 300)) {
    throw new AuthError(400, 'invalid_token', 'bad issued-at');
  }
  if (typeof claims.sub !== 'string' || !claims.sub.trim()) {
    throw new AuthError(400, 'invalid_token', 'missing subject');
  }
  if (typeof claims.nonce !== 'string' || !claims.nonce || sha256Hex(claims.nonce) !== opts.nonceHash) {
    throw new AuthError(400, 'invalid_nonce', 'nonce mismatch');
  }
  return claims;
}

function normalizeLocale(raw) {
  const value = String(raw == null ? '' : raw).trim().toLowerCase();
  if (value === 'es' || value.startsWith('es-') || value.startsWith('es_')) return 'es';
  if (value === 'en' || value.startsWith('en-') || value.startsWith('en_')) return 'en';
  return null;
}

function publicUser(row) {
  return {
    id: row.id,
    displayName: row.display_name || null,
    avatarUrl: row.avatar_url || null,
    locale: row.locale || null,
    email: row.email || null,
    emailVerified: !!row.email_verified,
    createdAt: row.created_at || null
  };
}

function createAuthService(options) {
  const opts = options || {};
  const db = opts.db;
  if (!db) throw new Error('createAuthService requires a db');
  const config = opts.config || {};
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const fetchImpl = opts.fetchImpl || ((url, init) => fetch(url, init));
  const timeoutMs = Number(opts.upstreamTimeoutMs) > 0 ? Number(opts.upstreamTimeoutMs) : DEFAULT_UA_TIMEOUT_MS;
  const google = Object.assign({}, DEFAULT_GOOGLE, opts.google || {});
  const clientId = String(config.googleClientId == null ? '' : config.googleClientId).trim();
  const clientSecret = String(config.googleClientSecret == null ? '' : config.googleClientSecret).trim();
  const enabled = !!(clientId && clientSecret);
  const cookieSecure = typeof config.cookieSecure === 'boolean'
    ? config.cookieSecure
    : isHttpsSiteUrl(config.siteUrl);
  const baseUrl = String(config.siteUrl || ('http://localhost:' + (config.port || 4173))).replace(/\/+$/, '');
  const redirectUri = baseUrl + '/api/auth/google/callback';
  const jwksCache = { keys: null, fetchedAt: 0 };

  async function cleanupExpired() {
    const stamp = nowIso(now());
    try {
      await db.run('DELETE FROM oauth_transactions WHERE expires_at <= ?', [stamp]);
      await db.run('DELETE FROM sessions WHERE expires_at <= ?', [stamp]);
    } catch (err) { /* cleanup must never break requests */ }
  }

  function sessionCookie(value, maxAge) {
    return buildCookie(SESSION_COOKIE, value, {
      path: '/',
      maxAge,
      httpOnly: true,
      sameSite: 'Lax',
      secure: cookieSecure
    });
  }

  function oauthCookie(value, maxAge) {
    return buildCookie(OAUTH_COOKIE, value, {
      path: '/api/auth',
      maxAge,
      httpOnly: true,
      sameSite: 'Lax',
      secure: cookieSecure
    });
  }

  function clearOauthCookie() {
    return clearCookie(OAUTH_COOKIE, { path: '/api/auth', httpOnly: true, sameSite: 'Lax', secure: cookieSecure });
  }

  function clearSessionCookie() {
    return clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'Lax', secure: cookieSecure });
  }

  async function getSessionUser(req) {
    if (!req || !req.headers) return null;
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const hash = sha256Hex(token);
    let row;
    try {
      row = await db.get(
        'SELECT s.token_hash, s.expires_at, s.last_seen_at, s.revoked_at, ' +
        'u.id, u.google_sub, u.email, u.email_verified, u.display_name, u.avatar_url, u.locale, u.created_at, u.updated_at ' +
        'FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
        [hash]
      );
    } catch (err) {
      return null;
    }
    if (!row || row.revoked_at) return null;
    const nowMs = now();
    const expiresMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      try { await db.run('DELETE FROM sessions WHERE token_hash = ?', [hash]); } catch (err) { /* ignore */ }
      return null;
    }
    // Slide last_seen_at at most once per hour (cheap write, keeps sessions active).
    const lastSeenMs = Date.parse(row.last_seen_at);
    if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > 60 * 60 * 1000) {
      try { await db.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [nowIso(nowMs), hash]); } catch (err) { /* ignore */ }
    }
    return { user: publicUser(row), session: { tokenHash: hash, expiresAt: row.expires_at } };
  }

  async function requireSession(req) {
    const session = await getSessionUser(req);
    if (!session) throw new AuthError(401, 'unauthorized', 'authentication required');
    return session;
  }

  function publicConfig() {
    return { authEnabled: enabled, provider: 'google' };
  }

  function sendRedirect(res, status, location, cookies) {
    const headers = {
      Location: location,
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8'
    };
    if (Array.isArray(cookies) && cookies.length) headers['Set-Cookie'] = cookies;
    res.writeHead(status, headers);
    res.end();
  }

  async function startGoogle(req, res, url, sendJson) {
    if (!enabled) {
      return sendJson(req, res, 503, { error: 'auth_not_configured' });
    }
    await cleanupExpired();
    const returnTo = validateReturnTo(url.searchParams.get('next'));
    const pkce = createPkcePair();
    const state = base64Url(crypto.randomBytes(32));
    const nonce = base64Url(crypto.randomBytes(32));
    const txnId = newId();
    const nowMs = now();
    await db.run(
      'INSERT INTO oauth_transactions (id, state_hash, pkce_verifier, nonce_hash, return_to, created_at, expires_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        txnId,
        sha256Hex(state),
        pkce.verifier,
        sha256Hex(nonce),
        returnTo,
        nowIso(nowMs),
        nowIso(nowMs + OAUTH_MAX_AGE_SEC * 1000)
      ]
    );
    const authorize = new URL(google.authorizeUrl);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', clientId);
    authorize.searchParams.set('redirect_uri', redirectUri);
    authorize.searchParams.set('scope', 'openid email profile');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('nonce', nonce);
    authorize.searchParams.set('code_challenge', pkce.challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    authorize.searchParams.set('prompt', 'select_account');
    sendRedirect(res, 302, authorize.toString(), [oauthCookie(txnId, OAUTH_MAX_AGE_SEC)]);
  }

  async function googleCallback(req, res, url, sendJson) {
    if (!enabled) {
      return sendJson(req, res, 503, { error: 'auth_not_configured' });
    }
    await cleanupExpired();
    const cookies = parseCookies(req.headers && req.headers.cookie);
    const txnId = cookies[OAUTH_COOKIE];
    const clearOauth = clearOauthCookie();
    if (!txnId) {
      return sendRedirect(res, 303, appendAuthQuery('/', { auth: 'error', error: 'invalid_state' }), [clearOauth]);
    }
    let txn = null;
    try {
      txn = await db.get('SELECT * FROM oauth_transactions WHERE id = ?', [txnId]);
      if (txn) await db.run('DELETE FROM oauth_transactions WHERE id = ?', [txnId]);
    } catch (err) {
      txn = null;
    }
    if (!txn) {
      return sendRedirect(res, 303, appendAuthQuery('/', { auth: 'error', error: 'invalid_state' }), [clearOauth]);
    }
    const returnTo = validateReturnTo(txn.return_to);
    const nowMs = now();
    if (!txn.expires_at || Date.parse(txn.expires_at) <= nowMs) {
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: 'expired_state' }), [clearOauth]);
    }
    const oauthError = url.searchParams.get('error');
    if (oauthError) {
      const code = String(oauthError).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 48) || 'access_denied';
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: code }), [clearOauth]);
    }
    const state = url.searchParams.get('state') || '';
    if (!state || !safeEqual(sha256Hex(state), txn.state_hash)) {
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: 'invalid_state' }), [clearOauth]);
    }
    const code = url.searchParams.get('code') || '';
    if (!code) {
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: 'invalid_request' }), [clearOauth]);
    }

    let tokenRes;
    try {
      const form = new URLSearchParams();
      form.set('grant_type', 'authorization_code');
      form.set('code', code);
      form.set('client_id', clientId);
      form.set('client_secret', clientSecret);
      form.set('redirect_uri', redirectUri);
      form.set('code_verifier', txn.pkce_verifier);
      tokenRes = await fetchWithTimeout(fetchImpl, google.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: form.toString()
      }, timeoutMs);
    } catch (err) {
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: 'network_error' }), [clearOauth]);
    }
    let tokenData = null;
    try { tokenData = await tokenRes.json(); } catch (err) { tokenData = null; }
    if (!tokenRes || !tokenRes.ok || !tokenData || typeof tokenData.id_token !== 'string') {
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: 'token_exchange_failed' }), [clearOauth]);
    }

    let claims;
    try {
      claims = await verifyGoogleIdToken(tokenData.id_token, {
        jwksUrl: google.jwksUrl,
        fetchImpl,
        timeoutMs,
        clientId,
        nonceHash: txn.nonce_hash,
        nowMs,
        issuers: google.issuers,
        jwksCache
      });
    } catch (err) {
      const errCode = err && err.code ? String(err.code) : 'invalid_token';
      return sendRedirect(res, 303, appendAuthQuery(returnTo, { auth: 'error', error: errCode }), [clearOauth]);
    }

    const sub = String(claims.sub);
    const email = typeof claims.email === 'string' ? claims.email.trim().slice(0, 320) || null : null;
    const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
    const displayName = (typeof claims.name === 'string' && claims.name.trim())
      ? claims.name.trim().slice(0, 120)
      : (email ? email.split('@')[0].slice(0, 120) : null);
    const avatarUrl = typeof claims.picture === 'string' ? claims.picture.trim().slice(0, 512) || null : null;
    const locale = normalizeLocale(claims.locale);
    const stamp = nowIso(nowMs);
    let userRow = await db.get('SELECT * FROM users WHERE google_sub = ?', [sub]);
    let userId;
    if (userRow) {
      userId = userRow.id;
      await db.run(
        'UPDATE users SET email = ?, email_verified = ?, display_name = ?, avatar_url = ?, ' +
        'locale = COALESCE(locale, ?), updated_at = ? WHERE id = ?',
        [email, emailVerified ? 1 : 0, displayName || userRow.display_name, avatarUrl || userRow.avatar_url, locale, stamp, userId]
      );
    } else {
      userId = newId();
      await db.run(
        'INSERT INTO users (id, google_sub, email, email_verified, display_name, avatar_url, locale, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, sub, email, emailVerified ? 1 : 0, displayName, avatarUrl, locale, stamp, stamp]
      );
    }

    const sessionToken = base64Url(crypto.randomBytes(32));
    const tokenHash = sha256Hex(sessionToken);
    const expiresAt = nowIso(nowMs + SESSION_MAX_AGE_SEC * 1000);
    await db.run(
      'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)',
      [tokenHash, userId, stamp, stamp, expiresAt]
    );

    const sessionCookieHeader = sessionCookie(sessionToken, SESSION_MAX_AGE_SEC);
    const destination = appendAuthQuery(returnTo, { auth: 'callback' });
    sendRedirect(res, 303, destination, [sessionCookieHeader, clearOauth]);
  }

  async function logout(req) {
    const cookies = parseCookies(req && req.headers && req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (token) {
      try { await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256Hex(token)]); } catch (err) { /* ignore */ }
    }
    return { setCookie: clearSessionCookie() };
  }

  async function deleteAccount(req, body) {
    const session = await requireSession(req);
    if (!body || body.confirm !== true) {
      throw new AuthError(400, 'confirmation_required', 'body.confirm must be true', ['body.confirm must be true']);
    }
    const userId = session.user.id;
    // Delete account-linked suggestions explicitly: the FK is ON DELETE SET NULL,
    // which would otherwise retain the free-text suggestion after erasure.
    // Deleting the user cascades sessions/daily_results/runs/settings/presets/
    // tournaments (see src/migrations/001_init.sql).
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM question_suggestions WHERE user_id = ?', [userId]);
      await tx.run('DELETE FROM users WHERE id = ?', [userId]);
    });
    return { ok: true, setCookie: clearSessionCookie() };
  }

  async function exportData(req) {
    const session = await requireSession(req);
    const userId = session.user.id;
    const parse = (raw, fallback) => {
      if (raw == null) return fallback;
      try { const v = JSON.parse(raw); return v == null ? fallback : v; } catch (err) { return fallback; }
    };
    const settingsRow = await db.get('SELECT lang, mix, client_updated_at FROM user_settings WHERE user_id = ?', [userId]);
    const dailyRows = await db.all(
      'SELECT date, preset, score, max_score, marks_json, items_json, answers_json, fun, repair_json, client_updated_at, updated_at ' +
      'FROM daily_results WHERE user_id = ? ORDER BY date DESC',
      [userId]
    );
    const runRows = await db.all(
      'SELECT client_id, date, mode, preset, score, max_score, fun, client_updated_at, created_at ' +
      'FROM runs WHERE user_id = ? ORDER BY date DESC, created_at DESC',
      [userId]
    );
    const presetRows = await db.all(
      'SELECT id, slug, name_en, name_es, categories_json, config_json, created_at, updated_at ' +
      'FROM user_presets WHERE user_id = ? ORDER BY updated_at DESC',
      [userId]
    );
    const tournamentRows = await db.all(
      'SELECT id, name_en, name_es, preset_id, category, days, start_date, config_json, created_at, updated_at ' +
      'FROM tournaments WHERE user_id = ? ORDER BY updated_at DESC',
      [userId]
    );
    const suggestionRows = await db.all(
      'SELECT id, prompt_id, suggestion, lang, status, created_at FROM question_suggestions WHERE user_id = ? ORDER BY id DESC',
      [userId]
    );

    return {
      ok: true,
      exportedAt: nowIso(now()),
      user: session.user,
      settings: settingsRow ? {
        lang: settingsRow.lang,
        mix: settingsRow.mix,
        clientUpdatedAt: settingsRow.client_updated_at
      } : null,
      dailyResults: dailyRows.map((r) => ({
        date: r.date,
        preset: r.preset,
        score: r.score,
        maxScore: r.max_score,
        marks: parse(r.marks_json, []),
        items: parse(r.items_json, []),
        answers: parse(r.answers_json, []),
        fun: r.fun == null ? null : !!r.fun,
        repair: parse(r.repair_json, null),
        clientUpdatedAt: r.client_updated_at,
        updatedAt: r.updated_at
      })),
      runs: runRows.map((r) => ({
        clientId: r.client_id,
        date: r.date,
        mode: r.mode,
        preset: r.preset,
        score: r.score,
        maxScore: r.max_score,
        fun: r.fun == null ? null : !!r.fun,
        clientUpdatedAt: r.client_updated_at,
        createdAt: r.created_at
      })),
      presets: presetRows.map((r) => Object.assign({
        id: r.id,
        slug: r.slug,
        name: { en: r.name_en, es: r.name_es },
        categories: parse(r.categories_json, ['*'])
      }, parse(r.config_json, {}), { updatedAt: r.updated_at })),
      tournaments: tournamentRows.map((r) => Object.assign({
        id: r.id,
        name: { en: r.name_en, es: r.name_es },
        presetId: r.preset_id,
        category: r.category,
        days: r.days,
        startDate: r.start_date || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }, parse(r.config_json, {}))),
      suggestions: suggestionRows.map((r) => ({
        id: r.id,
        promptId: r.prompt_id,
        text: r.suggestion,
        lang: r.lang,
        status: r.status,
        createdAt: r.created_at
      }))
    };
  }

  return {
    enabled,
    publicConfig,
    getSessionUser,
    requireSession,
    startGoogle,
    googleCallback,
    logout,
    deleteAccount,
    exportData,
    cleanupExpired,
    // exported for tests/diagnostics
    redirectUri,
    cookieSecure
  };
}

module.exports = {
  createAuthService,
  verifyGoogleIdToken,
  parseCookies,
  buildCookie,
  clearCookie,
  validateReturnTo,
  appendAuthQuery,
  createPkcePair,
  AuthError,
  SESSION_COOKIE,
  OAUTH_COOKIE,
  SESSION_MAX_AGE_SEC,
  OAUTH_MAX_AGE_SEC
};
