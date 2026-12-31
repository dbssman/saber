/* Node tests for Goal 7 — production hardening + deploy config:
   security headers/CSP, gzip + HEAD, cache policy, /api/health shape,
   config parsing (production host, invalid PORT), structured logging,
   startServer/graceful shutdown, 404/405 behaviour, deploy files and the
   live smoke script against a local server.
   Run: node tests/production.test.js (Node 18+ built-ins only) */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const {
  createSaberServer,
  startServer,
  createGracefulShutdown,
  createLogger,
  buildCsp,
  buildSecurityHeaders,
  isHttpsRequest,
  acceptsGzip,
  APP_VERSION
} = require(path.join(ROOT, 'src', 'server.js'));
const { loadConfig, parsePort } = require(path.join(ROOT, 'src', 'config.js'));
const pkg = require(path.join(ROOT, 'package.json'));
const { runSmoke, normalizeBaseUrl } = require(path.join(ROOT, 'scripts', 'smoke.js'));

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
const ROOT_PATH = path.join(ROOT, 'public', 'index.html');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rawRequest(base, pathname, options) {
  const opts = options || {};
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, base);
    const lib = url.protocol === 'https:' ? require('https') : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: opts.method || 'GET',
      headers: opts.headers || {},
      agent: false
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks)
      }));
    });
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function withServer(options, fn) {
  const merged = Object.assign({ logger: silentLogger }, options || {});
  if (!merged.logger) merged.logger = silentLogger;
  const created = createSaberServer(merged);
  const server = created.server;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    return await fn(base, server, created);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/* ---------------- 1. config parsing ---------------- */

function checkConfigAndPort() {
  assert.strictEqual(parsePort('8080'), 8080);
  assert.strictEqual(parsePort(' 8080 '), 8080);
  assert.strictEqual(parsePort('0'), 0);
  assert.strictEqual(parsePort(''), 4173);
  assert.strictEqual(parsePort(undefined), 4173);
  assert.strictEqual(parsePort('abc'), 4173);
  assert.strictEqual(parsePort('-1'), 4173);
  assert.strictEqual(parsePort('70000'), 4173);
  assert.strictEqual(parsePort('12.5'), 4173);
  assert.strictEqual(parsePort('8080;rm'), 4173);

  const dev = loadConfig({});
  assert.strictEqual(dev.host, '127.0.0.1');
  assert.strictEqual(dev.port, 4173);
  assert.strictEqual(dev.nodeEnv, 'development');
  assert.strictEqual(dev.logLevel, '');

  const prod = loadConfig({ NODE_ENV: 'production' });
  assert.strictEqual(prod.host, '0.0.0.0', 'production binds all interfaces by default');
  assert.strictEqual(prod.port, 4173);

  const prodOverride = loadConfig({ NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '8080' });
  assert.strictEqual(prodOverride.host, '127.0.0.1');
  assert.strictEqual(prodOverride.port, 8080);

  const devOverride = loadConfig({ HOST: '0.0.0.0', PORT: '5000' });
  assert.strictEqual(devOverride.host, '0.0.0.0');
  assert.strictEqual(devOverride.siteUrl, 'http://localhost:5000');

  const invalidPort = loadConfig({ PORT: 'not-a-port' });
  assert.strictEqual(invalidPort.port, 4173, 'invalid PORT falls back to 4173');
  assert.strictEqual(invalidPort.siteUrl, 'http://localhost:4173');
  assert.strictEqual(loadConfig({ PORT: '99999' }).port, 4173);

  const railway = loadConfig({ NODE_ENV: 'production', RAILWAY_PUBLIC_DOMAIN: 'saber-production.up.railway.app' });
  assert.strictEqual(railway.siteUrl, 'https://saber-production.up.railway.app');
  const explicitSite = loadConfig({ NODE_ENV: 'production', SITE_URL: 'https://saber.example/', RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app' });
  assert.strictEqual(explicitSite.siteUrl, 'https://saber.example/');
  assert.strictEqual(loadConfig({ LOG_LEVEL: 'silent' }).logLevel, 'silent');
  console.log('ok config: production host default 0.0.0.0, invalid PORT fallback, Railway PORT/SITE_URL');
}

/* ---------------- 2. security headers + CSP ---------------- */

const BASE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: https://lh3.googleusercontent.com https://*.googleusercontent.com; " +
  "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; " +
  "form-action 'self'; object-src 'none'; manifest-src 'self'; worker-src 'self'";

function assertCommonSecurityHeaders(headers, label, expectHsts) {
  assert.strictEqual(headers['content-security-policy'], BASE_CSP, label + ' CSP');
  assert.strictEqual(headers['x-content-type-options'], 'nosniff', label + ' nosniff');
  assert.strictEqual(headers['referrer-policy'], 'strict-origin-when-cross-origin', label + ' referrer-policy');
  assert.strictEqual(headers['x-frame-options'], 'DENY', label + ' x-frame-options');
  assert.strictEqual(headers['permissions-policy'], 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', label + ' permissions-policy');
  assert.strictEqual(headers['cross-origin-opener-policy'], 'same-origin-allow-popups', label + ' COOP');
  assert.strictEqual(headers['x-powered-by'], undefined, label + ' no x-powered-by');
  if (expectHsts) {
    assert.strictEqual(headers['strict-transport-security'], 'max-age=31536000; includeSubDomains', label + ' HSTS');
  } else {
    assert.strictEqual(headers['strict-transport-security'], undefined, label + ' no HSTS over HTTP');
  }
}

async function checkSecurityHeaders() {
  // Unit helpers.
  assert.strictEqual(buildCsp(), BASE_CSP);
  assert.strictEqual(buildCsp(''), BASE_CSP);
  assert.strictEqual(buildCsp('https://any.example/path'), BASE_CSP, 'CSP is always strict self-only');
  assert.strictEqual(isHttpsRequest({ socket: { encrypted: true }, headers: {} }), true);
  assert.strictEqual(isHttpsRequest({ socket: {}, headers: { 'x-forwarded-proto': 'https' } }), true);
  assert.strictEqual(isHttpsRequest({ socket: {}, headers: { 'x-forwarded-proto': 'https, http' } }), true);
  assert.strictEqual(isHttpsRequest({ socket: {}, headers: { 'x-forwarded-proto': 'http' } }), false);
  assert.strictEqual(isHttpsRequest({ socket: {}, headers: {} }), false);
  assert.ok(buildSecurityHeaders({ socket: {}, headers: { 'x-forwarded-proto': 'https' } }).hasOwnProperty('Strict-Transport-Security'));

  await withServer({ env: { NODE_ENV: 'test' } }, async (base) => {
    // HTML, static, API, 404/405 all carry headers.
    const htmlRes = await rawRequest(base, '/');
    assert.strictEqual(htmlRes.status, 200);
    assertCommonSecurityHeaders(htmlRes.headers, 'GET /', false);

    for (const [pathname, expectedType] of [
      ['/logic.js', 'javascript'],
      ['/api/health', 'application/json'],
      ['/api/config', 'application/json'],
      ['/api/does-not-exist', 'application/json'],
      ['/missing.txt', 'text/plain']
    ]) {
      const res = await rawRequest(base, pathname);
      assertCommonSecurityHeaders(res.headers, pathname, false);
      assert.ok(String(res.headers['content-type']).includes(expectedType), pathname + ' content-type');
    }
    const api404 = await rawRequest(base, '/api/does-not-exist');
    assert.strictEqual(api404.status, 404);
    assert.deepStrictEqual(JSON.parse(api404.body.toString('utf8')), { error: 'not_found' });
    assert.strictEqual(api404.headers['cache-control'], 'no-store');
    const static404 = await rawRequest(base, '/missing.txt');
    assert.strictEqual(static404.status, 404);
    assert.strictEqual(static404.body.toString('utf8'), 'Not found');

    // HSTS only when the request arrived over HTTPS (proxy header here).
    const httpsRes = await rawRequest(base, '/api/health', { headers: { 'X-Forwarded-Proto': 'https' } });
    assertCommonSecurityHeaders(httpsRes.headers, 'X-Forwarded-Proto https', true);
    assert.ok(httpsRes.headers['strict-transport-security'].startsWith('max-age=31536000'));
  });

  // Google auth configured: CSP stays self-only; config exposes booleans only.
  await withServer({ env: { NODE_ENV: 'test', GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' } }, async (base) => {
    const res = await rawRequest(base, '/');
    assert.strictEqual(res.headers['content-security-policy'], BASE_CSP, 'CSP remains strict self-only with auth enabled');
    const configRes = await fetch(base + '/api/config');
    const configJson = await configRes.json();
    assert.deepStrictEqual(configJson, { ok: true, authEnabled: true, provider: 'google', consent: { version: '1.0', analytics: false, ads: false } });
    const health = await fetch(base + '/api/health');
    const healthJson = await health.json();
    assert.strictEqual(healthJson.features.auth, true);
    assert.strictEqual(healthJson.features.sync, true);
  });

  // Partial auth config keeps auth disabled.
  await withServer({ env: { NODE_ENV: 'test', GOOGLE_CLIENT_ID: 'partial' } }, async (base) => {
    const configJson = await (await fetch(base + '/api/config')).json();
    assert.deepStrictEqual(configJson, { ok: true, authEnabled: false, provider: 'google', consent: { version: '1.0', analytics: false, ads: false } });
  });
  console.log('ok security headers: strict self-only CSP, nosniff/referrer/permissions/frame/COOP, HSTS over HTTPS only');
}

/* ---------------- 3. compression + HEAD ---------------- */

async function checkCompressionAndHead() {
  assert.strictEqual(acceptsGzip('gzip'), true);
  assert.strictEqual(acceptsGzip('gzip, deflate, br'), true);
  assert.strictEqual(acceptsGzip('br, gzip;q=0.5'), true);
  assert.strictEqual(acceptsGzip('gzip;q=0'), false);
  assert.strictEqual(acceptsGzip('deflate, br'), false);
  assert.strictEqual(acceptsGzip(''), false);
  assert.strictEqual(acceptsGzip(undefined), false);
  assert.strictEqual(acceptsGzip('*'), true);
  assert.strictEqual(acceptsGzip('gzip;q=0, *'), false);

  await withServer({ env: { NODE_ENV: 'test' }, config: { siteUrl: 'https://saber.example' } }, async (base) => {
    // Identity HTML.
    const identity = await rawRequest(base, '/', { headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(identity.status, 200);
    assert.strictEqual(identity.headers['content-encoding'], undefined);
    assert.ok(String(identity.headers['vary'] || '').toLowerCase().includes('accept-encoding'), 'Vary present on identity');
    assert.strictEqual(Number(identity.headers['content-length']), identity.body.length);
    const html = identity.body.toString('utf8');
    assert.ok(html.includes('<!doctype html>'));
    assert.ok(html.includes('https://saber.example'));

    // Gzip HTML deserializes to the exact same SEO-injected page.
    const gz = await rawRequest(base, '/', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(gz.status, 200);
    assert.strictEqual(gz.headers['content-encoding'], 'gzip');
    assert.ok(String(gz.headers['vary'] || '').toLowerCase().includes('accept-encoding'), 'Vary present on gzip');
    assert.strictEqual(Number(gz.headers['content-length']), gz.body.length);
    assert.ok(gz.body.length < identity.body.length, 'gzip body smaller than identity');
    assert.strictEqual(zlib.gunzipSync(gz.body).toString('utf8'), html, 'gzip decodes to same HTML');

    // q=0 / no gzip accepted -> identity.
    const noGzip = await rawRequest(base, '/', { headers: { 'Accept-Encoding': 'gzip;q=0, identity' } });
    assert.strictEqual(noGzip.status, 200);
    assert.strictEqual(noGzip.headers['content-encoding'], undefined);

    // Spanish SEO page compressed too.
    const esGz = await rawRequest(base, '/?lang=es', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(esGz.headers['content-encoding'], 'gzip');
    const esHtml = zlib.gunzipSync(esGz.body).toString('utf8');
    assert.ok(/<html\b[^>]*\blang="es"/.test(esHtml), 'gzip Spanish page keeps lang=es injection');

    // Static JS compressed + decodable.
    const jsGz = await rawRequest(base, '/logic.js', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(jsGz.status, 200);
    assert.strictEqual(jsGz.headers['content-encoding'], 'gzip');
    assert.strictEqual(zlib.gunzipSync(jsGz.body).toString('utf8'), fs.readFileSync(path.join(ROOT, 'public', 'logic.js'), 'utf8'));

    // Small / non-compressible responses are not gzipped.
    const robots = await rawRequest(base, '/robots.txt', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(robots.headers['content-encoding'], undefined, 'small robots.txt not gzipped');
    assert.ok(String(robots.headers['vary'] || '').toLowerCase().includes('accept-encoding'));
    const png = await rawRequest(base, '/og-image.png', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(png.headers['content-encoding'], undefined, 'PNG not gzipped');

    // HEAD with gzip: no body, headers match GET (encoding + compressed length).
    const headGz = await rawRequest(base, '/', { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(headGz.status, 200);
    assert.strictEqual(headGz.body.length, 0, 'HEAD has no body');
    assert.strictEqual(headGz.headers['content-encoding'], 'gzip');
    assert.strictEqual(Number(headGz.headers['content-length']), gz.body.length);
    assert.ok(String(headGz.headers['vary'] || '').toLowerCase().includes('accept-encoding'));

    // HEAD identity: no body + raw length.
    const headIdentity = await rawRequest(base, '/', { method: 'HEAD', headers: { 'Accept-Encoding': 'identity' } });
    assert.strictEqual(headIdentity.status, 200);
    assert.strictEqual(headIdentity.body.length, 0);
    assert.strictEqual(headIdentity.headers['content-encoding'], undefined);
    assert.strictEqual(Number(headIdentity.headers['content-length']), identity.body.length);

    // HEAD static JS gzip.
    const headJs = await rawRequest(base, '/logic.js', { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(headJs.status, 200);
    assert.strictEqual(headJs.body.length, 0);
    assert.strictEqual(headJs.headers['content-encoding'], 'gzip');
    assert.strictEqual(Number(headJs.headers['content-length']), jsGz.body.length);

    // HEAD /api/config (sendBody path) keeps headers, no body.
    const headConfig = await rawRequest(base, '/api/config', { method: 'HEAD' });
    assert.strictEqual(headConfig.status, 200);
    assert.strictEqual(headConfig.body.length, 0);
    assert.ok(Number(headConfig.headers['content-length']) > 0);
    assert.strictEqual(headConfig.headers['cache-control'], 'no-store');
  });
  console.log('ok compression: gzip HTML/JS/SEO-ES, Vary, q=0/small skip, HEAD headers match GET without body');
}

/* ---------------- 4. caching ---------------- */

async function checkCaching() {
  await withServer({ env: { NODE_ENV: 'test' } }, async (base) => {
    for (const pathname of ['/', '/index.html', '/app.js', '/styles.css', '/sw.js', '/manifest.webmanifest', '/pwa.js']) {
      const res = await fetch(base + pathname, { headers: { 'Accept-Encoding': 'identity' } });
      assert.strictEqual(res.status, 200, pathname + ' 200');
      assert.strictEqual(res.headers.get('cache-control'), 'no-cache', pathname + ' revalidates');
      await res.arrayBuffer();
    }
    const sw = await fetch(base + '/sw.js');
    assert.strictEqual(sw.headers.get('service-worker-allowed'), '/');
    await sw.text();

    for (const pathname of ['/icons/icon-192.png', '/og-image.png', '/favicon.svg', '/fonts/fraunces-normal-latin.woff2']) {
      const res = await fetch(base + pathname, { headers: { 'Accept-Encoding': 'identity' } });
      assert.strictEqual(res.status, 200, pathname + ' 200');
      const cache = res.headers.get('cache-control') || '';
      assert.ok(/public/.test(cache), pathname + ' public cache');
      const match = cache.match(/max-age=(\d+)/);
      assert.ok(match && Number(match[1]) >= 86400, pathname + ' long cache: ' + cache);
      await res.arrayBuffer();
    }

    for (const pathname of ['/robots.txt', '/sitemap.xml']) {
      const res = await fetch(base + pathname);
      assert.strictEqual(res.status, 200);
      assert.ok(/public/.test(res.headers.get('cache-control') || ''), pathname + ' cacheable');
      await res.text();
    }

    for (const pathname of ['/api/health', '/api/config', '/api/unknown']) {
      const res = await fetch(base + pathname);
      assert.strictEqual(res.headers.get('cache-control'), 'no-store', pathname + ' no-store');
      await res.arrayBuffer();
    }
  });
  console.log('ok caching: no-cache html/js/sw/manifest, long cache fonts/icons/og-image, no-store API');
}

/* ---------------- 5. /api/health ---------------- */

async function checkHealth() {
  await withServer({ env: { NODE_ENV: 'test' } }, async (base) => {
    const res = await fetch(base + '/api/health');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
    assert.ok(res.headers.get('content-type').includes('application/json'));
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy'));
    const health = await res.json();
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.app, 'saber');
    assert.strictEqual(typeof health.now, 'number');
    assert.strictEqual(health.version, pkg.version, 'version from package.json');
    assert.strictEqual(health.version, APP_VERSION);
    assert.strictEqual(typeof health.uptime, 'number');
    assert.ok(health.uptime >= 0, 'uptime seconds');
    assert.deepStrictEqual(health.features, { auth: false, suggestions: true, groups: true, sync: true });
    assert.strictEqual(health.groups, 0, 'live group count in health');
  });

  await withServer({ env: { NODE_ENV: 'test', GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' } }, async (base) => {
    const health = await (await fetch(base + '/api/health')).json();
    assert.strictEqual(health.features.auth, true);
    assert.strictEqual(health.features.suggestions, true);
    assert.strictEqual(health.features.sync, true);
  });
  console.log('ok /api/health: ok/app/now/version/uptime/features + no-store');
}

/* ---------------- 6. logging ---------------- */

async function checkLogging() {
  // Silent in test env and with LOG_LEVEL=silent.
  const testLines = [];
  const testStream = { write(line) { testLines.push(String(line)); } };
  const testLogger = createLogger({ env: { NODE_ENV: 'test' }, stream: testStream });
  assert.strictEqual(testLogger.level, 'silent');
  assert.strictEqual(testLogger.enabled, false);
  testLogger.error('should not appear');
  assert.strictEqual(testLines.length, 0);

  const silentProd = createLogger({ env: { NODE_ENV: 'production', LOG_LEVEL: 'silent' }, stream: testStream });
  assert.strictEqual(silentProd.enabled, false);
  silentProd.info('nope');
  assert.strictEqual(testLines.length, 0);

  // Structured JSON lines with level filtering.
  const lines = [];
  const logger = createLogger({
    env: { NODE_ENV: 'production', LOG_LEVEL: 'info' },
    stream: { write(line) { lines.push(String(line)); } },
    now: () => new Date('2026-01-02T03:04:05.000Z')
  });
  assert.strictEqual(logger.level, 'info');
  assert.strictEqual(logger.enabled, true);
  logger.debug('hidden');
  assert.strictEqual(lines.length, 0, 'debug suppressed at info');
  logger.info('request', { method: 'GET', path: '/', status: 200, durationMs: 1.5, requestId: 'abc123' });
  logger.warn('careful');
  logger.error('boom');
  assert.strictEqual(lines.length, 3);
  for (const line of lines) {
    assert.ok(line.endsWith('\n'));
    const parsed = JSON.parse(line);
    assert.strictEqual(parsed.ts, '2026-01-02T03:04:05.000Z');
    assert.ok(parsed.level);
  }
  const reqLine = JSON.parse(lines[0]);
  assert.strictEqual(reqLine.level, 'info');
  assert.strictEqual(reqLine.msg, 'request');
  assert.strictEqual(reqLine.method, 'GET');
  assert.strictEqual(reqLine.path, '/');
  assert.strictEqual(reqLine.status, 200);
  assert.strictEqual(reqLine.durationMs, 1.5);
  assert.strictEqual(reqLine.requestId, 'abc123');
  assert.strictEqual(JSON.parse(lines[1]).level, 'warn');
  assert.strictEqual(JSON.parse(lines[2]).level, 'error');

  // Debug level includes debug; warn suppresses info.
  const debugLines = [];
  const debugLogger = createLogger({ env: { LOG_LEVEL: 'debug' }, stream: { write(l) { debugLines.push(l); } } });
  debugLogger.debug('d');
  assert.strictEqual(debugLines.length, 1);
  const warnLines = [];
  const warnLogger = createLogger({ env: { LOG_LEVEL: 'warn' }, stream: { write(l) { warnLines.push(l); } } });
  warnLogger.info('i');
  warnLogger.warn('w');
  assert.strictEqual(warnLines.length, 1);

  // Default logger is silent when NODE_ENV=test; active otherwise.
  const testEnvServer = createSaberServer({ env: { NODE_ENV: 'test' } });
  assert.strictEqual(testEnvServer.logger.enabled, false);
  testEnvServer.server.close();
  const silentEnvServer = createSaberServer({ env: { NODE_ENV: 'production', LOG_LEVEL: 'silent' } });
  assert.strictEqual(silentEnvServer.logger.enabled, false);
  silentEnvServer.server.close();

  // Integration: request log has method/path/status/duration/requestId and no
  // query string / token leakage.
  const captured = [];
  const captureLogger = {
    debug() {},
    warn() {},
    error() {},
    info(msg, fields) { captured.push(Object.assign({ msg }, fields)); }
  };
  await withServer({ env: { NODE_ENV: 'test' }, logger: captureLogger }, async (base) => {
    const res = await fetch(base + '/?lang=es&token=supersecret&access_token=leak');
    assert.strictEqual(res.status, 200);
    await res.text();
    for (let i = 0; i < 40 && !captured.some((entry) => entry.msg === 'request'); i++) await sleep(10);
    const req = captured.find((entry) => entry.msg === 'request');
    assert.ok(req, 'request log captured');
    assert.strictEqual(req.method, 'GET');
    assert.strictEqual(req.path, '/', 'query string stripped from logged path');
    assert.strictEqual(req.status, 200);
    assert.strictEqual(typeof req.durationMs, 'number');
    assert.ok(req.durationMs >= 0);
    assert.match(req.requestId, /^[0-9a-f]{12}$/);
    const serialized = JSON.stringify(req);
    assert.ok(!serialized.includes('supersecret') && !serialized.includes('leak') && !serialized.includes('lang=es'), 'no query/token leakage');
    assert.ok(!('headers' in req) && !('body' in req), 'no headers/body logged');

    const apiRes = await fetch(base + '/api/health');
    assert.strictEqual(apiRes.status, 200);
    await apiRes.json();
    for (let i = 0; i < 40 && !captured.some((entry) => entry.path === '/api/health'); i++) await sleep(10);
    assert.ok(captured.some((entry) => entry.path === '/api/health' && entry.status === 200));
  });
  console.log('ok logging: structured JSON, silent in test/LOG_LEVEL=silent, no query/token leakage');
}

/* ---------------- 7. startServer + graceful shutdown ---------------- */

async function checkStartServerAndShutdown() {
  assert.strictEqual(typeof startServer, 'function');
  assert.strictEqual(typeof createGracefulShutdown, 'function');

  // Timeouts configured on the server.
  const probe = createSaberServer({ env: { NODE_ENV: 'test' }, logger: silentLogger });
  assert.strictEqual(probe.server.requestTimeout, 30000);
  assert.strictEqual(probe.server.headersTimeout, 15000);

  const started = await startServer({
    port: 0,
    host: '127.0.0.1',
    logger: silentLogger,
    env: { NODE_ENV: 'test' }
  });
  try {
    assert.ok(started.port > 0);
    assert.strictEqual(started.host, '127.0.0.1');
    assert.strictEqual(started.url, 'http://127.0.0.1:' + started.port);
    assert.strictEqual(typeof started.close, 'function');
    const res = await fetch(started.url + '/api/health');
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).ok, true);
  } finally {
    const first = await started.close();
    assert.strictEqual(first.closed, true);
    assert.strictEqual(first.forced, false);
    assert.strictEqual(started.server.listening, false);
    const second = await started.close();
    assert.strictEqual(second.closed, true);
  }
  await assert.rejects(() => fetch(started.url + '/api/health'));

  // Listen error (port in use) rejects cleanly instead of an uncaught event.
  const holder = await startServer({ port: 0, host: '127.0.0.1', logger: silentLogger, env: { NODE_ENV: 'test' } });
  try {
    await assert.rejects(
      () => startServer({ port: holder.port, host: '127.0.0.1', logger: silentLogger, env: { NODE_ENV: 'test' } }),
      (err) => err && err.code === 'EADDRINUSE'
    );
  } finally {
    await holder.close();
  }

  // Forced shutdown timeout closes lingering connections.
  const hanging = http.createServer(() => { /* never responds */ });
  await new Promise((resolve) => hanging.listen(0, '127.0.0.1', resolve));
  const hangingPort = hanging.address().port;
  const requestReceived = new Promise((resolve) => hanging.once('request', resolve));
  const clientReq = http.request({ host: '127.0.0.1', port: hangingPort, path: '/slow', method: 'GET', agent: false });
  clientReq.on('error', () => {});
  clientReq.end();
  try {
    await requestReceived;
    const shutdown = createGracefulShutdown(hanging, { logger: silentLogger, timeoutMs: 120 });
    const result = await shutdown.close();
    assert.strictEqual(result.forced, true, 'graceful shutdown force-closes at timeout');
    assert.strictEqual(result.closed, false);
  } finally {
    clientReq.destroy();
    try { hanging.close(); } catch (err) { /* ignore */ }
  }

  // CLI wiring: production default host 0.0.0.0, PORT=0, SIGTERM logs + exits 0.
  const child = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
    cwd: ROOT,
    env: { PATH: process.env.PATH || '', NODE_ENV: 'production', PORT: '0', LOG_LEVEL: 'info' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += String(chunk); });
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  try {
    let listening = null;
    for (let i = 0; i < 200 && !listening; i++) {
      const line = stdout.split('\n').find((l) => l.includes('"msg":"listening"'));
      if (line) {
        try { listening = JSON.parse(line); } catch (err) { /* wait for full line */ }
      }
      if (!listening) await sleep(25);
    }
    assert.ok(listening, 'CLI logged listening line: stdout=' + stdout + ' stderr=' + stderr);
    assert.strictEqual(listening.host, '0.0.0.0', 'production default host in CLI');
    assert.ok(listening.port > 0, 'actual bound port logged');
    assert.ok(listening.url.includes('0.0.0.0:' + listening.port));
    const health = await fetch('http://127.0.0.1:' + listening.port + '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual((await health.json()).ok, true);
    child.kill('SIGTERM');
    const exit = await Promise.race([
      exited,
      sleep(6000).then(() => { throw new Error('CLI did not exit after SIGTERM'); })
    ]);
    assert.strictEqual(exit.code, 0, 'SIGTERM exits cleanly: ' + stderr);
    assert.ok(stdout.includes('"msg":"shutdown"') && stdout.includes('"signal":"SIGTERM"'), 'shutdown logged');
    assert.ok(stdout.includes('"msg":"shutdown complete"'));
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
  console.log('ok startServer/graceful shutdown: port 0, EADDRINUSE reject, forced timeout, CLI SIGTERM exit 0');
}

/* ---------------- 8. 404/405 + suggestions API ---------------- */

async function checkErrorsAndApi() {
  await withServer({ env: { NODE_ENV: 'test' }, suggestionsRateLimit: false }, async (base) => {
    const checks = [
      ['POST', '/api/health', 405, 'GET'],
      ['POST', '/api/config', 405, 'GET, HEAD'],
      ['GET', '/api/suggestions', 405, 'POST'],
      ['POST', '/api/suggestions', 400, null]
    ];
    for (const [method, pathname, expected] of checks) {
      const res = await fetch(base + pathname, { method });
      assert.strictEqual(res.status, expected, method + ' ' + pathname);
      const body = await res.json();
      assert.strictEqual(body.error, method === 'POST' && pathname === '/api/suggestions' ? 'invalid_payload' : 'method_not_allowed');
      assert.strictEqual(res.headers.get('cache-control'), 'no-store');
      assert.ok(res.headers.get('content-security-policy'));
    }
    const allowHealth = await fetch(base + '/api/health', { method: 'POST' });
    assert.strictEqual(allowHealth.headers.get('allow'), 'GET');
    assert.strictEqual((await allowHealth.json()).error, 'method_not_allowed');
    const allowConfig = await fetch(base + '/api/config', { method: 'POST' });
    assert.strictEqual(allowConfig.headers.get('allow'), 'GET, HEAD');
    await allowConfig.json();
    const allowSug = await fetch(base + '/api/suggestions');
    assert.strictEqual(allowSug.headers.get('allow'), 'POST');
    await allowSug.json();

    for (const method of ['GET', 'POST']) {
      const res = await fetch(base + '/api/unknown', { method });
      assert.strictEqual(res.status, 404);
      assert.deepStrictEqual(await res.json(), { error: 'not_found' });
      assert.strictEqual(res.headers.get('cache-control'), 'no-store');
    }

    // Static 400/403/404/405 remain plain text.
    const staticPost = await fetch(base + '/logic.js', { method: 'POST' });
    assert.strictEqual(staticPost.status, 405);
    assert.ok(staticPost.headers.get('content-type').startsWith('text/plain'));
    assert.strictEqual(staticPost.headers.get('allow'), 'GET, HEAD');
    await staticPost.text();
    const hidden = await rawRequest(base, '/.env');
    assert.strictEqual(hidden.status, 403);
    const traversal = await rawRequest(base, '/..%2fpackage.json');
    assert.strictEqual(traversal.status, 403, 'path traversal blocked');
    const nullByte = await rawRequest(base, '/%00');
    assert.strictEqual(nullByte.status, 400, 'null byte rejected');
    const rootFile = await fetch(base + '/package.json');
    assert.strictEqual(rootFile.status, 404);
    await rootFile.text();

    const suggestion = await fetch(base + '/api/suggestions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ promptId: 'rar-01', text: 'Okapi', lang: 'en' })
    });
    assert.strictEqual(suggestion.status, 201);
    const suggestionJson = await suggestion.json();
    assert.strictEqual(suggestionJson.ok, true);
    assert.strictEqual(suggestionJson.stored, true);
    assert.ok(Number.isInteger(suggestionJson.id) && suggestionJson.id > 0);
  });
  console.log('ok 404/405: JSON APIs with Allow + no-store, plain static errors, traversal/null-byte blocked');
}

/* ---------------- 9. deploy config sanity ---------------- */

function checkDeployConfig() {
  const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  assert.ok(/^FROM node:22-alpine$/m.test(dockerfile), 'Dockerfile uses node:22-alpine');
  assert.ok(/^ENV\b[\s\S]*NODE_ENV=production/m.test(dockerfile), 'NODE_ENV=production');
  assert.ok(dockerfile.includes('HOST=0.0.0.0'));
  assert.ok(dockerfile.includes('PORT=8080'));
  assert.ok(/^USER node$/m.test(dockerfile), 'runs as non-root node user');
  assert.ok(/^EXPOSE 8080$/m.test(dockerfile));
  assert.ok(/^CMD \["node", "src\/server\.js"\]$/m.test(dockerfile), 'CMD node src/server.js');
  assert.ok(/COPY[^\n]*package\.json/.test(dockerfile), 'copies package.json');
  assert.ok(/COPY[^\n]*package-lock\.json/.test(dockerfile), 'copies package-lock.json');
  assert.ok(/COPY[^\n]*\bsrc\b/.test(dockerfile), 'copies src/');
  assert.ok(/COPY[^\n]*\bpublic\b/.test(dockerfile), 'copies public/');
  assert.ok(/RUN npm ci --omit=dev/.test(dockerfile), 'installs production dependency (pg) with npm ci');
  assert.ok(!/DATA_DIR|saber\.sqlite/.test(dockerfile), 'no SQLite volume config in image');
  assert.ok(dockerfile.includes('HEALTHCHECK') && dockerfile.includes('/api/health'), 'optional healthcheck wired');

  const dockerignore = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8');
  const ignoreLines = dockerignore.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  for (const entry of ['.git', 'node_modules', 'shots', '.playwright-mcp', '.env*', 'content', 'docs', 'tests', 'assets', 'scripts', '~*']) {
    assert.ok(ignoreLines.includes(entry), '.dockerignore excludes ' + entry);
  }
  assert.ok(!ignoreLines.includes('package-lock.json'), '.dockerignore keeps package-lock.json');
  for (const kept of ['public', 'public/', 'src', 'src/', 'package.json']) {
    assert.ok(!ignoreLines.includes(kept), '.dockerignore keeps ' + kept);
  }

  const railway = JSON.parse(fs.readFileSync(path.join(ROOT, 'railway.json'), 'utf8'));
  assert.strictEqual(railway.$schema, 'https://railway.com/railway.schema.json');
  assert.strictEqual(railway.build.builder, 'DOCKERFILE');
  assert.strictEqual(railway.build.dockerfilePath, 'Dockerfile');
  assert.strictEqual(railway.deploy.healthcheckPath, '/api/health');
  assert.strictEqual(railway.deploy.healthcheckTimeout, 30);
  assert.strictEqual(railway.deploy.restartPolicyType, 'ON_FAILURE');
  assert.strictEqual(railway.deploy.restartPolicyMaxRetries, 3);

  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  const envValues = {};
  for (const line of envExample.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) envValues[m[1]] = m[2];
  }
  for (const key of ['NODE_ENV', 'HOST', 'PORT', 'SITE_URL', 'DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'COOKIE_SECURE', 'LOG_LEVEL']) {
    assert.ok(Object.prototype.hasOwnProperty.call(envValues, key), '.env.example documents ' + key);
  }
  assert.strictEqual(envValues.DATABASE_URL, '', 'no database URL secret example value');
  assert.strictEqual(envValues.GOOGLE_CLIENT_SECRET, '', 'no Google client secret example value');
  assert.strictEqual(envValues.GOOGLE_CLIENT_ID, '', 'no Google client id example value');
  assert.ok(!/eyJ[a-zA-Z0-9_-]{10,}/.test(envExample), 'no JWT in .env.example');
  assert.ok(!/sb_secret_/.test(envExample), 'no secret key in .env.example');
  for (const key of Object.keys(envValues)) {
    if (key === 'GOOGLE_CLIENT_SECRET') continue;
    assert.ok(!/SERVICE|SECRET|PASSWORD/.test(key), 'no secret env key: ' + key);
  }
  assert.ok(/Railway injects\s+PORT|Railway injects/i.test(envExample) || /Railway/.test(envExample), 'production notes mention Railway');
  assert.ok(/production/i.test(envExample));

  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(/node-version:\s*22/.test(ci), 'CI uses Node 22');
  assert.ok(/run:\s*npm test/.test(ci), 'CI runs npm test');
  assert.ok(ci.includes('npm run questions:validate -- --strict'), 'CI runs strict question validation');
  assert.ok(ci.includes('npm run questions:rework -- --check --strict'), 'CI runs strict question rework check');

  assert.ok(pkg.scripts.smoke === 'node scripts/smoke.js', 'smoke npm script');
  assert.strictEqual(pkg.scripts['test:production'], 'node tests/production.test.js');
  assert.strictEqual(pkg.scripts['test:backend'], 'node tests/backend.test.js');
  assert.ok(pkg.scripts.test.includes('tests/production.test.js'), 'npm test includes production tests');
  assert.ok(pkg.scripts.test.includes('tests/backend.test.js'), 'npm test includes backend tests');
  assert.deepStrictEqual(Object.keys(pkg.dependencies || {}), ['pg'], 'only runtime dependency is pg');
  assert.ok(pkg.devDependencies && pkg.devDependencies['pg-mem'], 'pg-mem devDependency for self-contained tests');
  const ciContent = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(/run:\s*npm ci/.test(ciContent), 'CI installs dependencies');
  console.log('ok deploy config: Dockerfile, .dockerignore, railway.json, .env.example, CI strict checks, scripts');
}

/* ---------------- 10. smoke script ---------------- */

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function checkSmokeScript() {
  assert.strictEqual(normalizeBaseUrl('https://saber.example/'), 'https://saber.example');
  assert.strictEqual(normalizeBaseUrl(' http://localhost:8080// '), 'http://localhost:8080');
  assert.strictEqual(normalizeBaseUrl('http://127.0.0.1:4173/app/'), 'http://127.0.0.1:4173/app');
  assert.throws(() => normalizeBaseUrl(''), /missing base URL/i);
  assert.throws(() => normalizeBaseUrl('not-a-url'), /invalid base URL/i);
  assert.throws(() => normalizeBaseUrl('ftp://saber.example'), /http/i);

  const port = await getFreePort();
  const base = 'http://127.0.0.1:' + port;
  const config = Object.assign(loadConfig({}), { siteUrl: base, port });
  const { server } = createSaberServer({ config, logger: silentLogger, suggestionsRateLimit: false });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  try {
    const lines = [];
    const result = await runSmoke(base, { log: (line) => lines.push(line) });
    assert.strictEqual(result.ok, true, 'smoke passes against local server: ' + JSON.stringify(result.checks.filter((c) => !c.ok)));
    assert.strictEqual(result.failed, 0);
    assert.strictEqual(result.passed, result.checks.length);
    assert.ok(result.checks.length >= 10, 'all smoke checks ran');
    for (const name of ['GET /api/health', 'GET / (SEO + PWA shell)', 'GET /robots.txt', 'GET /sitemap.xml', 'GET /manifest.webmanifest', 'GET /sw.js', 'GET /schedule.json (frozen daily manifest)', 'GET /og-image.png', 'GET /api/config', 'gzip compression', 'security headers']) {
      assert.ok(result.checks.some((c) => c.name === name && c.ok), 'smoke check passed: ' + name);
    }
    assert.ok(lines.every((line) => line.startsWith('ok   ')), 'per-check output lines: ' + lines.join(' | '));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Failing case: server closed -> smoke reports failures and false.
  const failLines = [];
  const failedResult = await runSmoke(base, { log: (line) => failLines.push(line) });
  assert.strictEqual(failedResult.ok, false);
  assert.ok(failedResult.failed > 0, 'closed port fails checks');
  assert.ok(failLines.some((line) => line.startsWith('FAIL ')));
  assert.ok(failLines.every((line) => line.startsWith('FAIL ')));

  // CLI: missing/invalid base URL exits 1 with usage/error.
  const badArg = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke.js')], { encoding: 'utf8' });
  assert.strictEqual(badArg.status, 1);
  assert.ok(/Usage:/.test(badArg.stderr));
  const badUrl = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke.js'), 'not-a-url'], { encoding: 'utf8' });
  assert.strictEqual(badUrl.status, 1);
  assert.ok(/invalid base URL/i.test(badUrl.stderr));
  const failCli = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke.js'), base], { encoding: 'utf8', timeout: 10000 });
  assert.strictEqual(failCli.status, 1, 'CLI exits 1 on failed checks');
  assert.ok(/SMOKE-FAILED/.test(failCli.stdout));
  console.log('ok smoke script: passes against local server, fails on closed port/bad URL, CLI exit codes');
}

async function main() {
  checkConfigAndPort();
  await checkSecurityHeaders();
  await checkCompressionAndHead();
  await checkCaching();
  await checkHealth();
  await checkLogging();
  await checkStartServerAndShutdown();
  await checkErrorsAndApi();
  checkDeployConfig();
  await checkSmokeScript();
  console.log('PRODUCTION-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
