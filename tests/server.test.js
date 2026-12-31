/* Node integration test for the static server + groups/custom backend wiring.
   Run: node tests/server.test.js   (uses global fetch + an ephemeral port)
   Full live-groups API coverage lives in tests/groups.test.js; backend
   persistence/auth/sync coverage lives in tests/backend.test.js. */
'use strict';
const assert = require('assert');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'src', 'server.js'));
const { loadConfig, getAuthConfig } = require(path.join(__dirname, '..', 'src', 'config.js'));

function checkConfig() {
  const defaults = loadConfig({});
  assert.strictEqual(defaults.port, 4173);
  assert.strictEqual(defaults.host, '127.0.0.1');
  assert.strictEqual(defaults.nodeEnv, 'development');
  assert.strictEqual(defaults.siteUrl, 'http://localhost:4173');
  assert.strictEqual(defaults.databaseUrl, '');
  assert.strictEqual(defaults.googleClientId, '');
  assert.strictEqual(defaults.googleClientSecret, '');
  assert.deepStrictEqual(getAuthConfig(defaults), { authEnabled: false, provider: 'google' });

  const custom = loadConfig({
    PORT: '5000',
    HOST: '0.0.0.0',
    NODE_ENV: 'production',
    SITE_URL: 'https://saber.example',
    DATABASE_URL: 'postgresql://user:pass@postgres.railway.internal:5432/railway',
    GOOGLE_CLIENT_ID: 'client-123',
    GOOGLE_CLIENT_SECRET: 'secret-456'
  });
  assert.strictEqual(custom.port, 5000);
  assert.strictEqual(custom.host, '0.0.0.0');
  assert.strictEqual(custom.nodeEnv, 'production');
  assert.strictEqual(custom.siteUrl, 'https://saber.example');
  assert.strictEqual(custom.databaseUrl, 'postgresql://user:pass@postgres.railway.internal:5432/railway');
  assert.strictEqual(custom.cookieSecure, true);
  assert.deepStrictEqual(getAuthConfig(custom), { authEnabled: true, provider: 'google' });
  assert.strictEqual(loadConfig({ PORT: '5050' }).siteUrl, 'http://localhost:5050');
  assert.deepStrictEqual(getAuthConfig(loadConfig({ GOOGLE_CLIENT_ID: 'only-id' })), { authEnabled: false, provider: 'google' });
  console.log('ok config defaults + overrides');
}

async function main() {
  checkConfig();
  const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
  const { server } = createSaberServer({ env: { NODE_ENV: 'test' }, logger: silentLogger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    let r = await fetch(base + '/');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('text/html'));
    const html = await r.text();
    assert.ok(html.includes('Saber'), 'index served');
    assert.ok(html.includes('groups.js'), 'groups client served in the shell');
    r = await fetch(base + '/logic.js');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('javascript'));
    r = await fetch(base + '/groups.js');
    assert.strictEqual(r.status, 200, 'groups client served from public/');
    assert.ok(r.headers.get('content-type').includes('javascript'));
    r = await fetch(base + '/.git/config');
    assert.ok(r.status === 403 || r.status === 404, 'hidden files blocked');
    r = await fetch(base + '/package.json');
    assert.strictEqual(r.status, 404, 'root files are not served');
    r = await fetch(base + '/README.md');
    assert.strictEqual(r.status, 404, 'root docs are not served');
    r = await fetch(base + '/src/server.js');
    assert.strictEqual(r.status, 404, 'server source is not served');
    r = await fetch(base + '/api/health');
    assert.strictEqual(r.status, 200);
    const health = await r.json();
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.app, 'saber');
    assert.strictEqual(health.groups, 0);
    assert.strictEqual(health.features.groups, true);
    assert.strictEqual(health.features.sync, true);
    r = await fetch(base + '/api/config');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(await r.json(), { ok: true, authEnabled: false, provider: 'google', consent: { version: '1.0', analytics: false, ads: false } });
    r = await fetch(base + '/api/groups');
    assert.strictEqual(r.status, 405);
    assert.strictEqual((await r.json()).error, 'method_not_allowed');
    console.log('ok static + health + groups route wiring');
    console.log('SERVER-TESTS-OK');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
