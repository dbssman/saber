/* Node integration test for the live-groups API + static server.
   Run: node tests/server.test.js   (uses global fetch + an ephemeral port) */
'use strict';
const assert = require('assert');
const path = require('path');
const { createSaberServer } = require(path.join(__dirname, '..', 'server.js'));
const L = require(path.join(__dirname, '..', 'logic.js'));
const D = require(path.join(__dirname, '..', 'questions.js'));

function findItem(kind, id) {
  const bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
  return bank.find((x) => x.id === id);
}

function answerFor(kind, item, good) {
  if (kind === 'mc') return good ? item.correct : (item.correct + 1) % item.options.length;
  if (kind === 'mag') return good ? item.answer : item.answer * 3;
  const a = item.answers.find((x) => x.tier === 2) || item.answers[0];
  return good ? a.en : 'zzzzzz';
}
function expectedPts(kind, item, good) {
  if (kind === 'mc') return good ? 5 : 0;
  if (kind === 'mag') return good ? 5 : L.magPoints(item.answer * 3, item.answer);
  const a = item.answers.find((x) => x.tier === 2) || item.answers[0];
  return good ? L.rarityPoints(a.tier) : 0;
}

async function main() {
  const { server } = createSaberServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  async function call(method, p, body) {
    const res = await fetch(base + p, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let json = null;
    try { json = await res.json(); } catch (e) {}
    return { status: res.status, json };
  }

  try {
    /* ---------- static ---------- */
    let r = await fetch(base + '/');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('text/html'));
    const html = await r.text();
    assert.ok(html.includes('Saber'), 'index served');
    r = await fetch(base + '/logic.js');
    assert.strictEqual(r.status, 200);
    assert.ok(r.headers.get('content-type').includes('javascript'));
    r = await fetch(base + '/.git/config');
    assert.ok(r.status === 403 || r.status === 404, 'hidden files blocked');
    r = await fetch(base + '/api/health');
    const health = await r.json();
    assert.strictEqual(health.ok, true);
    console.log('ok static + health');

    /* ---------- create / join ---------- */
    let res = await call('POST', '/api/groups', { name: 'Friday Quiz', hostName: 'Dennis', preset: 'classic' });
    assert.strictEqual(res.status, 201);
    assert.ok(/^[A-Z2-9]{6}$/.test(res.json.code), 'code format');
    const code = res.json.code;
    const hostId = res.json.playerId;
    assert.strictEqual(res.json.group.isHost, true);
    assert.strictEqual(res.json.group.players.length, 1);
    assert.strictEqual(res.json.group.session, null);

    res = await call('POST', '/api/groups/' + code + '/join', { name: 'Ana' });
    assert.strictEqual(res.status, 201);
    const anaId = res.json.playerId;
    assert.notStrictEqual(anaId, hostId);
    assert.strictEqual(res.json.group.players.length, 2);
    assert.strictEqual(res.json.group.isHost, false);

    res = await call('POST', '/api/groups/' + code + '/join', { playerId: anaId, name: 'Ana María' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.playerId, anaId, 'reconnect keeps the same player id');

    res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.group.players.find((p) => p.id === anaId).name, 'Ana María');
    assert.strictEqual(res.json.group.isHost, true);
    console.log('ok groups: create, join, reconnect');

    /* ---------- validation ---------- */
    assert.strictEqual((await call('POST', '/api/groups', { name: '', hostName: 'X' })).status, 400);
    assert.strictEqual((await call('POST', '/api/groups', { name: 'G', hostName: '' })).status, 400);
    assert.strictEqual((await call('POST', '/api/groups/ZZZZZZ/join', { name: 'X' })).status, 404);
    assert.strictEqual((await call('POST', '/api/groups/' + code + '/join', { name: '' })).status, 400);
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: anaId, preset: 'classic' });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error, 'not_host');
    res = await call('POST', '/api/groups/' + code + '/answer', { playerId: 'nobody', qIndex: 0, raw: 0 });
    assert.strictEqual(res.status, 403);
    console.log('ok validation: names, codes, host-only, membership');

    /* ---------- session start ---------- */
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'classic' });
    assert.strictEqual(res.status, 200);
    let group = res.json.group;
    assert.ok(group.session && group.session.id);
    assert.strictEqual(group.session.qIndex, 0);
    assert.strictEqual(group.session.phase, 'answer');
    assert.strictEqual(group.session.total, 8);
    assert.strictEqual(group.session.items.length, 1, 'only the current item is exposed while playing');
    assert.deepStrictEqual(group.session.answeredIds, []);
    const sessionId = group.session.id;
    const fullMix = [];

    // We can read the whole mix from the server store (test-only) to know the order.
    // Instead, capture each item as it is exposed on each question.
    let expected = { [hostId]: 0, [anaId]: 0 };
    let hiddenHost = 0, hiddenAna = 0;

    for (let qi = 0; qi < 8; qi++) {
      res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
      group = res.json.group;
      assert.strictEqual(group.session.qIndex, qi);
      assert.strictEqual(group.session.phase, 'answer');
      assert.strictEqual(group.session.items.length, qi + 1, 'no future questions leaked');
      const ref = group.session.items[qi];
      const item = findItem(ref.kind, ref.id);
      fullMix.push(ref);
      const goodHost = qi % 2 === 0;   // host alternates good / bad
      const goodAna = qi % 2 === 1;    // Ana does the opposite
      const hostPts = expectedPts(ref.kind, item, goodHost);
      const anaPts = expectedPts(ref.kind, item, goodAna);
      const beforeHost = expected[hostId];
      const beforeAna = expected[anaId];
      expected[hostId] += hostPts;
      expected[anaId] += anaPts;

      // Host answers first.
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: hostId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodHost)
      });
      assert.strictEqual(res.status, 200, 'host answer accepted q' + qi + ' ' + JSON.stringify(res.json));

      // State must show who answered but NOT leak points/answers before reveal.
      res = await call('GET', '/api/groups/' + code + '?pid=' + anaId);
      let live = res.json.group.session;
      assert.deepStrictEqual(live.answeredIds, [hostId]);
      assert.strictEqual(live.results[qi], undefined, 'no result leak before reveal');
      assert.strictEqual(live.totals[hostId], beforeHost, 'no point leak before reveal (host)');
      assert.strictEqual(live.totals[anaId], beforeAna, 'no point leak before reveal (ana)');
      assert.strictEqual(live.items.length, qi + 1);

      // Duplicate answer rejected.
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: hostId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodHost)
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'already_answered');

      // Stale question index rejected.
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi + 1, raw: answerFor(ref.kind, item, goodAna)
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'stale_question');

      // Ana answers.
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodAna)
      });
      assert.strictEqual(res.status, 200, 'ana answer accepted q' + qi + ' ' + JSON.stringify(res.json));

      // Non-host cannot reveal or advance.
      assert.strictEqual((await call('POST', '/api/groups/' + code + '/reveal', { playerId: anaId })).status, 403);
      assert.strictEqual((await call('POST', '/api/groups/' + code + '/next', { playerId: anaId })).status, 403);
      // Next before reveal is refused.
      res = await call('POST', '/api/groups/' + code + '/next', { playerId: hostId });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'wrong_phase');

      // Reveal.
      res = await call('POST', '/api/groups/' + code + '/reveal', { playerId: hostId });
      assert.strictEqual(res.status, 200);
      group = res.json.group;
      assert.strictEqual(group.session.phase, 'reveal');
      assert.strictEqual(group.session.results[qi][hostId].pts, hostPts, 'host pts q' + qi);
      assert.strictEqual(group.session.results[qi][anaId].pts, anaPts, 'ana pts q' + qi);
      assert.strictEqual(group.session.totals[hostId], expected[hostId]);
      assert.strictEqual(group.session.totals[anaId], expected[anaId]);

      // Answering during reveal is refused.
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi, raw: 0
      });
      assert.strictEqual(res.status, 409);

      // Advance.
      res = await call('POST', '/api/groups/' + code + '/next', { playerId: hostId });
      assert.strictEqual(res.status, 200);
      group = res.json.group;
      if (qi < 7) {
        assert.strictEqual(group.session.qIndex, qi + 1);
        assert.strictEqual(group.session.phase, 'answer');
      } else {
        assert.strictEqual(group.session.phase, 'done');
      }
    }

    /* ---------- final leaderboard ---------- */
    assert.strictEqual(group.session.phase, 'done');
    assert.strictEqual(group.session.items.length, 8, 'full mix revealed at the end');
    assert.deepStrictEqual(group.session.items, fullMix);
    const maxTotal = Math.max(expected[hostId], expected[anaId]);
    const expectedWinners = [hostId, anaId].filter((id) => expected[id] === maxTotal).sort();
    assert.deepStrictEqual(group.session.winnerIds.slice().sort(), expectedWinners, 'winnerIds match top score');
    assert.strictEqual(group.session.totals[hostId] + group.session.totals[anaId],
      Object.values(group.session.results).reduce((sum, by) => sum + Object.values(by).reduce((s, x) => s + x.pts, 0), 0),
      'totals equal the sum of results');
    assert.notStrictEqual(hostId, undefined);
    console.log('ok live session: 8 synced prompts, hidden pre-reveal points, authoritative scores, winner');

    /* ---------- rematch: same mix, zeroed scores ---------- */
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, rematch: true });
    assert.strictEqual(res.status, 200);
    group = res.json.group;
    assert.strictEqual(group.session.qIndex, 0);
    assert.strictEqual(group.session.phase, 'answer');
    assert.deepStrictEqual(group.session.totals, { [hostId]: 0, [anaId]: 0 });
    assert.deepStrictEqual(group.session.results, {});
    assert.strictEqual(group.session.items.length, 1);
    assert.deepStrictEqual(group.session.items[0], fullMix[0], 'rematch reuses the same mix');
    assert.notStrictEqual(group.session.id, sessionId, 'rematch is a new session id');

    /* ---------- new mix honours preset ---------- */
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'naming' });
    assert.strictEqual(res.status, 200);
    group = res.json.group;
    assert.strictEqual(group.session.preset, 'naming');
    assert.strictEqual(group.session.qIndex, 0);
    assert.strictEqual(group.session.phase, 'answer');
    assert.deepStrictEqual(group.session.totals, { [hostId]: 0, [anaId]: 0 });
    assert.deepStrictEqual(group.session.results, {});
    assert.strictEqual(group.session.items.length, 1);
    console.log('ok rematch (same mix, zeroed totals) + new mix preset');

    console.log('SERVER-TESTS-OK');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
