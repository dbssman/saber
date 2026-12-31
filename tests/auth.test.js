/* Node tests for the zero-dependency client auth module on the custom backend:
   same-origin config/me/logout calls, Google start URL, callback cleanup,
   cookie-session state (no tokens in JS storage), sign-out, listener and
   unconfigured behaviour. Run: node tests/auth.test.js */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createSaberAuth, LEGACY_SESSION_KEY, LEGACY_PKCE_KEY } = require(path.join(__dirname, '..', 'public', 'auth.js'));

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
      body: init && init.body,
      credentials: init && init.credentials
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
    search: '',
    href: 'https://saber.example/'
  };
  const auth = createSaberAuth(Object.assign({
    fetchImpl: overrides.fetchImpl,
    storage: localStorage,
    sessionStorage,
    location,
    history
  }, overrides.options || {}));
  return { auth, localStorage, sessionStorage, history, location };
}

/* ---------------- unconfigured + configure ---------------- */

async function checkUnconfigured() {
  const fetchImpl = makeFetch(() => { throw new Error('network should not be called'); });
  const { auth } = makeAuth({ fetchImpl });
  assert.strictEqual(auth.isConfigured(), false);
  assert.strictEqual(auth.isSignedIn(), false);
  assert.strictEqual(auth.getSession(), null);
  assert.strictEqual(auth.getUser(), null);
  assert.strictEqual(await auth.getAccessToken(), null);
  assert.deepStrictEqual(auth.getConfig(), { authEnabled: false, provider: 'google' });

  await assert.rejects(() => auth.signInWithGoogle(), (err) => err.code === 'not_configured');
  assert.deepStrictEqual(await auth.handleCallback('https://saber.example/?auth=callback'), { status: 'none' });
  assert.strictEqual(await auth.refresh(), null);
  await auth.signOut();
  assert.strictEqual(fetchImpl.calls.length, 0, 'no network calls when unconfigured');

  assert.strictEqual(auth.configure({ authEnabled: false, provider: 'google' }), false);
  assert.strictEqual(auth.configure({ authEnabled: true, provider: 'github' }), false);
  assert.strictEqual(auth.configure({ authEnabled: true, provider: 'google' }), true);
  assert.strictEqual(auth.isConfigured(), true);
  assert.deepStrictEqual(auth.getConfig(), { authEnabled: true, provider: 'google' });
  console.log('ok configure: unconfigured no-op behaviour + provider validation');
}

/* ---------------- Google start URL ---------------- */

async function checkSignInUrl() {
  const fetchImpl = makeFetch(() => { throw new Error('no fetch during sign-in start'); });
  const { auth, localStorage, sessionStorage } = makeAuth({ fetchImpl });
  auth.configure({ authEnabled: true, provider: 'google' });

  const sameOrigin = await auth.signInWithGoogle('https://saber.example/?lang=es&auth=callback');
  assert.ok(sameOrigin.startsWith('/api/auth/google/start?next='), 'same-origin start URL: ' + sameOrigin);
  assert.strictEqual(new URL(sameOrigin, 'https://saber.example').searchParams.get('next'), '/?lang=es', 'callback params stripped from next');

  const relative = await auth.signInWithGoogle('/play?x=1#frag');
  assert.strictEqual(new URL(relative, 'https://saber.example').searchParams.get('next'), '/play?x=1#frag');
  const external = await auth.signInWithGoogle('https://evil.example/phish');
  assert.strictEqual(new URL(external, 'https://saber.example').searchParams.get('next'), '/', 'external redirects collapse to /');
  const protoRelative = await auth.signInWithGoogle('//evil.example/x');
  assert.strictEqual(new URL(protoRelative, 'https://saber.example').searchParams.get('next'), '/');
  const defaults = await auth.signInWithGoogle();
  assert.strictEqual(new URL(defaults, 'https://saber.example').searchParams.get('next'), '/');

  assert.strictEqual(localStorage.dump().length, undefined);
  assert.strictEqual(Object.keys(localStorage.dump()).length, 0, 'no tokens stored in localStorage');
  assert.strictEqual(Object.keys(sessionStorage.dump()).length, 0, 'no PKCE/state stored in sessionStorage');
  console.log('ok sign-in URL: same-origin start with sanitized next, no client token storage');
}

/* ---------------- loadConfig + refresh + session ---------------- */

async function checkConfigRefresh() {
  const user = { id: 'user-1', displayName: 'Ada Lovelace', email: 'ada@example.com', avatarUrl: 'https://lh3.googleusercontent.com/a/x', locale: 'en' };
  const fetchImpl = makeFetch(async (call) => {
    if (call.method === 'GET' && call.url === '/api/config') {
      assert.strictEqual(call.credentials, 'same-origin');
      assert.strictEqual(header(call, 'Accept'), 'application/json');
      return jsonRes(200, { ok: true, authEnabled: true, provider: 'google' });
    }
    if (call.method === 'GET' && call.url === '/api/auth/me') {
      assert.strictEqual(call.credentials, 'same-origin');
      return jsonRes(200, { authenticated: true, user });
    }
    throw new Error('unexpected fetch ' + call.method + ' ' + call.url);
  });
  const { auth, localStorage } = makeAuth({ fetchImpl });
  const cfg = await auth.loadConfig();
  assert.deepStrictEqual(cfg, { authEnabled: true, provider: 'google' });
  assert.strictEqual(auth.isConfigured(), true);
  assert.strictEqual(fetchImpl.calls.length, 1, 'loadConfig only fetches /api/config');

  const events = [];
  const off = auth.onChange((session) => events.push(session));
  const refreshed = await auth.refresh();
  assert.strictEqual(refreshed.id, 'user-1');
  assert.strictEqual(auth.isSignedIn(), true);
  assert.strictEqual(auth.getUser().displayName, 'Ada Lovelace');
  assert.deepStrictEqual(auth.getSession(), { user, provider: 'google' });
  assert.strictEqual(events.length, 1, 'onChange notified on sign-in');
  assert.strictEqual(events[0].user.id, 'user-1');

  // Copies are defensive.
  const copy = auth.getSession();
  copy.user.id = 'mutated';
  assert.strictEqual(auth.getUser().id, 'user-1');

  // Peer call with no change does not notify again.
  await auth.refresh();
  assert.strictEqual(events.length, 1);
  off();
  await auth.refresh();
  assert.strictEqual(events.length, 1, 'unsubscribe stops notifications');
  assert.strictEqual(Object.keys(localStorage.dump()).length, 0, 'session user is memory-only, no token storage');

  // Unauthenticated /api/auth/me clears the user.
  const anon = makeFetch(async (call) => {
    if (call.url === '/api/config') return jsonRes(200, { ok: true, authEnabled: true, provider: 'google' });
    if (call.url === '/api/auth/me') return jsonRes(200, { authenticated: false, user: null });
    throw new Error('unexpected fetch ' + call.url);
  });
  const second = makeAuth({ fetchImpl: anon });
  await second.auth.loadConfig();
  assert.strictEqual(await second.auth.refresh(), null);
  assert.strictEqual(second.auth.isSignedIn(), false);

  // loadConfig handles disabled + HTTP error + network error gracefully.
  for (const handler of [
    async () => jsonRes(200, { ok: true, authEnabled: false, provider: 'google' }),
    async () => jsonRes(500, { error: 'boom' }),
    async () => { throw new Error('offline'); }
  ]) {
    const t = makeAuth({ fetchImpl: makeFetch(handler) });
    const res = await t.auth.loadConfig();
    assert.deepStrictEqual(res, { authEnabled: false, provider: 'google' });
    assert.strictEqual(t.auth.isConfigured(), false);
  }
  console.log('ok loadConfig/refresh: same-origin cookie calls, memory-only user, notifications, fallbacks');
}

/* ---------------- callback handling ---------------- */

async function checkCallbacks() {
  const user = { id: 'user-2', displayName: 'Grace Hopper', email: 'grace@example.com' };
  {
    const fetchImpl = makeFetch(async (call) => {
      if (call.method === 'GET' && call.url === '/api/auth/me') return jsonRes(200, { authenticated: true, user });
      throw new Error('unexpected fetch ' + call.url);
    });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ authEnabled: true, provider: 'google' });
    const result = await auth.handleCallback('https://saber.example/?lang=es&auth=callback');
    assert.strictEqual(result.status, 'signed_in');
    assert.strictEqual(result.user.id, 'user-2');
    assert.strictEqual(auth.isSignedIn(), true);
    assert.strictEqual(history.calls.length, 1);
    assert.strictEqual(history.calls[0].url, '/?lang=es', 'callback marker cleaned, other params kept');
    assert.strictEqual(fetchImpl.calls.length, 1, 'callback confirms session via /api/auth/me only');
    assert.strictEqual(fetchImpl.calls[0].credentials, 'same-origin');
  }
  {
    const fetchImpl = makeFetch(() => { throw new Error('no fetch on error callback'); });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ authEnabled: true, provider: 'google' });
    const res = await auth.handleCallback('https://saber.example/?lang=es&auth=error&error=access_denied');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'access_denied');
    assert.strictEqual(auth.isSignedIn(), false);
    assert.strictEqual(history.calls[0].url, '/?lang=es');
    assert.strictEqual(fetchImpl.calls.length, 0);
  }
  {
    const fetchImpl = makeFetch(() => jsonRes(200, { authenticated: false, user: null }));
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ authEnabled: true, provider: 'google' });
    const res = await auth.handleCallback('https://saber.example/?auth=callback');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'not_authenticated');
    assert.strictEqual(history.calls[0].url, '/');
  }
  {
    const fetchImpl = makeFetch(() => { throw new Error('network down'); });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ authEnabled: true, provider: 'google' });
    const res = await auth.handleCallback('https://saber.example/?auth=callback');
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(res.error, 'network_error');
    assert.strictEqual(history.calls[0].url, '/');
  }
  {
    const fetchImpl = makeFetch(async (call) => {
      if (call.url === '/api/auth/me') return jsonRes(200, { authenticated: true, user });
      throw new Error('unexpected fetch ' + call.url);
    });
    const { auth, history } = makeAuth({ fetchImpl });
    auth.configure({ authEnabled: true, provider: 'google' });
    const none = await auth.handleCallback('https://saber.example/?lang=es');
    assert.deepStrictEqual(none, { status: 'none' });
    assert.strictEqual(history.calls.length, 0);
    // Legacy hash tokens are cleaned and never stored.
    const cleaned = await auth.handleCallback('https://saber.example/?auth=callback#access_token=old&refresh_token=old');
    assert.strictEqual(cleaned.status, 'signed_in');
    assert.strictEqual(history.calls[0].url, '/');
    assert.strictEqual(history.calls[0].url.includes('access_token'), false);
  }
  console.log('ok callbacks: success via /api/auth/me, provider errors, cleanup, legacy hash tokens stripped');
}

/* ---------------- sign-out + legacy cleanup + singleton ---------------- */

async function checkSignOutAndSingleton() {
  const user = { id: 'user-3', displayName: 'Alan Turing' };
  const fetchImpl = makeFetch(async (call) => {
    if (call.url === '/api/config') return jsonRes(200, { ok: true, authEnabled: true, provider: 'google' });
    if (call.url === '/api/auth/me') return jsonRes(200, { authenticated: true, user });
    if (call.method === 'POST' && call.url === '/api/auth/logout') {
      assert.strictEqual(call.credentials, 'same-origin');
      assert.strictEqual(header(call, 'Content-Type'), 'application/json');
      assert.strictEqual(call.body, '{}');
      return { ok: true, status: 204, json: async () => null, text: async () => '' };
    }
    throw new Error('unexpected fetch ' + call.method + ' ' + call.url);
  });
  const legacyStorage = makeStorage({ [LEGACY_SESSION_KEY]: '{"access_token":"old"}', [LEGACY_PKCE_KEY]: '{"verifier":"x"}' });
  const { auth, history } = makeAuth({ fetchImpl, localStorage: legacyStorage });
  assert.strictEqual(legacyStorage.has(LEGACY_SESSION_KEY), false, 'legacy token key removed');
  assert.strictEqual(legacyStorage.has(LEGACY_PKCE_KEY), false, 'legacy PKCE key removed');
  await auth.loadConfig();
  await auth.refresh();
  const events = [];
  const off = auth.onChange((session) => events.push(session));
  auth.onChange(() => { throw new Error('listener boom'); });
  await auth.signOut();
  assert.strictEqual(auth.isSignedIn(), false);
  assert.strictEqual(auth.getUser(), null);
  assert.strictEqual(events.length, 1, 'onChange notified with null');
  assert.strictEqual(events[0], null);
  const logoutCall = fetchImpl.calls.find((c) => c.url === '/api/auth/logout');
  assert.ok(logoutCall, 'POST /api/auth/logout sent');
  off();
  await auth.signOut();
  assert.strictEqual(fetchImpl.calls.filter((c) => c.url === '/api/auth/logout').length, 2, 'logout still clears server cookie when configured');

  // Best-effort: logout failure still clears local state.
  const failing = makeFetch(async (call) => {
    if (call.url === '/api/auth/logout') throw new Error('offline');
    if (call.url === '/api/config') return jsonRes(200, { ok: true, authEnabled: true, provider: 'google' });
    if (call.url === '/api/auth/me') return jsonRes(200, { authenticated: true, user });
    throw new Error('unexpected fetch ' + call.url);
  });
  const second = makeAuth({ fetchImpl: failing });
  await second.auth.loadConfig();
  await second.auth.refresh();
  await second.auth.signOut();
  assert.strictEqual(second.auth.isSignedIn(), false);

  assert.strictEqual(history.calls.length, 0, 'sign-out does not rewrite history');

  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'auth.js'), 'utf8');
  const sandbox = { console: console };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'public/auth.js' });
  assert.ok(sandbox.SaberAuth, 'window.SaberAuth singleton attached in browser-like context');
  for (const method of ['configure', 'isConfigured', 'getConfig', 'signInWithGoogle', 'handleCallback', 'refresh', 'getSession', 'getUser', 'isSignedIn', 'getAccessToken', 'signOut', 'onChange', 'loadConfig']) {
    assert.strictEqual(typeof sandbox.SaberAuth[method], 'function', 'SaberAuth.' + method);
  }
  assert.strictEqual(sandbox.SaberAuth.isConfigured(), false, 'browser singleton starts unconfigured');
  console.log('ok sign-out + legacy cleanup + browser singleton: cookie logout, local clear, no token storage');
}

async function main() {
  await checkUnconfigured();
  await checkSignInUrl();
  await checkConfigRefresh();
  await checkCallbacks();
  await checkSignOutAndSingleton();
  console.log('AUTH-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
