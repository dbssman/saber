/* Saber — zero-dependency auth client for Supabase Auth (Google OAuth + PKCE).
 *
 * UMD-style:
 *   - Browser: loads as a classic script before app.js and exposes the
 *     window.SaberAuth singleton (configure, signInWithGoogle, handleCallback,
 *     getSession, getUser, isSignedIn, getAccessToken, signOut, onChange, loadConfig).
 *   - Node tests: `require('../public/auth.js')` returns
 *     { createSaberAuth, deriveCodeChallenge, ... } so every flow can be tested
 *     with injected fetch/storage/location/crypto/now mocks.
 *
 * Security notes:
 *   - Only the Supabase public anon key is used (never a service-role key).
 *   - OAuth uses PKCE (S256). The code_verifier + state live in sessionStorage
 *     under `saber.auth.pkce.v1` and are cleared after the callback.
 *   - Sessions live ONLY in localStorage under `saber.auth.v1`.
 *   - Every endpoint is derived from the configured supabaseUrl and checked to
 *     start with it before any token is attached.
 *   - Never logs tokens.
 */
(function (global) {
  'use strict';

  var SESSION_KEY = 'saber.auth.v1';
  var PKCE_KEY = 'saber.auth.pkce.v1';
  var REFRESH_SKEW_SECONDS = 60;
  var CALLBACK_PARAMS = [
    'auth', 'code', 'state', 'error', 'error_code', 'error_description',
    'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type',
    'type', 'provider_token', 'provider_refresh_token'
  ];

  /* ---------------- base64url / SHA-256 / randomness ---------------- */

  var B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function base64UrlEncode(bytes) {
    var out = '';
    var i = 0;
    while (i < bytes.length) {
      var b0 = bytes[i++];
      var has1 = i < bytes.length;
      var b1 = has1 ? bytes[i++] : 0;
      var has2 = i < bytes.length;
      var b2 = has2 ? bytes[i++] : 0;
      out += B64URL.charAt(b0 >> 2);
      out += B64URL.charAt(((b0 & 3) << 4) | (b1 >> 4));
      if (has1) out += B64URL.charAt(((b1 & 15) << 2) | (b2 >> 6));
      if (has2) out += B64URL.charAt(b2 & 63);
    }
    return out;
  }

  function utf8Bytes(str) {
    var s = String(str);
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) {
        out.push(c);
      } else if (c < 0x800) {
        out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xdc00 && c2 <= 0xdfff) {
          var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
          i++;
          continue;
        }
        out.push(0xef, 0xbf, 0xbd);
      } else {
        out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
    }
    return new Uint8Array(out);
  }

  /* Pure-JS SHA-256 fallback for non-secure contexts where crypto.subtle is
     unavailable (crypto.getRandomValues still exists there). Returns 32 bytes. */
  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Bytes(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length;
    var paddedLen = ((len + 9 + 63) >> 6) << 6;
    var data = new Uint8Array(paddedLen);
    data.set(bytes);
    data[len] = 0x80;
    var bitLen = len * 8;
    var bitHi = Math.floor(bitLen / 0x100000000);
    var bitLo = bitLen >>> 0;
    data[paddedLen - 8] = (bitHi >>> 24) & 0xff;
    data[paddedLen - 7] = (bitHi >>> 16) & 0xff;
    data[paddedLen - 6] = (bitHi >>> 8) & 0xff;
    data[paddedLen - 5] = bitHi & 0xff;
    data[paddedLen - 4] = (bitLo >>> 24) & 0xff;
    data[paddedLen - 3] = (bitLo >>> 16) & 0xff;
    data[paddedLen - 2] = (bitLo >>> 8) & 0xff;
    data[paddedLen - 1] = bitLo & 0xff;

    var W = new Array(64);
    for (var off = 0; off < paddedLen; off += 64) {
      var i;
      for (i = 0; i < 16; i++) {
        W[i] = (data[off + i * 4] << 24) | (data[off + i * 4 + 1] << 16) |
          (data[off + i * 4 + 2] << 8) | data[off + i * 4 + 3];
      }
      for (i = 16; i < 64; i++) {
        var x = W[i - 15];
        var y = W[i - 2];
        var s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
        var s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) | 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) | 0;
      }
      H[0] = (H[0] + a) | 0;
      H[1] = (H[1] + b) | 0;
      H[2] = (H[2] + c) | 0;
      H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0;
      H[5] = (H[5] + f) | 0;
      H[6] = (H[6] + g) | 0;
      H[7] = (H[7] + h) | 0;
    }
    var out = new Uint8Array(32);
    for (var j = 0; j < 8; j++) {
      out[j * 4] = (H[j] >>> 24) & 0xff;
      out[j * 4 + 1] = (H[j] >>> 16) & 0xff;
      out[j * 4 + 2] = (H[j] >>> 8) & 0xff;
      out[j * 4 + 3] = H[j] & 0xff;
    }
    return out;
  }

  function defaultCrypto() {
    if (global && global.crypto) return global.crypto;
    try {
      if (typeof require === 'function') {
        var nodeCrypto = require('crypto');
        if (nodeCrypto && nodeCrypto.webcrypto) return nodeCrypto.webcrypto;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  async function sha256Base64Url(text, cryptoImpl) {
    var bytes = utf8Bytes(text);
    var cryptoObj = cryptoImpl || defaultCrypto();
    if (cryptoObj && cryptoObj.subtle && typeof cryptoObj.subtle.digest === 'function') {
      try {
        var digest = await cryptoObj.subtle.digest('SHA-256', bytes);
        return base64UrlEncode(new Uint8Array(digest));
      } catch (e) { /* fall through to pure-JS */ }
    }
    return base64UrlEncode(sha256Bytes(bytes));
  }

  function deriveCodeChallenge(verifier, cryptoImpl) {
    return sha256Base64Url(verifier, cryptoImpl);
  }

  function randomBytes(length, cryptoObj) {
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
      var err = new Error('crypto_unavailable');
      err.code = 'crypto_unavailable';
      throw err;
    }
    var arr = new Uint8Array(length);
    cryptoObj.getRandomValues(arr);
    return arr;
  }

  function generateCodeVerifier(cryptoImpl) {
    return base64UrlEncode(randomBytes(32, cryptoImpl || defaultCrypto()));
  }

  /* ---------------- storage helpers ---------------- */

  function createMemoryStorage() {
    var map = Object.create(null);
    return {
      getItem: function (key) { return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null; },
      setItem: function (key, value) { map[key] = String(value); },
      removeItem: function (key) { delete map[key]; }
    };
  }

  function resolveStorage(name, provided) {
    if (provided) return provided;
    try {
      var store = global ? global[name] : null;
      if (store) {
        var probe = '__saber_probe__';
        store.setItem(probe, '1');
        store.removeItem(probe);
        return store;
      }
    } catch (e) { /* storage blocked (private mode / sandbox) */ }
    return createMemoryStorage();
  }

  function safeGet(storage, key) {
    try {
      var value = storage.getItem(key);
      return value == null ? null : String(value);
    } catch (e) { return null; }
  }
  function safeSet(storage, key, value) {
    try { storage.setItem(key, value); return true; } catch (e) { return false; }
  }
  function safeRemove(storage, key) {
    try { storage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ---------------- auth factory ---------------- */

  function createSaberAuth(options) {
    options = options || {};
    var providedFetch = options.fetchImpl || null;
    var storage = resolveStorage('localStorage', options.storage);
    var pkceStorage = resolveStorage('sessionStorage', options.sessionStorage);
    var locationObj = options.location || (global ? global.location : null) || null;
    var historyObj = options.history || (global ? global.history : null) || null;
    var cryptoImpl = options.cryptoImpl || null;
    var nowFn = typeof options.now === 'function' ? options.now : function () { return Date.now(); };

    var configured = false;
    var supabaseUrl = '';
    var supabaseAnonKey = '';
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

    function endpoint(pathname) {
      if (!configured) throw new Error('not_configured');
      var url = supabaseUrl + pathname;
      if (url.indexOf(supabaseUrl + '/') !== 0) throw new Error('invalid_endpoint');
      return url;
    }

    function configure(next) {
      next = next || {};
      var url = String(next.supabaseUrl == null ? '' : next.supabaseUrl).trim().replace(/\/+$/, '');
      var key = String(next.supabaseAnonKey == null ? '' : next.supabaseAnonKey).trim();
      var validUrl = false;
      if (url) {
        try {
          var parsed = new URL(url);
          validUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch (e) { validUrl = false; }
      }
      var enabled = !!(validUrl && key && next.authEnabled !== false);
      if (enabled) {
        supabaseUrl = url;
        supabaseAnonKey = key;
        configured = true;
      } else {
        supabaseUrl = '';
        supabaseAnonKey = '';
        configured = false;
      }
      return configured;
    }

    function isConfigured() {
      return configured;
    }

    function getConfig() {
      return {
        authEnabled: configured,
        supabaseUrl: configured ? supabaseUrl : '',
        supabaseAnonKey: configured ? supabaseAnonKey : ''
      };
    }

    /* -------- session persistence (localStorage only) -------- */

    function parseSession(raw) {
      if (!raw) return null;
      try {
        var s = JSON.parse(raw);
        if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
        if (typeof s.access_token !== 'string' || !s.access_token) return null;
        if (typeof s.expires_at !== 'number' || !isFinite(s.expires_at)) return null;
        if (s.refresh_token != null && typeof s.refresh_token !== 'string') return null;
        if (s.user != null && (typeof s.user !== 'object' || Array.isArray(s.user))) return null;
        return s;
      } catch (e) {
        return null;
      }
    }

    function readSession() {
      var raw = safeGet(storage, SESSION_KEY);
      if (raw == null) return null;
      var session = parseSession(raw);
      if (!session) {
        safeRemove(storage, SESSION_KEY);
        return null;
      }
      return session;
    }

    function cloneSession(session) {
      if (!session) return null;
      var copy = {
        access_token: session.access_token,
        refresh_token: session.refresh_token == null ? null : session.refresh_token,
        expires_at: session.expires_at,
        user: null
      };
      if (session.token_type) copy.token_type = session.token_type;
      if (session.user) {
        try { copy.user = JSON.parse(JSON.stringify(session.user)); } catch (e) { copy.user = session.user; }
      }
      return copy;
    }

    function notify() {
      var session = cloneSession(readSession());
      var snapshot = listeners.slice();
      for (var i = 0; i < snapshot.length; i++) {
        try { snapshot[i](session); } catch (e) { /* listener errors must not break auth */ }
      }
    }

    function persistSession(session) {
      var ok = safeSet(storage, SESSION_KEY, JSON.stringify(session));
      notify();
      return ok;
    }

    function clearSession() {
      var had = safeGet(storage, SESSION_KEY) != null;
      safeRemove(storage, SESSION_KEY);
      if (had) notify();
    }

    function buildSession(data, fallbackUser) {
      if (!data || typeof data !== 'object' || typeof data.access_token !== 'string' || !data.access_token) {
        return null;
      }
      var expiresAt;
      if (typeof data.expires_at === 'number' && isFinite(data.expires_at)) {
        expiresAt = data.expires_at;
      } else {
        var expiresIn = Number(data.expires_in);
        expiresAt = Math.floor(nowFn() / 1000) + (expiresIn > 0 ? expiresIn : 3600);
      }
      var user = null;
      if (data.user && typeof data.user === 'object' && !Array.isArray(data.user)) user = data.user;
      else if (fallbackUser && typeof fallbackUser === 'object') user = fallbackUser;
      return {
        access_token: data.access_token,
        refresh_token: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : null,
        expires_at: expiresAt,
        token_type: typeof data.token_type === 'string' && data.token_type ? data.token_type : 'bearer',
        user: user
      };
    }

    /* -------- PKCE -------- */

    function readPkce() {
      var raw = safeGet(pkceStorage, PKCE_KEY);
      if (!raw) return null;
      try {
        var record = JSON.parse(raw);
        if (!record || typeof record !== 'object' || typeof record.verifier !== 'string' || !record.verifier) return null;
        return record;
      } catch (e) {
        return null;
      }
    }

    function clearPkce() {
      safeRemove(pkceStorage, PKCE_KEY);
    }

    function defaultRedirectTo() {
      if (locationObj) {
        if (locationObj.origin && locationObj.origin !== 'null' && locationObj.pathname) {
          return locationObj.origin + locationObj.pathname;
        }
        if (typeof locationObj.href === 'string') return locationObj.href.split('#')[0].split('?')[0];
      }
      return '/';
    }

    async function signInWithGoogle(redirectTo) {
      if (!configured) {
        var err = new Error('not_configured');
        err.code = 'not_configured';
        throw err;
      }
      var target = redirectTo == null ? defaultRedirectTo() : String(redirectTo);
      if (target.charAt(0) === '/' && locationObj && locationObj.origin && locationObj.origin !== 'null') {
        target = locationObj.origin + target;
      }
      var cryptoObj = cryptoImpl || defaultCrypto();
      var verifier = base64UrlEncode(randomBytes(32, cryptoObj));
      var state = base64UrlEncode(randomBytes(16, cryptoObj));
      var challenge = await deriveCodeChallenge(verifier, cryptoObj);
      var record = {
        verifier: verifier,
        state: state,
        redirectTo: target,
        createdAt: nowFn()
      };
      safeSet(pkceStorage, PKCE_KEY, JSON.stringify(record));
      var authorizeUrl = endpoint('/auth/v1/authorize');
      var qs = new URLSearchParams();
      qs.set('provider', 'google');
      qs.set('redirect_to', target);
      qs.set('code_challenge', challenge);
      qs.set('code_challenge_method', 's256');
      var finalUrl = authorizeUrl + '?' + qs.toString();
      if (finalUrl.indexOf(supabaseUrl + '/auth/v1/authorize?') !== 0) throw new Error('invalid_endpoint');
      return finalUrl;
    }

    /* -------- callback handling -------- */

    function cleanCallbackUrl(urlObj, hadHashToken) {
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
        if (hadHashToken || /(?:^|[#&])(access_token|refresh_token|expires_in|token_type|error|error_description|state|provider_token)=/.test(urlObj.hash)) {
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
      var qError = qp.get('error') || hashParams.get('error');
      var qErrorDesc = qp.get('error_description') || hashParams.get('error_description');
      var code = qp.get('code') || hashParams.get('code');
      var hashToken = hashParams.get('access_token');
      var authFlag = qp.get('auth');
      if (!qError && !qErrorDesc && !code && !hashToken && !authFlag) return { status: 'none' };

      if (qError || qErrorDesc) {
        clearPkce();
        cleanCallbackUrl(urlObj, false);
        return { status: 'error', error: String(qErrorDesc || qError) };
      }

      if (code) {
        var pkce = readPkce();
        clearPkce(); // verifier is single-use
        if (!pkce) {
          cleanCallbackUrl(urlObj, false);
          return { status: 'error', error: 'missing_code_verifier' };
        }
        var cbState = qp.get('state') || hashParams.get('state');
        if (cbState && pkce.state && cbState !== pkce.state) {
          cleanCallbackUrl(urlObj, false);
          return { status: 'error', error: 'state_mismatch' };
        }
        var tokenUrl;
        try {
          tokenUrl = endpoint('/auth/v1/token?grant_type=pkce');
        } catch (e) {
          cleanCallbackUrl(urlObj, false);
          return { status: 'error', error: 'not_configured' };
        }
        var res;
        var data = null;
        try {
          res = await fetchFn()(tokenUrl, {
            method: 'POST',
            headers: {
              apikey: supabaseAnonKey,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify({ auth_code: code, code_verifier: pkce.verifier })
          });
        } catch (e) {
          cleanCallbackUrl(urlObj, false);
          return { status: 'error', error: 'network_error' };
        }
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok) {
          cleanCallbackUrl(urlObj, false);
          var message = (data && (data.error_description || data.msg || data.message || data.error)) || 'token_exchange_failed';
          return { status: 'error', error: String(message) };
        }
        var session = buildSession(data, null);
        if (!session) {
          cleanCallbackUrl(urlObj, false);
          return { status: 'error', error: 'invalid_token_response' };
        }
        persistSession(session);
        cleanCallbackUrl(urlObj, false);
        return { status: 'signed_in', user: session.user };
      }

      if (hashToken) {
        // Implicit fallback: tokens arrive in the URL fragment.
        var hashExpiresAt = hashParams.get('expires_at');
        var implicitSession = buildSession({
          access_token: hashToken,
          refresh_token: hashParams.get('refresh_token'),
          expires_in: hashParams.get('expires_in'),
          expires_at: hashExpiresAt != null && hashExpiresAt !== '' ? Number(hashExpiresAt) : undefined,
          token_type: hashParams.get('token_type')
        }, null);
        if (!implicitSession) {
          cleanCallbackUrl(urlObj, true);
          return { status: 'error', error: 'invalid_token_response' };
        }
        // The fragment has no user object; fetch it best-effort (session still works offline).
        try {
          var userRes = await fetchFn()(endpoint('/auth/v1/user'), {
            method: 'GET',
            headers: {
              apikey: supabaseAnonKey,
              Authorization: 'Bearer ' + implicitSession.access_token,
              Accept: 'application/json'
            }
          });
          if (userRes && userRes.ok) {
            var userData = await userRes.json();
            if (userData && typeof userData === 'object') {
              implicitSession.user = (userData.user && typeof userData.user === 'object') ? userData.user : userData;
            }
          }
        } catch (e) { /* ignore — keep tokens */ }
        persistSession(implicitSession);
        cleanCallbackUrl(urlObj, true);
        return { status: 'signed_in', user: implicitSession.user };
      }

      // ?auth=callback without code/error: clean the marker and report none.
      cleanCallbackUrl(urlObj, false);
      return { status: 'none' };
    }

    /* -------- session API -------- */

    function getSession() {
      return cloneSession(readSession());
    }

    function getUser() {
      var session = readSession();
      return session && session.user ? cloneSession(session).user : null;
    }

    function isSignedIn() {
      var session = readSession();
      return !!(session && session.access_token);
    }

    async function getAccessToken() {
      if (!configured) return null;
      var session = readSession();
      if (!session) return null;
      var nowSec = Math.floor(nowFn() / 1000);
      if (session.expires_at - nowSec > REFRESH_SKEW_SECONDS) return session.access_token;
      if (!session.refresh_token) {
        clearSession();
        return null;
      }
      if (refreshPromise) return refreshPromise;
      refreshPromise = (async function () {
        var refreshUrl;
        try {
          refreshUrl = endpoint('/auth/v1/token?grant_type=refresh_token');
        } catch (e) {
          clearSession();
          return null;
        }
        var res;
        var data = null;
        try {
          res = await fetchFn()(refreshUrl, {
            method: 'POST',
            headers: {
              apikey: supabaseAnonKey,
              'Content-Type': 'application/json',
              Accept: 'application/json'
            },
            body: JSON.stringify({ refresh_token: session.refresh_token })
          });
        } catch (e) {
          clearSession();
          return null;
        }
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok) {
          clearSession();
          return null;
        }
        // Do not resurrect a session that was signed out while refreshing.
        var current = readSession();
        if (!current) return null;
        var next = buildSession(data, session.user);
        if (!next) {
          clearSession();
          return null;
        }
        if (!next.refresh_token) next.refresh_token = current.refresh_token || session.refresh_token;
        if (!next.user) next.user = current.user || session.user || null;
        persistSession(next);
        return next.access_token;
      })();
      try {
        return await refreshPromise;
      } finally {
        refreshPromise = null;
      }
    }

    async function signOut() {
      var session = readSession();
      clearPkce();
      safeRemove(storage, SESSION_KEY);
      if (session) notify();
      if (!configured || !session || !session.access_token) return;
      try {
        var logoutUrl = endpoint('/auth/v1/logout');
        await fetchFn()(logoutUrl, {
          method: 'POST',
          headers: {
            apikey: supabaseAnonKey,
            Authorization: 'Bearer ' + session.access_token
          }
        });
      } catch (e) { /* best effort — local session is already gone */ }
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
        var res = await fetchFn()('/api/config', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store'
        });
        if (!res || !res.ok) {
          configure({ authEnabled: false });
          return getConfig();
        }
        var data = await res.json();
        configure(data);
        return getConfig();
      } catch (e) {
        configure({ authEnabled: false });
        return getConfig();
      }
    }

    return {
      configure: configure,
      isConfigured: isConfigured,
      getConfig: getConfig,
      signInWithGoogle: signInWithGoogle,
      handleCallback: handleCallback,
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
    deriveCodeChallenge: deriveCodeChallenge,
    sha256Base64Url: sha256Base64Url,
    sha256Bytes: sha256Bytes,
    base64UrlEncode: base64UrlEncode,
    generateCodeVerifier: generateCodeVerifier,
    SESSION_KEY: SESSION_KEY,
    PKCE_KEY: PKCE_KEY,
    REFRESH_SKEW_SECONDS: REFRESH_SKEW_SECONDS
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined' && window === global) {
    window.SaberAuth = createSaberAuth();
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
