/* Node integration test for the static solo server on main.
   Run: node tests/server.test.js   (uses global fetch + an ephemeral port)
   Groups API tests live on the `groups` branch (~/source/saber-groups). */
'use strict';
const assert = require('assert');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'src', 'server.js'));
const { loadConfig } = require(path.join(__dirname, '..', 'src', 'config.js'));

function checkConfig() {
  const defaults = loadConfig({});
  assert.strictEqual(defaults.port, 4173);
  assert.strictEqual(defaults.host, '127.0.0.1');
  assert.strictEqual(defaults.nodeEnv, 'development');
  assert.strictEqual(defaults.siteUrl, 'http://localhost:4173');
  assert.strictEqual(defaults.supabaseUrl, '');
  assert.strictEqual(defaults.supabaseAnonKey, '');

  const custom = loadConfig({
    PORT: '5000',
    HOST: '0.0.0.0',
    NODE_ENV: 'production',
    SITE_URL: 'https://saber.example',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key'
  });
  assert.strictEqual(custom.port, 5000);
  assert.strictEqual(custom.host, '0.0.0.0');
  assert.strictEqual(custom.nodeEnv, 'production');
  assert.strictEqual(custom.siteUrl, 'https://saber.example');
  assert.strictEqual(custom.supabaseUrl, 'https://project.supabase.co');
  assert.strictEqual(custom.supabaseAnonKey, 'anon-key');
  assert.strictEqual(loadConfig({ PORT: '5050' }).siteUrl, 'http://localhost:5050');
  console.log('ok config defaults + overrides');
}

async function main() {
  checkConfig();
  const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
  const { server } = createSaberServer({ logger: silentLogger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    let r = await fetch(base + '/');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('text/html'));
    const html = await r.text();
    assert.ok(html.includes('Saber'), 'index served');
    assert.ok(!html.includes('groups.js'), 'main serves the solo app only');
    r = await fetch(base + '/logic.js');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('javascript'));
    r = await fetch(base + '/groups.js');
    assert.strictEqual(r.status, 404, 'groups client is not on main');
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
    r = await fetch(base + '/api/groups');
    assert.strictEqual(r.status, 404);
    assert.strictEqual((await r.json()).error, 'not_found');
    console.log('ok static + health (solo main)');
    console.log('SERVER-TESTS-OK');
  } finally {
    server.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
