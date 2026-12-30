/* Node integration test for the static solo server on main.
   Run: node tests/server.test.js   (uses global fetch + an ephemeral port)
   Groups API tests live on the `groups` branch (~/source/saber-groups). */
'use strict';
const assert = require('assert');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'server.js'));

async function main() {
  const { server } = createSaberServer();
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
