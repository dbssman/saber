/* Node integration/unit tests for the custom backend:
   - PostgreSQL schema/migrations (pg-mem in tests)
   - Google OIDC ID-token verification (signature, iss, aud, exp, nonce, sub)
   - OAuth login flow, HttpOnly cookies, sessions, logout, account deletion, export
   - sync merge rules (settings, daily scores, runs, presets, tournaments), validation
   - suggestions persistence (guest + session user) and rate limiting
   - group rooms and finished match scores persisting across server restarts
   Run: node tests/backend.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const { createSaberServer } = require(path.join(ROOT, 'src', 'server.js'));
const { openDatabase, sha256Hex, nowIso } = require(path.join(ROOT, 'src', 'db.js'));
const { verifyGoogleIdToken, validateReturnTo, SESSION_COOKIE, OAUTH_COOKIE } = require(path.join(ROOT, 'src', 'auth.js'));
const { validateSyncPayload } = require(path.join(ROOT, 'src', 'sync.js'));
const D = require(path.join(ROOT, 'public', 'questions.js'));

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

function makeJwt(claims, privateKey, kid) {
  const header = { alg: 'RS256', typ: 'JWT', kid: kid || 'test-key' };
  const signingInput = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(claims));
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
  return signingInput + '.' + signature;
}

/* ---------------- mock Google OIDC server ---------------- */

async function startGoogleMock() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = Object.assign(publicKey.export({ format: 'jwk' }), { kid: 'test-key', alg: 'RS256', use: 'sig' });
  const state = {
    nonce: '',
    overrides: {},
    tokenStatus: 200,
    tokenCalls: [],
    jwksCalls: 0,
    jwksKeys: [jwk]
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'GET' && req.url === '/jwks') {
        state.jwksCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' });
        res.end(JSON.stringify({ keys: state.jwksKeys }));
        return;
      }
      if (req.method === 'POST' && req.url === '/token') {
        const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        state.tokenCalls.push(params);
        if (state.tokenStatus !== 200) {
          res.writeHead(state.tokenStatus, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const claims = Object.assign({
          iss: 'https://accounts.google.com',
          aud: 'client-1',
          sub: 'sub-ada',
          email: 'ada@example.com',
          email_verified: true,
          name: 'Ada Lovelace',
          picture: 'https://lh3.googleusercontent.com/a/ada',
          locale: 'en-GB',
          iat: nowSec,
          exp: nowSec + 3600,
          nonce: state.nonce
        }, state.overrides);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id_token: makeJwt(claims, privateKey, jwk.kid) }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    url,
    state,
    google: {
      authorizeUrl: url + '/authorize',
      tokenUrl: url + '/token',
      jwksUrl: url + '/jwks',
      issuers: ['https://accounts.google.com', 'accounts.google.com']
    },
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

/* ---------------- server helpers ---------------- */

async function withServer(options, fn) {
  const opts = Object.assign({ env: { NODE_ENV: 'test' } }, options || {});
  const created = createSaberServer(Object.assign({ logger: silentLogger }, opts));
  await new Promise((resolve) => created.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + created.server.address().port;
  const ctx = Object.assign({ base, call: (method, p, init) => call(base, method, p, init) }, created);
  try {
    return await fn(ctx);
  } finally {
    await new Promise((resolve) => created.server.close(resolve));
  }
}

async function call(base, method, p, init) {
  const opts = Object.assign({ method, redirect: 'manual' }, init || {});
  const res = await fetch(base + p, opts);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (err) { json = null; }
  return { status: res.status, headers: res.headers, text, json, setCookies: res.headers.getSetCookie() };
}

function cookiePair(setCookies, name) {
  const entry = (setCookies || []).find((c) => c.startsWith(name + '='));
  return entry ? entry.split(';')[0] : '';
}

function cookieHeader(setCookies, name) {
  return (setCookies || []).find((c) => c.startsWith(name + '=')) || '';
}

async function beginLogin(ctx, mock, next) {
  const qs = next == null ? '' : ('?next=' + encodeURIComponent(next));
  const res = await ctx.call('GET', '/api/auth/google/start' + qs);
  assert.strictEqual(res.status, 302, 'start redirects to Google: ' + res.text);
  const location = new URL(res.headers.get('location'));
  const oauthHeader = cookieHeader(res.setCookies, OAUTH_COOKIE);
  assert.ok(oauthHeader, 'oauth transaction cookie set');
  assert.strictEqual(oauthHeader.includes('HttpOnly'), true);
  assert.strictEqual(oauthHeader.includes('SameSite=Lax'), true);
  assert.strictEqual(oauthHeader.includes('Path=/api/auth'), true);
  const oauthPair = cookiePair(res.setCookies, OAUTH_COOKIE);
  mock.state.nonce = location.searchParams.get('nonce');
  return {
    response: res,
    location,
    state: location.searchParams.get('state'),
    nonce: location.searchParams.get('nonce'),
    oauthPair,
    oauthHeader
  };
}

async function login(ctx, mock, opts) {
  const o = opts || {};
  const started = await beginLogin(ctx, mock, o.next);
  const pathq = '/api/auth/google/callback?code=' + encodeURIComponent(o.code || 'auth-code') +
    '&state=' + encodeURIComponent(o.state != null ? o.state : started.state);
  const cb = await ctx.call('GET', pathq, { headers: { Cookie: started.oauthPair } });
  const sessionHeader = cookieHeader(cb.setCookies, SESSION_COOKIE);
  const sessionPair = cookiePair(cb.setCookies, SESSION_COOKIE);
  return { started, callback: cb, sessionHeader, sessionPair, location: cb.headers.get('location') };
}

function authHeaders(sessionPair, extra) {
  return Object.assign({ Cookie: sessionPair }, extra || {});
}

function findItem(kind, id) {
  const bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
  return bank.find((x) => x.id === id);
}

function goodAnswerFor(kind, item) {
  if (kind === 'mc') return { raw: item.correct };
  if (kind === 'mag') return { raw: item.answer };
  const a = item.answers.find((x) => x.tier === 2) || item.answers[0];
  return { raw: a.en };
}

/* ---------------- 1. schema + migrations ---------------- */

async function checkSchema() {
  const migrationPath = path.join(ROOT, 'src', 'migrations', '001_init.sql');
  assert.ok(fs.existsSync(migrationPath), 'initial migration exists');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const compact = sql.replace(/\s+/g, ' ').toLowerCase();
  for (const table of [
    'users', 'sessions', 'oauth_transactions', 'daily_results', 'runs', 'user_settings',
    'question_suggestions', 'user_presets', 'tournaments', 'groups', 'group_matches'
  ]) {
    assert.ok(new RegExp('create table if not exists ' + table + '\\b', 'i').test(sql), 'table ' + table);
  }
  for (const needle of [
    'google_sub text not null unique',
    'token_hash text primary key',
    'state_hash text not null unique',
    'primary key (user_id, date)',
    'primary key (user_id, client_id)',
    'fun integer check (fun is null or fun in (0, 1))',
    "mode text not null check (mode in ('daily', 'practice', 'blitz', 'archive', 'challenge', 'turn', 'golden', 'grid', 'tournament'))",
    'unique (user_id, slug)',
    'days integer not null check (days between 1 and 14)',
    'session_id text not null unique',
    'expires_at text not null'
  ]) {
    assert.ok(compact.includes(needle), 'migration contains: ' + needle);
  }
  const legacyProviderName = ['super', 'base'].join('');
  assert.ok(!new RegExp('auth\\.users|row level security|' + legacyProviderName, 'i').test(sql), 'no legacy provider schema references');

  const schemaCheckName = 'schema-check-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const db1 = openDatabase({ path: schemaCheckName });
  try {
    await db1.ready;
    const tables = (await db1.all("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name")).map((r) => r.table_name);
    for (const table of ['users', 'sessions', 'groups', 'group_matches', 'daily_results', 'runs', 'user_presets', 'tournaments']) {
      assert.ok(tables.includes(table), 'table created: ' + table);
    }
    const versions = await db1.all('SELECT version, name FROM schema_migrations ORDER BY version');
    const migrationFiles = fs.readdirSync(path.join(ROOT, 'src', 'migrations')).filter((name) => /^\d+_.+\.sql$/.test(name));
    assert.strictEqual(versions.length, migrationFiles.length, 'all migrations applied');
    assert.strictEqual(versions[0].version, 1);
    await db1.close();
    const db2 = openDatabase({ path: schemaCheckName });
    await db2.ready;
    const versions2 = await db2.all('SELECT version FROM schema_migrations');
    assert.strictEqual(versions2.length, migrationFiles.length, 'migrations are idempotent');
    await db2.close();
  } finally {
    if (db1) { try { await db1.close(); } catch (err) { /* ignore */ } }
  }
  console.log('ok schema: PostgreSQL migrations create all custom backend tables and are idempotent');
}

/* ---------------- 2. ID-token verifier + redirect validation ---------------- */

async function checkIdTokenVerifier() {
  const kp1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kp2 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = Object.assign(kp1.publicKey.export({ format: 'jwk' }), { kid: 'test-key', alg: 'RS256', use: 'sig' });
  const nowMs = 1700000000000;
  const nowSec = Math.floor(nowMs / 1000);
  const nonce = 'nonce-123';
  const baseClaims = {
    iss: 'https://accounts.google.com',
    aud: 'client-1',
    sub: 'sub-1',
    email: 'ada@example.com',
    email_verified: true,
    name: 'Ada',
    nonce,
    iat: nowSec,
    exp: nowSec + 3600
  };
  const baseOpts = {
    jwks: [jwk],
    clientId: 'client-1',
    nonceHash: sha256Hex(nonce),
    nowMs,
    issuers: ['https://accounts.google.com']
  };
  const valid = makeJwt(baseClaims, kp1.privateKey, 'test-key');
  const claims = await verifyGoogleIdToken(valid, baseOpts);
  assert.strictEqual(claims.sub, 'sub-1');

  async function rejects(token, code, opts) {
    await assert.rejects(
      () => verifyGoogleIdToken(token, Object.assign({}, baseOpts, opts || {})),
      (err) => err && err.code === code
    );
  }
  await rejects(makeJwt(baseClaims, kp2.privateKey, 'test-key'), 'invalid_signature');
  await rejects(makeJwt(baseClaims, kp1.privateKey, 'other-kid'), 'invalid_signature');
  await rejects(makeJwt(Object.assign({}, baseClaims, { iss: 'https://evil.example' }), kp1.privateKey, 'test-key'), 'invalid_issuer');
  await rejects(makeJwt(Object.assign({}, baseClaims, { aud: 'other-client' }), kp1.privateKey, 'test-key'), 'invalid_audience');
  await rejects(makeJwt(Object.assign({}, baseClaims, { exp: nowSec - 1 }), kp1.privateKey, 'test-key'), 'token_expired');
  await rejects(makeJwt(Object.assign({}, baseClaims, { nonce: 'other-nonce' }), kp1.privateKey, 'test-key'), 'invalid_nonce');
  await rejects(makeJwt(Object.assign({}, baseClaims, { sub: '' }), kp1.privateKey, 'test-key'), 'invalid_token');
  await assert.rejects(() => verifyGoogleIdToken('not-a-jwt', baseOpts), (err) => err.code === 'invalid_token');
  const hsHeader = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify(baseClaims)) + '.x';
  await assert.rejects(() => verifyGoogleIdToken(hsHeader, baseOpts), (err) => err.code === 'invalid_token');

  // Array audience containing our client id is accepted (Google multi-aud).
  const multiAud = await verifyGoogleIdToken(makeJwt(Object.assign({}, baseClaims, { aud: ['client-1', 'other'] }), kp1.privateKey, 'test-key'), baseOpts);
  assert.strictEqual(multiAud.sub, 'sub-1');

  assert.strictEqual(validateReturnTo('/'), '/');
  assert.strictEqual(validateReturnTo('/?lang=es#x'), '/?lang=es#x');
  assert.strictEqual(validateReturnTo('//evil.example/x'), '/');
  assert.strictEqual(validateReturnTo('https://evil.example/x'), '/');
  assert.strictEqual(validateReturnTo('/\\evil'), '/');
  assert.strictEqual(validateReturnTo('/a\nb'), '/');
  assert.strictEqual(validateReturnTo(null), '/');
  console.log('ok ID token verifier: RS256/iss/aud/exp/nonce/sub checks + open-redirect validation');
}

/* ---------------- 3. OAuth flow + sessions + account ---------------- */

async function checkOAuthFlow() {
  const mock = await startGoogleMock();
  try {
    await withServer({
      env: {
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'client-1',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        SITE_URL: 'https://saber.example'
      },
      google: mock.google
    }, async (ctx) => {
      const cfg = await ctx.call('GET', '/api/config');
      assert.deepStrictEqual(cfg.json, { ok: true, authEnabled: true, provider: 'google', consent: { version: '1.0', analytics: false, ads: false } });
      const health = await ctx.call('GET', '/api/health');
      assert.strictEqual(health.json.features.auth, true);
      assert.strictEqual(health.json.features.sync, true);

      const anonMe = await ctx.call('GET', '/api/auth/me');
      assert.strictEqual(anonMe.status, 200);
      assert.deepStrictEqual(anonMe.json, { authenticated: false, user: null });

      // Start: URL params, cookie flags, transaction storage, PKCE challenge.
      const started = await beginLogin(ctx, mock, '/?lang=es');
      assert.strictEqual(started.location.origin + started.location.pathname, mock.google.authorizeUrl);
      const q = started.location.searchParams;
      assert.strictEqual(q.get('response_type'), 'code');
      assert.strictEqual(q.get('client_id'), 'client-1');
      assert.strictEqual(q.get('redirect_uri'), 'https://saber.example/api/auth/google/callback');
      assert.strictEqual(q.get('scope'), 'openid email profile');
      assert.ok(q.get('state') && q.get('nonce'));
      assert.strictEqual(q.get('code_challenge_method'), 'S256');
      assert.strictEqual(q.get('prompt'), 'select_account');
      assert.strictEqual(q.get('access_type'), null, 'never requests offline Google access');
      assert.strictEqual(started.oauthHeader.includes('Secure'), true, 'Secure cookie on HTTPS origin');
      assert.strictEqual(started.oauthHeader.includes('Max-Age=600'), true);

      const txnId = cookiePair(started.response.setCookies, OAUTH_COOKIE).split('=')[1];
      const txn = await ctx.db.get('SELECT * FROM oauth_transactions WHERE id = ?', [txnId]);
      assert.ok(txn, 'oauth transaction stored');
      assert.strictEqual(txn.state_hash, sha256Hex(started.state), 'state stored hashed');
      assert.strictEqual(txn.nonce_hash, sha256Hex(started.nonce), 'nonce stored hashed');
      assert.strictEqual(txn.return_to, '/?lang=es');
      const expectedChallenge = b64url(crypto.createHash('sha256').update(txn.pkce_verifier).digest());
      assert.strictEqual(q.get('code_challenge'), expectedChallenge, 'PKCE S256 challenge matches stored verifier');

      // Callback: server-side code exchange with verifier + secret, session cookie.
      mock.state.overrides = {};
      const cb = await ctx.call('GET', '/api/auth/google/callback?code=auth-code&state=' + encodeURIComponent(started.state), {
        headers: { Cookie: started.oauthPair }
      });
      assert.strictEqual(cb.status, 303);
      assert.strictEqual(cb.headers.get('location'), '/?lang=es&auth=callback');
      assert.strictEqual(mock.state.tokenCalls.length, 1);
      const tokenForm = mock.state.tokenCalls[0];
      assert.strictEqual(tokenForm.get('grant_type'), 'authorization_code');
      assert.strictEqual(tokenForm.get('code'), 'auth-code');
      assert.strictEqual(tokenForm.get('client_id'), 'client-1');
      assert.strictEqual(tokenForm.get('client_secret'), 'client-secret');
      assert.strictEqual(tokenForm.get('redirect_uri'), 'https://saber.example/api/auth/google/callback');
      assert.strictEqual(tokenForm.get('code_verifier'), txn.pkce_verifier);
      const sessionHeader = cookieHeader(cb.setCookies, SESSION_COOKIE);
      assert.ok(sessionHeader, 'session cookie set');
      for (const flag of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=2592000', 'Secure']) {
        assert.ok(sessionHeader.includes(flag), 'session cookie includes ' + flag);
      }
      const clearOauth = cookieHeader(cb.setCookies, OAUTH_COOKIE);
      assert.ok(clearOauth.includes('Max-Age=0'), 'oauth cookie cleared');
      const sessionPair = cookiePair(cb.setCookies, SESSION_COOKIE);
      const rawToken = sessionPair.slice((SESSION_COOKIE + '=').length);
      assert.ok(rawToken.length >= 40, 'opaque session token');
      const sessionRow = await ctx.db.get('SELECT * FROM sessions WHERE token_hash = ?', [sha256Hex(rawToken)]);
      assert.ok(sessionRow, 'session stored by token hash');
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?', [rawToken])).n, 0, 'raw token never stored');
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM oauth_transactions WHERE id = ?', [txnId])).n, 0, 'oauth transaction single-use');
      const userRow = await ctx.db.get('SELECT * FROM users WHERE google_sub = ?', ['sub-ada']);
      assert.ok(userRow, 'user keyed by Google sub');
      assert.strictEqual(userRow.email, 'ada@example.com');
      assert.strictEqual(userRow.email_verified, 1);
      assert.strictEqual(userRow.display_name, 'Ada Lovelace');
      assert.strictEqual(userRow.avatar_url, 'https://lh3.googleusercontent.com/a/ada');
      assert.strictEqual(userRow.locale, 'en');
      const expiresMs = Date.parse(sessionRow.expires_at);
      assert.ok(expiresMs > Date.now() + 29 * 24 * 3600 * 1000, 'session expires ~30 days out');

      // /api/auth/me with cookie.
      const me = await ctx.call('GET', '/api/auth/me', { headers: authHeaders(sessionPair) });
      assert.strictEqual(me.status, 200);
      assert.strictEqual(me.json.authenticated, true);
      assert.strictEqual(me.json.user.id, userRow.id);
      assert.strictEqual(me.json.user.displayName, 'Ada Lovelace');
      assert.strictEqual(me.json.user.email, 'ada@example.com');
      assert.strictEqual(me.json.user.locale, 'en');
      assert.strictEqual(me.json.user.googleSub, undefined, 'internal sub not exposed');

      // Replayed callback is rejected (transaction already consumed).
      const replay = await ctx.call('GET', '/api/auth/google/callback?code=auth-code&state=' + encodeURIComponent(started.state), {
        headers: { Cookie: started.oauthPair }
      });
      assert.strictEqual(replay.status, 303);
      assert.ok(replay.headers.get('location').includes('auth=error') && replay.headers.get('location').includes('invalid_state'));
      assert.strictEqual(cookieHeader(replay.setCookies, SESSION_COOKIE), '');

      // Suggestions: signed-in attaches user_id, guest stores NULL.
      const sugUser = await ctx.call('POST', '/api/suggestions', {
        headers: authHeaders(sessionPair, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ promptId: 'rar-01', text: 'Okapi', lang: 'en' })
      });
      assert.strictEqual(sugUser.status, 201);
      assert.strictEqual(sugUser.json.stored, true);
      const row = await ctx.db.get('SELECT * FROM question_suggestions WHERE id = ?', [sugUser.json.id]);
      assert.strictEqual(row.user_id, userRow.id);
      assert.strictEqual(row.status, 'pending');
      const sugGuest = await ctx.call('POST', '/api/suggestions', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'rar-01', text: 'Saiga', lang: 'es' })
      });
      assert.strictEqual(sugGuest.status, 201);
      assert.strictEqual((await ctx.db.get('SELECT user_id FROM question_suggestions WHERE id = ?', [sugGuest.json.id])).user_id, null);
      const badSessionSug = await ctx.call('POST', '/api/suggestions', {
        headers: { Cookie: SESSION_COOKIE + '=bogus', 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptId: 'rar-01', text: 'Saiga', lang: 'en' })
      });
      assert.strictEqual(badSessionSug.status, 401);
      assert.strictEqual(badSessionSug.json.error, 'invalid_session');

      // Sync data created before account deletion/export.
      const syncRes = await ctx.call('POST', '/api/sync', {
        headers: authHeaders(sessionPair, { 'Content-Type': 'application/json', Origin: 'https://saber.example' }),
        body: JSON.stringify({
          settings: { lang: 'es', mix: 'classic', clientUpdatedAt: '2026-12-30T10:00:00.000Z' },
          dailyResults: [{
            date: '2026-12-30', preset: 'classic', score: 30, maxScore: 40,
            marks: ['x'], items: [], answers: [], fun: true, repair: null,
            clientUpdatedAt: '2026-12-30T10:00:00.000Z'
          }],
          runs: [{
            clientId: 'run-1', date: '2026-12-30', mode: 'daily', preset: 'classic',
            score: 30, maxScore: 40, fun: null, clientUpdatedAt: '2026-12-30T10:00:00.000Z'
          }]
        })
      });
      assert.strictEqual(syncRes.status, 200);
      const exportRes = await ctx.call('GET', '/api/auth/export', { headers: authHeaders(sessionPair) });
      assert.strictEqual(exportRes.status, 200);
      assert.strictEqual(exportRes.json.user.id, userRow.id);
      assert.strictEqual(exportRes.json.settings.lang, 'es');
      assert.strictEqual(exportRes.json.dailyResults.length, 1);
      assert.strictEqual(exportRes.json.runs.length, 1);
      assert.ok(exportRes.json.suggestions.some((s) => s.text === 'Okapi'));
      assert.strictEqual((await ctx.call('GET', '/api/auth/export')).status, 401);

      // Logout: origin check, session revoked, cookie cleared.
      const evilLogout = await ctx.call('POST', '/api/auth/logout', {
        headers: authHeaders(sessionPair, { Origin: 'https://evil.example' })
      });
      assert.strictEqual(evilLogout.status, 403);
      assert.strictEqual(evilLogout.json.error, 'forbidden_origin');
      const logout = await ctx.call('POST', '/api/auth/logout', {
        headers: authHeaders(sessionPair, { Origin: 'https://saber.example' })
      });
      assert.strictEqual(logout.status, 204);
      assert.ok(cookieHeader(logout.setCookies, SESSION_COOKIE).includes('Max-Age=0'));
      assert.strictEqual((await ctx.call('GET', '/api/auth/me', { headers: authHeaders(sessionPair) })).json.authenticated, false);

      // Second login (same sub) updates profile and keeps same user id.
      mock.state.overrides = { name: 'Ada Byron', email: 'ada.byron@example.com' };
      const second = await login(ctx, mock, { next: '/play' });
      assert.strictEqual(second.callback.status, 303);
      assert.strictEqual(second.location, '/play?auth=callback');
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM users WHERE google_sub = ?', ['sub-ada'])).n, 1, 'same Google sub maps to one user');
      const me2 = await ctx.call('GET', '/api/auth/me', { headers: authHeaders(second.sessionPair) });
      assert.strictEqual(me2.json.user.id, userRow.id);
      assert.strictEqual(me2.json.user.displayName, 'Ada Byron');

      // Account deletion requires confirmation, cascades data, nulls suggestions.
      const badDelete = await ctx.call('DELETE', '/api/auth/account', {
        headers: authHeaders(second.sessionPair, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ confirm: false })
      });
      assert.strictEqual(badDelete.status, 400);
      assert.strictEqual(badDelete.json.error, 'confirmation_required');
      const del = await ctx.call('DELETE', '/api/auth/account', {
        headers: authHeaders(second.sessionPair, { 'Content-Type': 'application/json', Origin: 'https://saber.example' }),
        body: JSON.stringify({ confirm: true })
      });
      assert.strictEqual(del.status, 204);
      assert.ok(cookieHeader(del.setCookies, SESSION_COOKIE).includes('Max-Age=0'));
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM users WHERE id = ?', [userRow.id])).n, 0);
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', [userRow.id])).n, 0);
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM daily_results WHERE user_id = ?', [userRow.id])).n, 0);
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM runs WHERE user_id = ?', [userRow.id])).n, 0);
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM question_suggestions WHERE id = ?', [sugUser.json.id])).n, 0, 'account-linked suggestion deleted on account deletion');
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM question_suggestions WHERE id = ?', [sugGuest.json.id])).n, 1, 'guest suggestion not linked to the deleted account is kept until retention cleanup');
      assert.strictEqual((await ctx.call('GET', '/api/auth/me', { headers: authHeaders(second.sessionPair) })).json.authenticated, false);
    });
    console.log('ok OAuth/session flow: PKCE+state+nonce, secure cookies, me, suggestions, export, logout, account delete');
  } finally {
    await mock.close();
  }
}

/* ---------------- 4. auth security negatives + disabled mode ---------------- */

async function checkAuthSecurity() {
  const mock = await startGoogleMock();
  try {
    await withServer({
      env: {
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'client-1',
        GOOGLE_CLIENT_SECRET: 'client-secret'
      },
      google: mock.google
    }, async (ctx) => {
      // Missing oauth cookie.
      const noCookie = await ctx.call('GET', '/api/auth/google/callback?code=x&state=y');
      assert.strictEqual(noCookie.status, 303);
      assert.ok(noCookie.headers.get('location').includes('auth=error'));
      assert.ok(noCookie.headers.get('location').includes('invalid_state'));

      // State mismatch consumes transaction.
      const s1 = await beginLogin(ctx, mock, '/');
      const badState = await ctx.call('GET', '/api/auth/google/callback?code=x&state=wrong', { headers: { Cookie: s1.oauthPair } });
      assert.ok(badState.headers.get('location').includes('invalid_state'));
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM oauth_transactions')).n, 0, 'mismatched state transaction deleted');

      // Expired transaction.
      const s2 = await beginLogin(ctx, mock, '/');
      const txn2 = cookiePair(s2.response.setCookies, OAUTH_COOKIE).split('=')[1];
      await ctx.db.run('UPDATE oauth_transactions SET expires_at = ? WHERE id = ?', [nowIso(Date.now() - 1000), txn2]);
      const expired = await ctx.call('GET', '/api/auth/google/callback?code=x&state=' + encodeURIComponent(s2.state), { headers: { Cookie: s2.oauthPair } });
      assert.ok(expired.headers.get('location').includes('auth=error'));
      assert.ok(/invalid_state|expired_state/.test(expired.headers.get('location')), 'expired transaction rejected: ' + expired.headers.get('location'));

      // Provider error callback.
      const s3 = await beginLogin(ctx, mock, '/?lang=es');
      const provErr = await ctx.call('GET', '/api/auth/google/callback?error=access_denied&state=' + encodeURIComponent(s3.state), { headers: { Cookie: s3.oauthPair } });
      assert.strictEqual(provErr.status, 303);
      assert.strictEqual(provErr.headers.get('location'), '/?lang=es&auth=error&error=access_denied');

      // Token endpoint failure.
      const s4 = await beginLogin(ctx, mock, '/');
      mock.state.tokenStatus = 400;
      const tokFail = await ctx.call('GET', '/api/auth/google/callback?code=x&state=' + encodeURIComponent(s4.state), { headers: { Cookie: s4.oauthPair } });
      assert.ok(tokFail.headers.get('location').includes('token_exchange_failed'));
      mock.state.tokenStatus = 200;

      // Claim validation failures redirect with error codes and never create a user.
      const cases = [
        [{ nonce: 'wrong-nonce' }, 'invalid_nonce'],
        [{ aud: 'other-client' }, 'invalid_audience'],
        [{ iss: 'https://evil.example' }, 'invalid_issuer'],
        [{ exp: Math.floor(Date.now() / 1000) - 10 }, 'token_expired']
      ];
      for (const [override, code] of cases) {
        mock.state.overrides = override;
        const started = await beginLogin(ctx, mock, '/');
        const res = await ctx.call('GET', '/api/auth/google/callback?code=x&state=' + encodeURIComponent(started.state), { headers: { Cookie: started.oauthPair } });
        assert.strictEqual(res.status, 303);
        assert.ok(res.headers.get('location').includes('error=' + code), 'expected ' + code + ', got ' + res.headers.get('location'));
        assert.strictEqual(cookieHeader(res.setCookies, SESSION_COOKIE), '', 'no session cookie on ' + code);
      }
      mock.state.overrides = {};
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM users')).n, 0, 'no user created on failed verification');

      // Open redirect next collapses to '/'.
      const s5 = await beginLogin(ctx, mock, '//evil.example/phish');
      assert.strictEqual((await ctx.db.get('SELECT return_to FROM oauth_transactions WHERE id = ?', [cookiePair(s5.response.setCookies, OAUTH_COOKIE).split('=')[1]])).return_to, '/');
      const good = await login(ctx, mock, { next: 'https://evil.example/phish' });
      assert.strictEqual(good.location, '/?auth=callback', 'redirect stays on-site');

      // Origin checks & unauthorized sync.
      const pair = good.sessionPair;
      assert.strictEqual((await ctx.call('GET', '/api/sync')).status, 401);
      assert.strictEqual((await ctx.call('POST', '/api/sync', {
        headers: authHeaders(pair, { 'Content-Type': 'application/json', Origin: 'https://evil.example' }),
        body: JSON.stringify({ settings: { lang: 'en' } })
      })).status, 403);
      assert.strictEqual((await ctx.call('DELETE', '/api/auth/account', {
        headers: authHeaders(pair, { 'Content-Type': 'application/json', Origin: 'https://evil.example' }),
        body: JSON.stringify({ confirm: true })
      })).status, 403);

      // Suggestions rate limit + body limit.
      await withServer({
        env: { NODE_ENV: 'test' },
        suggestionsRateLimit: { windowMs: 60000, max: 3 }
      }, async (limited) => {
        const big = await limited.call('POST', '/api/suggestions', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ promptId: 'rar-01', text: 'x'.repeat(9000), lang: 'en' })
        });
        assert.strictEqual(big.status, 413);
        for (let i = 0; i < 2; i++) {
          const r = await limited.call('POST', '/api/suggestions', {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ promptId: 'rar-01', text: 'Okapi', lang: 'en' })
          });
          assert.strictEqual(r.status, 201);
        }
        const third = await limited.call('POST', '/api/suggestions', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ promptId: 'rar-01', text: 'Okapi', lang: 'en' })
        });
        assert.strictEqual(third.status, 429);
        assert.strictEqual(third.json.error, 'rate_limited');
        assert.ok(Number(third.headers.get('retry-after')) >= 1);
      });
    });

    // Auth disabled mode.
    await withServer({ env: { NODE_ENV: 'test' } }, async (ctx) => {
      assert.deepStrictEqual((await ctx.call('GET', '/api/config')).json, { ok: true, authEnabled: false, provider: 'google', consent: { version: '1.0', analytics: false, ads: false } });
      const start = await ctx.call('GET', '/api/auth/google/start');
      assert.strictEqual(start.status, 503);
      assert.strictEqual(start.json.error, 'auth_not_configured');
      const cb = await ctx.call('GET', '/api/auth/google/callback?code=x&state=y');
      assert.strictEqual(cb.status, 503);
      assert.deepStrictEqual((await ctx.call('GET', '/api/auth/me')).json, { authenticated: false, user: null });
      assert.strictEqual((await ctx.call('POST', '/api/sync')).status, 401);
    });
    console.log('ok auth security: bad state/expiry/nonce/aud/iss/exp/token failures, open redirect, origin, rate limit, disabled mode');
  } finally {
    await mock.close();
  }
}

/* ---------------- 5. sync merge rules + validation ---------------- */

async function checkSync() {
  const mock = await startGoogleMock();
  try {
    await withServer({
      env: {
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'client-1',
        GOOGLE_CLIENT_SECRET: 'client-secret'
      },
      google: mock.google
    }, async (ctx) => {
      const a = await login(ctx, mock, { next: '/' });
      const cookieA = a.sessionPair;
      mock.state.overrides = { sub: 'sub-grace', email: 'grace@example.com', name: 'Grace Hopper' };
      const b = await login(ctx, mock, { next: '/' });
      const cookieB = b.sessionPair;
      mock.state.overrides = {};

      async function postSync(cookie, body, headers) {
        return ctx.call('POST', '/api/sync', {
          headers: authHeaders(cookie, Object.assign({ 'Content-Type': 'application/json' }, headers || {})),
          body: typeof body === 'string' ? body : JSON.stringify(body)
        });
      }
      assert.strictEqual((await postSync(cookieA, {}, { Origin: 'https://evil.example' })).status, 403);
      assert.strictEqual((await postSync(cookieA, 'not json')).status, 400);
      assert.strictEqual((await postSync(cookieA, [])).status, 400);
      const badSettings = await postSync(cookieA, { settings: { lang: 'fr' } });
      assert.strictEqual(badSettings.status, 400);
      assert.strictEqual(badSettings.json.error, 'invalid_payload');
      assert.ok(badSettings.json.details.some((d) => d.includes('settings.lang')));
      const badRun = await postSync(cookieA, { runs: [{ clientId: '', date: 'bad', mode: 'nope', preset: 'classic', score: 99, maxScore: 40 }] });
      assert.strictEqual(badRun.status, 400);
      assert.ok(badRun.json.details.length >= 3);
      const badPreset = await postSync(cookieA, { presets: [{ id: 'custom-x', name: { en: 'X', es: 'X' }, categories: ['nope'], counts: { mc: 4 } }] });
      assert.strictEqual(badPreset.status, 400);
      const tooBig = await postSync(cookieA, { settings: { lang: 'en' }, padding: 'x'.repeat(70 * 1024) });
      assert.strictEqual(tooBig.status, 413);
      assert.strictEqual(tooBig.json.error, 'payload_too_large');
      assert.strictEqual((await ctx.call('GET', '/api/sync')).status, 401);

      // Settings last-writer-wins.
      let res = await postSync(cookieA, { settings: { lang: 'es', mix: 'geo-classic', clientUpdatedAt: '2026-12-30T10:00:00.000Z' } });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.settings.lang, 'es');
      assert.strictEqual(res.json.settings.mix, 'geo-classic');
      res = await postSync(cookieA, { settings: { lang: 'en', clientUpdatedAt: '2026-12-30T09:00:00.000Z' } });
      assert.strictEqual(res.json.settings.lang, 'es', 'older settings ignored');
      res = await postSync(cookieA, { settings: { lang: 'en', clientUpdatedAt: '2026-12-30T11:00:00.000Z' } });
      assert.strictEqual(res.json.settings.lang, 'en', 'newer lang wins');
      assert.strictEqual(res.json.settings.mix, 'geo-classic', 'unspecified field preserved');

      // Daily result merge: higher score, tie latest timestamp, fun latest non-null, repair from winner.
      const daily = (over) => Object.assign({
        date: '2026-12-30', preset: 'classic', score: 30, maxScore: 40,
        marks: ['✅'], items: [{ id: 'x' }], answers: [{ pts: 5 }], fun: null, repair: null,
        clientUpdatedAt: '2026-12-30T10:00:00.000Z'
      }, over || {});
      res = await postSync(cookieA, { dailyResults: [daily({ clientUpdatedAt: '2026-12-30T10:00:00.000Z' })] });
      assert.strictEqual(res.json.dailyResults[0].score, 30);
      res = await postSync(cookieA, { dailyResults: [daily({ score: 20, fun: false, clientUpdatedAt: '2026-12-30T13:00:00.000Z' })] });
      let entry = res.json.dailyResults.find((d) => d.date === '2026-12-30');
      assert.strictEqual(entry.score, 30, 'lower score does not replace higher');
      assert.strictEqual(entry.fun, false, 'newer non-null fun wins');
      assert.strictEqual(entry.repair, null, 'winner repair preserved');
      res = await postSync(cookieA, { dailyResults: [daily({ score: 30, repair: { oldStreak: 9 }, fun: true, clientUpdatedAt: '2026-12-30T11:00:00.000Z' })] });
      entry = res.json.dailyResults.find((d) => d.date === '2026-12-30');
      assert.strictEqual(entry.score, 30);
      assert.deepStrictEqual(entry.repair, { oldStreak: 9 }, 'tie latest timestamp wins content/repair');
      assert.strictEqual(entry.fun, true, 'latest non-null fun true');
      res = await postSync(cookieA, { dailyResults: [daily({ score: 35, repair: { oldStreak: 3 }, fun: true, clientUpdatedAt: '2026-12-30T09:00:00.000Z' })] });
      entry = res.json.dailyResults.find((d) => d.date === '2026-12-30');
      assert.strictEqual(entry.score, 35, 'higher score wins regardless of timestamp');

      // Runs: idempotent by clientId, immutable except latest non-null fun.
      const run = (over) => Object.assign({
        clientId: 'run-1', date: '2026-12-30', mode: 'daily', preset: 'classic',
        score: 25, maxScore: 40, fun: null, clientUpdatedAt: '2026-12-30T10:00:00.000Z'
      }, over || {});
      res = await postSync(cookieA, { runs: [run()] });
      assert.strictEqual(res.json.runs.filter((r) => r.clientId === 'run-1').length, 1);
      res = await postSync(cookieA, { runs: [run({ score: 40, mode: 'blitz', fun: true, clientUpdatedAt: '2026-12-30T11:00:00.000Z' })] });
      let runEntry = res.json.runs.find((r) => r.clientId === 'run-1');
      assert.strictEqual(runEntry.score, 25, 'run score immutable');
      assert.strictEqual(runEntry.mode, 'daily', 'run mode immutable');
      assert.strictEqual(runEntry.fun, true, 'latest fun updates');
      res = await postSync(cookieA, { runs: [run({ fun: false, clientUpdatedAt: '2026-12-30T10:30:00.000Z' })] });
      runEntry = res.json.runs.find((r) => r.clientId === 'run-1');
      assert.strictEqual(runEntry.fun, true, 'older fun vote ignored');
      res = await postSync(cookieA, { runs: [run({ fun: false, clientUpdatedAt: '2026-12-30T12:00:00.000Z' })] });
      runEntry = res.json.runs.find((r) => r.clientId === 'run-1');
      assert.strictEqual(runEntry.fun, false, 'newer fun vote replaces');
      assert.strictEqual(res.json.runs.filter((r) => r.clientId === 'run-1').length, 1, 'duplicate posts stay one row');

      // Presets upsert + delete.
      const preset = {
        id: 'custom-history-night', name: { en: 'History Night', es: 'Noche de historia' },
        categories: ['history', 'spain'], counts: { mc: 4, multi: 2, rarity: 2 },
        modes: ['blitz', 'turn'], clientUpdatedAt: '2026-12-30T10:00:00.000Z'
      };
      res = await postSync(cookieA, { presets: [preset] });
      let p = res.json.presets.find((x) => x.id === 'custom-history-night');
      assert.ok(p, 'preset stored');
      assert.strictEqual(p.slug, 'history-night');
      assert.deepStrictEqual(p.name, { en: 'History Night', es: 'Noche de historia' });
      assert.deepStrictEqual(p.categories, ['history', 'spain']);
      assert.deepStrictEqual(p.modes, ['blitz', 'turn']);
      assert.strictEqual(p.custom, true);
      assert.strictEqual(p.pattern.length, 8);
      assert.deepStrictEqual(p.counts, { mc: 4, multi: 2, numeric: 0, mag: 0, sizing: 0, rarity: 2 });
      res = await postSync(cookieA, { presets: [Object.assign({}, preset, { name: { en: 'History Night 2', es: 'Noche 2' } })] });
      p = res.json.presets.find((x) => x.id === 'custom-history-night');
      assert.strictEqual(p.name.en, 'History Night 2');
      assert.strictEqual(res.json.presets.length, 1);
      res = await postSync(cookieA, { deletedPresets: ['custom-history-night'] });
      assert.strictEqual(res.json.presets.length, 0, 'preset deletion tombstone works');

      // Tournaments upsert + delete.
      const tour = {
        id: 'tour-abc123', name: { en: 'Week of Geo', es: 'Semana de geo' }, presetId: 'geo-classic',
        category: 'geography', days: 7, startDate: '2026-12-31', doneDays: [0, 1],
        createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z'
      };
      res = await postSync(cookieA, { tournaments: [tour] });
      let t = res.json.tournaments.find((x) => x.id === 'tour-abc123');
      assert.ok(t, 'tournament stored');
      assert.strictEqual(t.days, 7);
      assert.deepStrictEqual(t.doneDays, [0, 1]);
      assert.strictEqual(t.name.es, 'Semana de geo');
      res = await postSync(cookieA, { tournaments: [Object.assign({}, tour, { doneDays: [0, 1, 2] })] });
      t = res.json.tournaments.find((x) => x.id === 'tour-abc123');
      assert.deepStrictEqual(t.doneDays, [0, 1, 2]);
      res = await postSync(cookieA, { deletedTournaments: ['tour-abc123'] });
      assert.strictEqual(res.json.tournaments.length, 0, 'tournament deletion tombstone works');

      // GET returns merged state scoped to the user; user B is isolated.
      const getA = await ctx.call('GET', '/api/sync', { headers: authHeaders(cookieA) });
      assert.strictEqual(getA.status, 200);
      assert.strictEqual(getA.json.ok, true);
      assert.strictEqual(getA.json.user.email, 'ada@example.com');
      assert.ok(getA.json.dailyResults.length >= 1);
      assert.ok(getA.json.syncedAt);
      const getB = await ctx.call('GET', '/api/sync', { headers: authHeaders(cookieB) });
      assert.strictEqual(getB.status, 200);
      assert.deepStrictEqual(getB.json.dailyResults, []);
      assert.deepStrictEqual(getB.json.runs, []);
      assert.strictEqual(getB.json.settings, null);
      const cross = await postSync(cookieB, { runs: [run({ clientId: 'run-b' })] });
      assert.strictEqual(cross.json.runs.length, 1);

      // Pure validator checks (no DB).
      const validated = validateSyncPayload({
        settings: { lang: 'en', mix: 'classic' },
        runs: [{ clientId: 'r-1', date: '2026-12-31', mode: 'daily', preset: 'classic', score: 10, maxScore: 40 }],
        presets: [{ id: 'custom-a', name: 'A', categories: ['*'], pattern: ['mc', 'mc', 'mc', 'mc', 'mag', 'mag', 'rarity', 'rarity'] }]
      });
      assert.strictEqual(validated.ok, true);
      assert.strictEqual(validateSyncPayload({ dailyResults: [{ date: '2026-13-40', preset: 'classic', score: 1, maxScore: 40 }] }).ok, false);
      const scaledSync = validateSyncPayload({ dailyResults: [{ date: '2026-12-28', preset: 'classic', score: 15, maxScore: 20 }] });
      assert.strictEqual(scaledSync.ok, true);
      assert.strictEqual(scaledSync.value.dailyResults[0].score, 30);
      assert.strictEqual(scaledSync.value.dailyResults[0].maxScore, 40);
    });
    console.log('ok sync: settings LWW, daily score/fun/repair rules, idempotent runs, presets/tournaments + tombstones, isolation');
  } finally {
    await mock.close();
  }
}

/* ---------------- 6. persistent groups + group match scores ---------------- */

async function checkGroupsPersistence() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'saber-groups-'));
  const dbFile = path.join(tmp, 'saber-pg-test');
  try {
    let code = '';
    let hostId = '';
    let guestId = '';
    let expectedTotals = null;
    let expectedWinners = null;
    let sessionId = '';
    await withServer({ env: { NODE_ENV: 'test' }, db: openDatabase({ path: dbFile }) }, async (ctx) => {
      const create = await ctx.call('POST', '/api/groups', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Persistence Room', hostName: 'Host', preset: 'classic' })
      });
      assert.strictEqual(create.status, 201);
      code = create.json.code;
      hostId = create.json.playerId;
      const join = await ctx.call('POST', '/api/groups/' + code + '/join', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Guest' })
      });
      assert.strictEqual(join.status, 201);
      guestId = join.json.playerId;
      const started = await ctx.call('POST', '/api/groups/' + code + '/start', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: hostId })
      });
      assert.strictEqual(started.status, 200);
      sessionId = started.json.group.session.id;
      const total = started.json.group.session.total;
      assert.strictEqual(total, 8);
      let items = started.json.group.session.items;
      for (let qi = 0; qi < total; qi++) {
        const ref = items[qi];
        assert.ok(ref, 'question ' + qi + ' visible');
        const item = findItem(ref.kind, ref.id);
        assert.ok(item, 'item exists in bank');
        const hostAns = goodAnswerFor(ref.kind, item);
        let ans = await ctx.call('POST', '/api/groups/' + code + '/answer', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: hostId, sessionId, qIndex: qi, raw: hostAns.raw, lang: 'en' })
        });
        assert.strictEqual(ans.status, 200, 'host answer accepted: ' + ans.text);
        // Guest answers only the first prompt so the host wins.
        if (qi === 0) {
          const guestAns = goodAnswerFor(ref.kind, item);
          ans = await ctx.call('POST', '/api/groups/' + code + '/answer', {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ playerId: guestId, sessionId, qIndex: qi, raw: guestAns.raw, lang: 'en' })
          });
          assert.strictEqual(ans.status, 200);
        }
        const reveal = await ctx.call('POST', '/api/groups/' + code + '/reveal', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: hostId })
        });
        assert.strictEqual(reveal.status, 200);
        const next = await ctx.call('POST', '/api/groups/' + code + '/next', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: hostId })
        });
        assert.strictEqual(next.status, 200);
        if (next.json.group.session && Array.isArray(next.json.group.session.items)) items = next.json.group.session.items;
        if (qi === total - 1) {
          assert.strictEqual(next.json.group.session.phase, 'done');
          assert.strictEqual(next.json.group.session.items.length, 8);
          expectedTotals = next.json.group.session.totals;
          expectedWinners = next.json.group.session.winnerIds;
        }
      }
      assert.ok(expectedTotals && Object.keys(expectedTotals).length === 2);
      assert.ok(expectedWinners.length === 1, 'one winner persisted');
      const groupRow = await ctx.db.get('SELECT * FROM groups WHERE code = ?', [code]);
      assert.ok(groupRow, 'group state row persisted');
      const matchRow = await ctx.db.get('SELECT * FROM group_matches WHERE session_id = ?', [sessionId]);
      assert.ok(matchRow, 'finished group match persisted');
      assert.strictEqual(JSON.parse(matchRow.totals_json)[expectedWinners[0]], expectedTotals[expectedWinners[0]]);
      assert.strictEqual(JSON.parse(matchRow.winner_ids_json)[0], expectedWinners[0]);
      assert.strictEqual(matchRow.player_count, 2);
    });

    // Restart with the same database: room + completed scores survive.
    await withServer({ env: { NODE_ENV: 'test' }, db: openDatabase({ path: dbFile }) }, async (ctx) => {
      const health = await ctx.call('GET', '/api/health');
      assert.strictEqual(health.json.groups, 1, 'persisted group loaded after restart');
      const got = await ctx.call('GET', '/api/groups/' + code + '?pid=' + encodeURIComponent(hostId));
      assert.strictEqual(got.status, 200);
      assert.strictEqual(got.json.group.name, 'Persistence Room');
      assert.strictEqual(got.json.group.session.phase, 'done');
      assert.deepStrictEqual(got.json.group.session.totals, expectedTotals);
      assert.deepStrictEqual(got.json.group.session.winnerIds, expectedWinners);
      assert.strictEqual(got.json.group.isHost, true);
      const matches = await ctx.db.get('SELECT COUNT(*) AS n FROM group_matches WHERE code = ?', [code]);
      assert.strictEqual(matches.n, 1, 'match score history survived restart');
      // Replaying next after done does not duplicate match rows.
      const again = await ctx.call('POST', '/api/groups/' + code + '/next', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: hostId })
      });
      assert.strictEqual(again.status, 200);
      assert.strictEqual((await ctx.db.get('SELECT COUNT(*) AS n FROM group_matches WHERE session_id = ?', [sessionId])).n, 1);
    });
    console.log('ok groups persistence: room state and finished match scores survive restart, no duplicate match rows');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/* ---------------- 7. legacy provider cleanup sanity ---------------- */

function checkLegacyRemoved() {
  const legacyProviderName = ['super', 'base'].join('');
  assert.ok(!fs.existsSync(path.join(ROOT, legacyProviderName)), 'obsolete provider directory removed');
  assert.ok(!fs.existsSync(path.join(ROOT, 'scripts', legacyProviderName)), 'provider provisioning script removed');
  assert.ok(!fs.existsSync(path.join(ROOT, 'docs', legacyProviderName.toUpperCase() + '.md')), 'provider setup doc removed');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(!Object.keys(pkg.scripts || {}).some((k) => new RegExp(legacyProviderName, 'i').test(k)), 'no provider package scripts');
  console.log('ok legacy cleanup: obsolete provider files/scripts/docs removed');
}

async function main() {
  await checkSchema();
  await checkIdTokenVerifier();
  await checkOAuthFlow();
  await checkAuthSecurity();
  await checkSync();
  await checkGroupsPersistence();
  checkLegacyRemoved();
  console.log('BACKEND-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
