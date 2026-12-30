/* Node tests for the zero-dependency client auth module (Goal 6):
   PKCE (RFC 7636 vector + pure-JS SHA-256 fallback), authorize URL, code
   exchange, implicit hash fallback, error callbacks, session storage, refresh
   + expiry, sign-out, onChange, loadConfig, unconfigured behaviour and the
   browser singleton wiring. Run: node tests/auth.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  createSaberAuth,
  deriveCodeChallenge,
  generateCodeVerifier,
  base64UrlEncode,
  sha256Base64Url,
  SESSION_KEY,
  PKCE_KEY
} = require(path.join(__dirname, '..', 'public', 'auth.js'));

const webcrypto = (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle)
  ? globalThis.crypto
  : require('crypto').webcrypto;
const nodeCrypto = require('crypto');

const SUPA = 'https://proj.supabase.co';
const ANON = 'anon-key-123';

function makeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map.entries()); },
    has(key) { return map.has(key); }
  };
}

function makeHistory() {
  const calls = [];
  return {
    calls,
    replaceState(state, title, url) { calls.push({ state, title, url }); }
  };
}

function jsonRes(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body)
  };
}

function makeFetch(handler) {
  const calls = [];
  async function fetchImpl(url, init) {
    const call = {
      url: String(url),
      method: (init && init.method) || 'GET',
      headers: (init && init.headers) || {},
      body: init && init.body
    };
    calls.push(call);
    const response = await handler(call, calls.length - 1);
    if (!response) throw new Error('unexpected fetch: ' + call.method + ' ' + call.url);
    return response;
  }
  fetchImpl.calls = calls;
  return fetchImpl;
}

function header(call, name) {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(call.headers || {})) {
    if (key.toLowerCase() === wanted) return call.headers[key];
  }
  return undefined;
}

function makeAuth(overrides) {
  const localStorage = overrides.localStorage || makeStorage();
  const sessionStorage = overrides.sessionStorage || makeStorage();
  const history = overrides.history || makeHistory();
  const location = overrides.location || {
    origin: 'https://saber.example',
    pathname: '/',
    href: 'https://saber.example/'
  };
  const auth = createSaberAuth(Object.assign({
    fetchImpl: overrides.fetchImpl,
    storage: localStorage,
    sessionStorage,
    location,
    history,
    cryptoImpl: webcrypto,
    now: overrides.now || (() => 1700000000000)
  }, overrides.options || {}));
  return { auth, localStorage, sessionStorage, history, location };
}

/* ---------------- PKCE + crypto ---------------- */

async function checkPkceVector() {
  // RFC 7636 Appendix B test vector.
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const expected = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  assert.strictEqual(await deriveCodeChallenge(verifier, webcrypto), expected, 'RFC 7636 challenge (crypto.subtle)');
  assert.strictEqual(await deriveCodeChallenge(verifier, {}), expected, 'RFC 7636 challenge (pure-JS SHA-256 fallback)');
  const noSubtleCrypto = { getRandomValues: (arr) => webcrypto.getRandomValues(arr) };
  assert.strictEqual(await deriveCodeChallenge(verifier, noSubtleCrypto), expected, 'fallback when subtle is absent');
  assert.strictEqual(await sha256Base64Url('hello world', null), nodeCrypto.createHash('sha256').update('hello world').digest('base64url'));
  const unicode = 'Saber — ñandú 🔥 long message '.repeat(20);
  assert.strictEqual(await sha256Base64Url(unicode, webcrypto), nodeCrypto.createHash('sha256').update(unicode).digest('base64url'), 'unicode + >1 block SHA-256');
  assert.strictEqual(await sha256Base64Url(unicode, {}), nodeCrypto.createHash('sha256').update(unicode).digest('base64url'), 'pure-JS unicode + >1 block SHA-256');
  assert.strictEqual(await sha256Base64Url('a'.repeat(55), {}), nodeCrypto.createHash('sha256').update('a'.repeat(55)).digest('base64url'), '55-byte block boundary');
  assert.strictEqual(await sha256Base64Url('a'.repeat(56), {}), nodeCrypto.createHash('sha256').update('a'.repeat(56)).digest('base64url'), '56-byte block boundary');
  assert.strictEqual(await sha256Base64Url('a'.repeat(64), {}), nodeCrypto.createHash('sha256').update('a'.repeat(64)).digest('base64url'), '64-byte block boundary');

  const v1 = generateCodeVerifier(webcrypto);
  const v2 = generateCodeVerifier(webcrypto);
  for (const v of [v1, v2]) {
    assert.ok(v.length >= 43 && v.length <= 128, 'verifier length 43-128: ' + v.length);
    assert.match(v, /^[A-Za-z0-9_-]+$/, 'verifier is URL-safe');
  }
  assert.notStrictEqual(v1, v2, 'verifiers are random');
  assert.strictEqual(base64UrlEncode(new Uint8Array([251, 255])), '-_8', 'base64url alphabet + no padding');
  assert.strictEqual(base64UrlEncode(new Uint8Array([0])), 'AA');
  console.log('ok PKCE: RFC 7636 vector, SHA-256 fallback, verifier entropy/format');
}

/* ---------------- configure + unconfigured ---------------- */

async function checkUnconfigured() {
  const fetchImpl = makeFetch(() => { throw new Error('network should not be called'); });
  const { auth, localStorage, sessionStorage } = makeAuth({ fetchImpl });
  assert.strictEqual(auth.isConfigured(), false);
  assert.strictEqual(auth.isSignedIn(), false);
  assert.strictEqual(auth.getSession(), null);
  assert.strictEqual(auth.getUser(), null);
  assert.strictEqual(await auth.getAccessToken(), null);
  assert.deepStrictEqual(auth.getConfig(), { authEnabled: false, supabaseUrl: '', supabaseAnonKey: '' });

  await assert.rejects(() => auth.signInWithGoogle('https://saber.example/?auth=callback'), (err) => err.code === 'not_configured');
  const cb = await auth.handleCallback('https://saber.example/?auth=callback&code=abc');
  assert.deepStrictEqual(cb, { status: 'none' });
  await auth.signOut();
  assert.strictEqual(fetchImpl.calls.length, 0, 'no network calls when unconfigured');

  // configure() requires both URL + anon key, valid http(s) URL, and authEnabled !== false.
  assert.strictEqual(auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: '' }), false);
  assert.strictEqual(auth.configure({ supabaseUrl: '', supabaseAnonKey: ANON }), false);
  assert.strictEqual(auth.configure({ supabaseUrl: 'javascript:alert(1)', supabaseAnonKey: ANON, authEnabled: true }), false);
  assert.strictEqual(auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: false }), false);
  assert.strictEqual(auth.isConfigured(), false);
  assert.strictEqual(auth.configure({ supabaseUrl: SUPA + '/', supabaseAnonKey: ' ' + ANON + ' ', authEnabled: true }), true);
  assert.strictEqual(auth.isConfigured(), true);
  assert.deepStrictEqual(auth.getConfig(), { authEnabled: true, supabaseUrl: SUPA, supabaseAnonKey: ANON });
  assert.strictEqual(localStorage.has(SESSION_KEY), false);
  assert.strictEqual(sessionStorage.has(PKCE_KEY), false);

  // A configured auth with a failed loadConfig falls back to unconfigured.
  const failing = makeAuth({ fetchImpl: makeFetch(() => { throw new Error('offline'); }) });
  const cfg = await failing.auth.loadConfig();
  assert.strictEqual(cfg.authEnabled, false);
  assert.strictEqual(failing.auth.isConfigured(), false);
  console.log('ok configure: unconfigured no-op behaviour + partial/invalid config rejected');
}

/* ---------------- authorize URL ---------------- */

async function checkAuthorizeUrl() {
  const fetchImpl = makeFetch(() => { throw new Error('no fetch during authorize'); });
  const { auth, localStorage, sessionStorage } = makeAuth({ fetchImpl, options: { now: () => 1700000000000 } });
  auth.configure({ supabaseUrl: SUPA + '/', supabaseAnonKey: ANON, authEnabled: true });
  const redirect = 'https://saber.example/?auth=callback';
  const url = await auth.signInWithGoogle(redirect);
  assert.ok(url.startsWith(SUPA + '/auth/v1/authorize?'), 'authorize URL is under configured supabaseUrl: ' + url);
  const parsed = new URL(url);
  assert.strictEqual(parsed.origin, SUPA);
  assert.strictEqual(parsed.pathname, '/auth/v1/authorize');
  assert.strictEqual(parsed.searchParams.get('provider'), 'google');
  assert.strictEqual(parsed.searchParams.get('redirect_to'), redirect);
  assert.strictEqual(parsed.searchParams.get('code_challenge_method'), 's256');

  const stored = JSON.parse(sessionStorage.getItem(PKCE_KEY));
  assert.ok(stored, 'PKCE record stored in sessionStorage');
  assert.match(stored.verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.strictEqual(parsed.searchParams.get('code_challenge'), await deriveCodeChallenge(stored.verifier, webcrypto));
  assert.ok(stored.state && typeof stored.state === 'string', 'state persisted');
  assert.strictEqual(stored.redirectTo, redirect);
  assert.strictEqual(stored.createdAt, 1700000000000);
  assert.ok(!url.includes(stored.verifier), 'code_verifier never leaves the browser in the URL');
  assert.ok(!url.includes(ANON), 'anon key is not put in the authorize URL');
  assert.strictEqual(Object.keys(localStorage.dump()).length, 0, 'no tokens written before sign-in');
  assert.strictEqual(sessionStorage.has(SESSION_KEY), false);

  // Default redirectTo derives from location.origin + pathname.
  const second = await auth.signInWithGoogle();
  assert.strictEqual(new URL(second).searchParams.get('redirect_to'), 'https://saber.example/');
  console.log('ok authorize URL: provider/redirect/challenge/state + verifier kept in sessionStorage only');
}

/* ---------------- PKCE callback + session ---------------- */

async function checkPkceCallback() {
  const nowMs = 1700000000000;
  const NOW_SEC = Math.floor(nowMs / 1000);
  const fetchImpl = makeFetch(async (call) => {
    if (call.method === 'POST' && call.url === SUPA + '/auth/v1/token?grant_type=pkce') {
      assert.strictEqual(header(call, 'apikey'), ANON);
      assert.strictEqual(header(call, 'Content-Type'), 'application/json');
      const body = JSON.parse(call.body);
      assert.strictEqual(body.auth_code, 'the-code');
      assert.ok(typeof body.code_verifier === 'string' && body.code_verifier.length >= 43);
      return jsonRes(200, {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: 'user-1', email: 'ada@example.com', user_metadata: { full_name: 'Ada Lovelace' } }
      });
    }
    throw new Error('unexpected fetch: ' + call.url);
  });
  const { auth, localStorage, sessionStorage, history, location } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
  auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
  await auth.signInWithGoogle('https://saber.example/?auth=callback');
  const verifier = JSON.parse(sessionStorage.getItem(PKCE_KEY)).verifier;
  const events = [];
  const unsubscribe = auth.onChange((session) => events.push(session));

  const href = 'https://saber.example/?lang=es&auth=callback&code=the-code';
  const result = await auth.handleCallback(href);
  assert.strictEqual(result.status, 'signed_in');
  assert.strictEqual(result.user.id, 'user-1');

  // Token exchange request carried the stored verifier.
  assert.strictEqual(fetchImpl.calls.length, 1);
  const call = fetchImpl.calls[0];
  const sent = JSON.parse(call.body);
  assert.strictEqual(sent.code_verifier, verifier);
  assert.deepStrictEqual(Object.keys(sent).sort(), ['auth_code', 'code_verifier']);

  // Session persisted in localStorage under saber.auth.v1.
  const stored = JSON.parse(localStorage.getItem(SESSION_KEY));
  assert.strictEqual(stored.access_token, 'access-1');
  assert.strictEqual(stored.refresh_token, 'refresh-1');
  assert.strictEqual(stored.expires_at, NOW_SEC + 3600);
  assert.strictEqual(stored.user.id, 'user-1');
  assert.strictEqual(stored.user.user_metadata.full_name, 'Ada Lovelace');
  assert.strictEqual(sessionStorage.has(PKCE_KEY), false, 'verifier cleared after use');
  assert.ok(!JSON.stringify(sessionStorage.dump()).includes('access-1'), 'tokens never stored in sessionStorage');
  assert.ok(!JSON.stringify(sessionStorage.dump()).includes(verifier), 'verifier gone after callback');

  // URL cleaned through history.replaceState (keeps unrelated params).
  assert.strictEqual(history.calls.length, 1);
  assert.strictEqual(history.calls[0].url, '/?lang=es');
  assert.strictEqual(location.href, 'https://saber.example/', 'URL cleanup goes through history.replaceState');

  assert.strictEqual(events.length, 1, 'onChange notified on sign-in');
  assert.strictEqual(events[0].user.id, 'user-1');
  assert.strictEqual(auth.isSignedIn(), true);
  assert.strictEqual(auth.getUser().email, 'ada@example.com');
  assert.strictEqual(auth.getSession().access_token, 'access-1');
  // getSession returns a copy.
  const copy = auth.getSession();
  copy.user.id = 'mutated';
  assert.strictEqual(auth.getUser().id, 'user-1');

  unsubscribe();
  await auth.handleCallback('https://saber.example/?auth=callback'); // harmless after unsubscribe
  assert.strictEqual(events.length, 1, 'unsubscribe stops notifications');
  console.log('ok PKCE callback: token exchange, session storage, URL cleanup, verifier consumed, notifications');
}

async function checkCallbackErrors() {
  // error callback
  {
    const fetchImpl = makeFetch(() => { throw new Error('no fetch on error callback'); });
    const { auth, localStorage, sessionStorage, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    await auth.signInWithGoogle('https://saber.example/?auth=callback');
    const res = await auth.handleCallback('https://saber.example/?auth=callback&error=access_denied&error_description=User+denied');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'User denied');
    assert.strictEqual(sessionStorage.has(PKCE_KEY), false, 'verifier cleared on error');
    assert.strictEqual(localStorage.has(SESSION_KEY), false);
    assert.strictEqual(history.calls[0].url, '/');
    assert.strictEqual(fetchImpl.calls.length, 0);
  }
  // state mismatch
  {
    const fetchImpl = makeFetch(() => { throw new Error('no token exchange on state mismatch'); });
    const { auth, sessionStorage, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    await auth.signInWithGoogle('https://saber.example/?auth=callback');
    const res = await auth.handleCallback('https://saber.example/?code=abc&state=wrong');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'state_mismatch');
    assert.strictEqual(sessionStorage.has(PKCE_KEY), false);
    assert.strictEqual(history.calls[0].url, '/');
  }
  // missing verifier
  {
    const fetchImpl = makeFetch(() => { throw new Error('no fetch without verifier'); });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    const res = await auth.handleCallback('https://saber.example/?code=abc');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'missing_code_verifier');
    assert.strictEqual(history.calls[0].url, '/');
  }
  // token endpoint rejects the code
  {
    const fetchImpl = makeFetch(() => jsonRes(400, { error: 'invalid_grant', error_description: 'invalid flow state' }));
    const { auth, localStorage, sessionStorage, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    await auth.signInWithGoogle('https://saber.example/?auth=callback');
    const res = await auth.handleCallback('https://saber.example/?code=stale');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'invalid flow state');
    assert.strictEqual(localStorage.has(SESSION_KEY), false, 'no session on failed exchange');
    assert.strictEqual(sessionStorage.has(PKCE_KEY), false);
    assert.strictEqual(history.calls[0].url, '/');
  }
  // network failure
  {
    const fetchImpl = makeFetch(() => { throw new Error('offline'); });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    await auth.signInWithGoogle('https://saber.example/?auth=callback');
    const res = await auth.handleCallback('https://saber.example/?code=abc');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'network_error');
    assert.strictEqual(history.calls[0].url, '/');
  }
  // no callback params at all
  {
    const fetchImpl = makeFetch(() => { throw new Error('no fetch'); });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    const res = await auth.handleCallback('https://saber.example/?lang=es');
    assert.deepStrictEqual(res, { status: 'none' });
    assert.strictEqual(history.calls.length, 0);
    // ?auth=callback without code/error cleans the marker and returns none.
    const marker = await auth.handleCallback('https://saber.example/?auth=callback&lang=es');
    assert.deepStrictEqual(marker, { status: 'none' });
    assert.strictEqual(history.calls[0].url, '/?lang=es');
  }
  console.log('ok callback errors: provider error, state mismatch, missing verifier, failed exchange, network, none');
}

/* ---------------- implicit hash fallback ---------------- */

async function checkImplicitHash() {
  const nowMs = 1700000000000;
  const fetchImpl = makeFetch(async (call) => {
    if (call.method === 'GET' && call.url === SUPA + '/auth/v1/user') {
      assert.strictEqual(header(call, 'apikey'), ANON);
      assert.strictEqual(header(call, 'Authorization'), 'Bearer implicit-token');
      return jsonRes(200, { id: 'user-2', email: 'grace@example.com', user_metadata: { name: 'Grace Hopper' } });
    }
    throw new Error('unexpected fetch: ' + call.url);
  });
  const { auth, localStorage, history } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
  auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
  const events = [];
  auth.onChange((s) => events.push(s));
  const res = await auth.handleCallback('https://saber.example/?auth=callback#access_token=implicit-token&refresh_token=implicit-refresh&expires_in=1800&token_type=bearer');
  assert.strictEqual(res.status, 'signed_in');
  assert.strictEqual(res.user.id, 'user-2');
  const session = JSON.parse(localStorage.getItem(SESSION_KEY));
  assert.strictEqual(session.access_token, 'implicit-token');
  assert.strictEqual(session.refresh_token, 'implicit-refresh');
  assert.strictEqual(session.expires_at, Math.floor(nowMs / 1000) + 1800);
  assert.strictEqual(session.user.user_metadata.name, 'Grace Hopper');
  assert.strictEqual(history.calls[0].url, '/', 'hash tokens removed from the URL');
  assert.strictEqual(events.length, 1);

  // User lookup failure still stores the tokens (best effort).
  const failingFetch = makeFetch(() => { throw new Error('user endpoint down'); });
  const second = makeAuth({ fetchImpl: failingFetch, options: { now: () => nowMs } });
  second.auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
  const res2 = await second.auth.handleCallback('https://saber.example/#access_token=tok-2&expires_in=600');
  assert.strictEqual(res2.status, 'signed_in');
  assert.strictEqual(res2.user, null);
  assert.strictEqual(JSON.parse(second.localStorage.getItem(SESSION_KEY)).access_token, 'tok-2');
  assert.strictEqual(second.history.calls[0].url, '/');
  console.log('ok implicit hash fallback: parses tokens, fetches user best-effort, clears hash');
}

/* ---------------- refresh + expiry ---------------- */

async function checkRefresh() {
  const nowMs = 1700000000000;
  const NOW_SEC = Math.floor(nowMs / 1000);
  function seedSession(auth, localStorage, overrides) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(Object.assign({
      access_token: 'old-token',
      refresh_token: 'refresh-1',
      expires_at: NOW_SEC + 30,
      user: { id: 'u1', email: 'u1@example.com' }
    }, overrides || {})));
  }

  // Healthy token (>60 s left) is returned without touching the network.
  {
    const fetchImpl = makeFetch(() => { throw new Error('should not refresh'); });
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage, { expires_at: NOW_SEC + 61 });
    assert.strictEqual(await auth.getAccessToken(), 'old-token');
    assert.strictEqual(fetchImpl.calls.length, 0);
  }
  // Exactly 60 s left counts as "within 60 s" → refresh. Also verify request shape + updated storage.
  {
    const fetchImpl = makeFetch(async (call) => {
      if (call.method === 'POST' && call.url === SUPA + '/auth/v1/token?grant_type=refresh_token') {
        assert.strictEqual(header(call, 'apikey'), ANON);
        assert.strictEqual(header(call, 'Content-Type'), 'application/json');
        assert.deepStrictEqual(JSON.parse(call.body), { refresh_token: 'refresh-1' });
        return jsonRes(200, { access_token: 'new-token', refresh_token: 'refresh-2', expires_in: 3600, token_type: 'bearer' });
      }
      throw new Error('unexpected fetch ' + call.url);
    });
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage, { expires_at: NOW_SEC + 60 });
    const events = [];
    auth.onChange((s) => events.push(s));
    assert.strictEqual(await auth.getAccessToken(), 'new-token');
    assert.strictEqual(fetchImpl.calls.length, 1);
    const updated = JSON.parse(localStorage.getItem(SESSION_KEY));
    assert.strictEqual(updated.access_token, 'new-token');
    assert.strictEqual(updated.refresh_token, 'refresh-2');
    assert.strictEqual(updated.expires_at, NOW_SEC + 3600);
    assert.strictEqual(updated.user.id, 'u1', 'user preserved when refresh response omits it');
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].access_token, 'new-token');
  }
  // Concurrent calls share one refresh request.
  {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const fetchImpl = makeFetch(async () => {
      await gate;
      return jsonRes(200, { access_token: 'dedup-token', refresh_token: 'r2', expires_in: 3600 });
    });
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage, { expires_at: NOW_SEC - 10 });
    const p1 = auth.getAccessToken();
    const p2 = auth.getAccessToken();
    release();
    const [t1, t2] = await Promise.all([p1, p2]);
    assert.strictEqual(t1, 'dedup-token');
    assert.strictEqual(t2, 'dedup-token');
    assert.strictEqual(fetchImpl.calls.length, 1, 'in-flight refresh is shared');
  }
  // Expired session without refresh token clears the session.
  {
    const fetchImpl = makeFetch(() => { throw new Error('no refresh token'); });
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage, { expires_at: NOW_SEC - 5, refresh_token: null });
    const events = [];
    auth.onChange((s) => events.push(s));
    assert.strictEqual(await auth.getAccessToken(), null);
    assert.strictEqual(localStorage.has(SESSION_KEY), false);
    assert.strictEqual(auth.isSignedIn(), false);
    assert.deepStrictEqual(events, [null]);
    assert.strictEqual(fetchImpl.calls.length, 0);
  }
  // Refresh failure (401) clears the session and notifies.
  {
    const fetchImpl = makeFetch(() => jsonRes(401, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' }));
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage);
    const events = [];
    auth.onChange((s) => events.push(s));
    assert.strictEqual(await auth.getAccessToken(), null);
    assert.strictEqual(localStorage.has(SESSION_KEY), false);
    assert.strictEqual(auth.getSession(), null);
    assert.strictEqual(auth.isSignedIn(), false);
    assert.deepStrictEqual(events, [null]);
  }
  // Refresh network failure also clears.
  {
    const fetchImpl = makeFetch(() => { throw new Error('network down'); });
    const { auth, localStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    seedSession(auth, localStorage);
    assert.strictEqual(await auth.getAccessToken(), null);
    assert.strictEqual(localStorage.has(SESSION_KEY), false);
  }
  // Corrupt session JSON is discarded.
  {
    const { auth, localStorage } = makeAuth({ fetchImpl: makeFetch(() => { throw new Error('no fetch'); }) });
    auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
    localStorage.setItem(SESSION_KEY, '{not json');
    assert.strictEqual(auth.getSession(), null);
    assert.strictEqual(localStorage.has(SESSION_KEY), false);
  }
  console.log('ok session refresh: healthy reuse, 60 s skew, dedupe, expiry/failure clearing');
}

/* ---------------- sign-out + onChange + loadConfig ---------------- */

async function checkSignOutAndConfig() {
  const nowMs = 1700000000000;
  const fetchImpl = makeFetch(async (call) => {
    if (call.method === 'POST' && call.url === SUPA + '/auth/v1/logout') {
      assert.strictEqual(header(call, 'apikey'), ANON);
      assert.strictEqual(header(call, 'Authorization'), 'Bearer access-1');
      return { ok: true, status: 204, json: async () => null, text: async () => '' };
    }
    if (call.method === 'GET' && call.url === '/api/config') {
      assert.strictEqual(header(call, 'Accept'), 'application/json');
      return jsonRes(200, { ok: true, authEnabled: true, supabaseUrl: SUPA, supabaseAnonKey: ANON });
    }
    throw new Error('unexpected fetch ' + call.url);
  });
  const { auth, localStorage, sessionStorage } = makeAuth({ fetchImpl, options: { now: () => nowMs } });
  // loadConfig enables auth from /api/config.
  const cfg = await auth.loadConfig();
  assert.strictEqual(cfg.authEnabled, true);
  assert.strictEqual(auth.isConfigured(), true);
  assert.strictEqual(fetchImpl.calls[0].url, '/api/config');
  assert.strictEqual(fetchImpl.calls[0].method, 'GET');

  // Seed a session + a stray PKCE record, then sign out.
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    access_token: 'access-1', refresh_token: 'refresh-1', expires_at: Math.floor(nowMs / 1000) + 3600, user: { id: 'u1' }
  }));
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier: 'x'.repeat(43), state: 's' }));
  const events = [];
  const off = auth.onChange((s) => events.push(s));
  auth.onChange(() => { throw new Error('listener boom'); }); // must not break others
  await auth.signOut();
  assert.strictEqual(localStorage.has(SESSION_KEY), false, 'local session cleared');
  assert.strictEqual(sessionStorage.has(PKCE_KEY), false, 'PKCE record cleared');
  assert.strictEqual(auth.isSignedIn(), false);
  assert.deepStrictEqual(events, [null], 'onChange notified with null');
  const logoutCall = fetchImpl.calls.find((c) => c.url === SUPA + '/auth/v1/logout');
  assert.ok(logoutCall, 'best-effort POST /auth/v1/logout sent');
  assert.strictEqual(fetchImpl.calls.length, 2);
  off();
  await auth.signOut(); // no session → no extra logout call
  assert.strictEqual(fetchImpl.calls.length, 2);

  // Best-effort: logout failure still clears locally.
  const failing = makeFetch(async (call) => {
    if (call.url.endsWith('/auth/v1/logout')) throw new Error('upstream down');
    return jsonRes(200, { ok: true, authEnabled: false, supabaseUrl: '', supabaseAnonKey: '' });
  });
  const second = makeAuth({ fetchImpl: failing });
  second.auth.configure({ supabaseUrl: SUPA, supabaseAnonKey: ANON, authEnabled: true });
  second.localStorage.setItem(SESSION_KEY, JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 9999999999, user: null }));
  await second.auth.signOut();
  assert.strictEqual(second.auth.isSignedIn(), false);
  assert.strictEqual(second.localStorage.has(SESSION_KEY), false);

  // loadConfig handles disabled + HTTP error + network error gracefully.
  for (const handler of [
    async () => jsonRes(200, { ok: true, authEnabled: false, supabaseUrl: '', supabaseAnonKey: '' }),
    async () => jsonRes(500, { error: 'boom' }),
    async () => { throw new Error('offline'); }
  ]) {
    const t = makeAuth({ fetchImpl: makeFetch(handler) });
    const res = await t.auth.loadConfig();
    assert.strictEqual(res.authEnabled, false);
    assert.strictEqual(t.auth.isConfigured(), false);
  }
  console.log('ok sign-out + onChange + loadConfig: logout best-effort, local clear, config fallbacks');
}

/* ---------------- browser singleton wiring ---------------- */

function checkBrowserSingleton() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'auth.js'), 'utf8');
  const sandbox = { console: console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'public/auth.js' });
  assert.ok(sandbox.SaberAuth, 'window.SaberAuth singleton attached in browser-like context');
  for (const method of ['configure', 'isConfigured', 'signInWithGoogle', 'handleCallback', 'getSession', 'getUser', 'isSignedIn', 'getAccessToken', 'signOut', 'onChange', 'loadConfig']) {
    assert.strictEqual(typeof sandbox.SaberAuth[method], 'function', 'SaberAuth.' + method);
  }
  assert.strictEqual(sandbox.SaberAuth.isConfigured(), false, 'browser singleton starts unconfigured');
  console.log('ok browser singleton: window.SaberAuth exposes the full auth API');
}

async function main() {
  await checkPkceVector();
  await checkUnconfigured();
  await checkAuthorizeUrl();
  await checkPkceCallback();
  await checkCallbackErrors();
  await checkImplicitHash();
  await checkRefresh();
  await checkSignOutAndConfig();
  checkBrowserSingleton();
  console.log('AUTH-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
