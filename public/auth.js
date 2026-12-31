/* Saber — zero-dependency auth client for the custom backend.
 *
 * UMD-style:
 *   - Browser: loads as a classic script before app.js and exposes the
 *     window.SaberAuth singleton (configure, isConfigured, signInWithGoogle,
 *     handleCallback, refresh, getSession, getUser, isSignedIn, signOut,
 *     onChange, loadConfig, getAccessToken).
 *   - Node tests: `require('../public/auth.js')` returns { createSaberAuth, ... }
 *     with injectable fetch/location/history.
 *
 * Security model:
 *   - The session is an opaque HttpOnly, SameSite=Lax cookie set by the custom
 *     backend; JavaScript never reads or stores access/refresh tokens.
 *   - Sign-in starts by navigating to /api/auth/google/start?next=...
 *     (the backend performs Google OAuth with PKCE, state and nonce).
 *   - /api/auth/me and /api/auth/logout are same-origin fetches with cookies.
 *   - Legacy client token/PKCE storage keys are removed on load.
 */
(function (global) {
  'use strict';

  var LEGACY_SESSION_KEY = 'saber.auth.v1';
  var LEGACY_PKCE_KEY = 'saber.auth.pkce.v1';
  var CALLBACK_PARAMS = [
    'auth', 'code', 'state', 'error', 'error_code', 'error_description',
    'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
    'type', 'provider_token', 'provider_refresh_token'
  ];

  function createSaberAuth(options) {
    options = options || {};
    var providedFetch = options.fetchImpl || null;
    var locationObj = options.location || (global ? global.location : null) || null;
    var historyObj = options.history || (global ? global.history : null) || null;
    var storageObj = options.storage || null;

    var configured = false;
    var provider = 'google';
    var user = null;
    var listeners = [];
    var refreshPromise = null;

    function fetchFn() {
      if (providedFetch) return providedFetch;
      if (global && typeof global.fetch === 'function') {
        return function (url, init) { return global.fetch(url, init); };
      }
      if (typeof fetch === 'function') return function (url, init) { return fetch(url, init); };
      throw new Error('fetch_unavailable');
    }

    function request(pathname, init) {
      var finalInit = Object.assign({
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      }, init || {});
      return fetchFn()(pathname, finalInit);
    }

    function cloneUser(value) {
      if (!value) return null;
      try { return JSON.parse(JSON.stringify(value)); } catch (e) { return value; }
    }

    function cleanupLegacyStorage() {
      try {
        var store = storageObj || (global ? global.localStorage : null);
        if (store && typeof store.removeItem === 'function') {
          store.removeItem(LEGACY_SESSION_KEY);
          store.removeItem(LEGACY_PKCE_KEY);
        }
      } catch (e) { /* storage may be blocked */ }
      try {
        var sessionStore = global ? global.sessionStorage : null;
        if (sessionStore && typeof sessionStore.removeItem === 'function') {
          sessionStore.removeItem(LEGACY_SESSION_KEY);
          sessionStore.removeItem(LEGACY_PKCE_KEY);
        }
      } catch (e) { /* ignore */ }
    }

    function notify() {
      var snapshot = listeners.slice();
      var session = getSession();
      for (var i = 0; i < snapshot.length; i++) {
        try { snapshot[i](session); } catch (e) { /* listener errors must not break auth */ }
      }
    }

    function setUser(next) {
      var before = user ? JSON.stringify(user) : '';
      var after = next ? JSON.stringify(next) : '';
      if (before === after) return false;
      user = next ? cloneUser(next) : null;
      notify();
      return true;
    }

    function configure(next) {
      next = next || {};
      var enabled = next.authEnabled === true && (next.provider == null || next.provider === 'google');
      configured = !!enabled;
      provider = 'google';
      if (!configured) setUser(null);
      return configured;
    }

    function isConfigured() {
      return configured;
    }

    function getConfig() {
      return { authEnabled: configured, provider: provider };
    }

    function defaultPath() {
      if (locationObj) {
        var pathname = typeof locationObj.pathname === 'string' && locationObj.pathname ? locationObj.pathname : '/';
        return pathname + (typeof locationObj.search === 'string' ? locationObj.search : '');
      }
      return '/';
    }

    function buildNext(redirectTo) {
      var raw = redirectTo == null ? defaultPath() : String(redirectTo);
      var origin = locationObj && locationObj.origin && locationObj.origin !== 'null' ? locationObj.origin : '';
      if (origin) {
        if (raw === origin) raw = '/';
        else if (raw.indexOf(origin + '/') === 0) raw = raw.slice(origin.length);
      }
      if (!raw || raw.charAt(0) !== '/') raw = '/';
      if (raw.charAt(1) === '/' || raw.charAt(1) === '\\') raw = '/';
      try {
        var parsed = new URL(raw, 'http://localhost');
        if (parsed.origin !== 'http://localhost') return '/';
        for (var i = 0; i < CALLBACK_PARAMS.length; i++) parsed.searchParams.delete(CALLBACK_PARAMS[i]);
        var search = parsed.searchParams.toString();
        return parsed.pathname + (search ? '?' + search : '') + (parsed.hash || '');
      } catch (e) {
        return '/';
      }
    }

    async function signInWithGoogle(redirectTo) {
      if (!configured) {
        var err = new Error('not_configured');
        err.code = 'not_configured';
        throw err;
      }
      return '/api/auth/google/start?next=' + encodeURIComponent(buildNext(redirectTo));
    }

    async function fetchMe() {
      if (!configured) return { ok: true, user: null };
      var res;
      try {
        res = await request('/api/auth/me', { method: 'GET' });
      } catch (e) {
        return { ok: false, network: true, user: null };
      }
      if (!res || !res.ok) return { ok: false, network: false, user: null };
      var data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      if (!data || data.authenticated !== true || !data.user || typeof data.user !== 'object') {
        return { ok: true, user: null };
      }
      return { ok: true, user: data.user };
    }

    async function refresh() {
      if (!configured) {
        setUser(null);
        return null;
      }
      if (refreshPromise) return refreshPromise;
      refreshPromise = (async function () {
        var result = await fetchMe();
        var next = result && result.ok ? result.user : null;
        setUser(next);
        return cloneUser(user);
      })();
      try {
        return await refreshPromise;
      } finally {
        refreshPromise = null;
      }
    }

    function cleanCallbackUrl(urlObj) {
      var changed = false;
      var params = urlObj.searchParams;
      for (var i = 0; i < CALLBACK_PARAMS.length; i++) {
        if (params.has(CALLBACK_PARAMS[i])) {
          params.delete(CALLBACK_PARAMS[i]);
          changed = true;
        }
      }
      var nextHash = '';
      if (urlObj.hash && urlObj.hash.length > 1) {
        if (/(?:^|[#&])(access_token|refresh_token|expires_in|token_type|error|error_description|state|provider_token)=/.test(urlObj.hash)) {
          changed = true;
        } else {
          nextHash = urlObj.hash;
        }
      }
      if (!changed) return false;
      var search = params.toString();
      var next = urlObj.pathname + (search ? '?' + search : '') + nextHash;
      try {
        if (historyObj && typeof historyObj.replaceState === 'function') {
          historyObj.replaceState(null, '', next);
        }
      } catch (e) { /* history may be unavailable in tests */ }
      return true;
    }

    async function handleCallback(href) {
      if (!configured) return { status: 'none' };
      var rawHref = href != null ? String(href) : (locationObj && typeof locationObj.href === 'string' ? locationObj.href : '');
      if (!rawHref) return { status: 'none' };
      var urlObj;
      try {
        var base = (locationObj && locationObj.origin && locationObj.origin !== 'null') ? locationObj.origin : 'http://localhost';
        urlObj = new URL(rawHref, base);
      } catch (e) {
        return { status: 'none' };
      }
      var qp = urlObj.searchParams;
      var hashParams = new URLSearchParams(urlObj.hash && urlObj.hash.length > 1 ? urlObj.hash.slice(1) : '');
      var authFlag = qp.get('auth') || hashParams.get('auth');
      var qError = qp.get('error') || hashParams.get('error');
      var qErrorDesc = qp.get('error_description') || hashParams.get('error_description');
      var code = qp.get('code') || hashParams.get('code');
      var hashToken = hashParams.get('access_token');
      if (!authFlag && !qError && !qErrorDesc && !code && !hashToken) return { status: 'none' };

      cleanCallbackUrl(urlObj);
      if (qError || qErrorDesc || authFlag === 'error') {
        setUser(null);
        return { status: 'error', error: String(qErrorDesc || qError || 'auth_error') };
      }
      // Successful backend callback sets the HttpOnly session cookie and
      // redirects with ?auth=callback; confirm the session with /api/auth/me.
      var result = await fetchMe();
      if (!result.ok) {
        return { status: 'error', error: result.network ? 'network_error' : 'auth_failed' };
      }
      setUser(result.user);
      if (!result.user) return { status: 'error', error: 'not_authenticated' };
      return { status: 'signed_in', user: cloneUser(result.user) };
    }

    function getSession() {
      return user ? { user: cloneUser(user), provider: provider } : null;
    }

    function getUser() {
      return cloneUser(user);
    }

    function isSignedIn() {
      return !!user;
    }

    async function getAccessToken() {
      // Sessions live in an HttpOnly cookie; no token is exposed to JS.
      return null;
    }

    async function signOut() {
      var hadUser = !!user;
      setUser(null);
      if (!hadUser && listeners.length === 0) { /* still clear cookie below */ }
      if (!configured) return;
      try {
        await request('/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: '{}'
        });
      } catch (e) { /* best effort — local state is already signed out */ }
    }

    function onChange(callback) {
      if (typeof callback !== 'function') return function () {};
      listeners.push(callback);
      return function unsubscribe() {
        var idx = listeners.indexOf(callback);
        if (idx !== -1) listeners.splice(idx, 1);
      };
    }

    async function loadConfig() {
      try {
        var res = await request('/api/config', { method: 'GET' });
        if (!res || !res.ok) {
          configure({ authEnabled: false, provider: 'google' });
          return getConfig();
        }
        var data = await res.json();
        configure(data);
        return getConfig();
      } catch (e) {
        configure({ authEnabled: false, provider: 'google' });
        return getConfig();
      }
    }

    cleanupLegacyStorage();

    return {
      configure: configure,
      isConfigured: isConfigured,
      getConfig: getConfig,
      signInWithGoogle: signInWithGoogle,
      handleCallback: handleCallback,
      refresh: refresh,
      getSession: getSession,
      getUser: getUser,
      isSignedIn: isSignedIn,
      getAccessToken: getAccessToken,
      signOut: signOut,
      onChange: onChange,
      loadConfig: loadConfig
    };
  }

  var api = {
    createSaberAuth: createSaberAuth,
    LEGACY_SESSION_KEY: LEGACY_SESSION_KEY,
    LEGACY_PKCE_KEY: LEGACY_PKCE_KEY
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined' && window === global) {
    window.SaberAuth = createSaberAuth();
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
