/* Node integration test for the live-groups API (ported to the src/public layout).
   Run: node tests/groups.test.js   (uses global fetch + an ephemeral port)
   Covers rooms/auth token isolation, join/start/answer/reveal/leaderboard/rematch,
   matcher v2 scoring, estimate answer units in group answers, TTL + limits,
   invalid payloads, request-log privacy and client wiring. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { createSaberServer } = require(path.join(ROOT, 'src', 'server.js'));
const { createGroupsStore, scoreAnswer, normalizeCode } = require(path.join(ROOT, 'src', 'groups.js'));
const L = require(path.join(ROOT, 'public', 'logic.js'));
const D = require(path.join(ROOT, 'public', 'questions.js'));

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findItem(kind, id) {
  const bank = kind === 'mc' ? D.mc : (kind === 'mag' ? D.magnitude : D.rarity);
  return bank.find((x) => x.id === id);
}

function rarityGood(item) {
  // Prefer an alias/synonym to exercise matcher v2 layers; otherwise case/space folding.
  for (const a of item.answers) {
    if (Array.isArray(a.aliases) && a.aliases.length) {
      return { text: String(a.aliases[0]).toUpperCase(), en: a.en, tier: a.tier };
    }
    if (Array.isArray(a.synonyms) && a.synonyms.length) {
      return { text: '  ' + String(a.synonyms[0]).toLowerCase() + '  ', en: a.en, tier: a.tier };
    }
  }
  const a = item.answers.find((x) => x.tier === 2) || item.answers[0];
  return {
    text: '  ' + a.en.toLowerCase().replace(/[.]/g, '') + '  ',
    en: a.en,
    tier: a.tier
  };
}

function answerFor(kind, item, good) {
  if (kind === 'mc') return good ? item.correct : (item.correct + 1) % item.options.length;
  if (kind === 'mag') return good ? item.answer : item.answer * 3;
  if (!good) return 'zzzzzz';
  return rarityGood(item).text;
}

function expectedPts(kind, item, good) {
  if (kind === 'mc') return good ? 5 : 0;
  if (kind === 'mag') return good ? 5 : L.magPoints(item.answer * 3, item.answer);
  if (!good) return 0;
  const a = item.answers.find((x) => x.tier === rarityGood(item).tier) || item.answers[0];
  return L.rarityPoints(a.tier);
}

async function withServer(options, fn) {
  const created = createSaberServer(Object.assign({ logger: silentLogger }, options || {}));
  await new Promise((resolve) => created.server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + created.server.address().port;
  const ctx = Object.assign({ base }, created);
  ctx.call = async function call(method, p, body) {
    const res = await fetch(base + p, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let json = null;
    try { json = await res.json(); } catch (e) {}
    return { status: res.status, json, headers: res.headers };
  };
  try {
    return await fn(ctx);
  } finally {
    await new Promise((resolve) => created.server.close(resolve));
  }
}

/* ---------------- 1. client + shared wiring ---------------- */
function checkClientWiring() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  const scripts = [];
  const re = /<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g;
  let m;
  while ((m = re.exec(html))) scripts.push(m[1].split('?')[0]);
  assert.deepStrictEqual(scripts, ['questions.js', 'questions-legacy.js', 'schedule.js', 'logic.js', 'i18n.js', 'auth.js', 'consent.js', 'app.js', 'groups.js', 'pwa.js'],
    'groups.js loads after app.js; auth/app/pwa order preserved');
  assert.ok(/styles\.css\?v=\d+/.test(html), 'cache-busted styles enabled');

  const groupsSrc = fs.readFileSync(path.join(ROOT, 'public', 'groups.js'), 'utf8');
  for (const token of ['unitsForItem', 'resolveMagnitudeGuess', 'convertToItemUnit', 'unitId', 'g-mag-unit', 'g-mag-equiv', 'unit-select', 'SaberGroups']) {
    assert.ok(groupsSrc.includes(token), 'public/groups.js contains ' + token);
  }
  const appSrc = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
  for (const token of ['SaberUI', 'openGroups', 'go-groups', 'group-cta', 'morph: paintApp']) {
    assert.ok(appSrc.includes(token), 'public/app.js contains ' + token);
  }
  const css = fs.readFileSync(path.join(ROOT, 'public', 'styles.css'), 'utf8');
  for (const token of ['.group-cta', '.g-title', '.g-board-row', '.unit-select', '.mag-equiv']) {
    assert.ok(css.includes(token), 'public/styles.css contains ' + token);
  }
  const sw = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  assert.ok(sw.includes("'/groups.js'"), 'service worker precaches groups.js');
  assert.ok(!/const SW_VERSION = 'v2';/.test(sw), 'service worker version bumped past v2');
  const precache = (sw.match(/const PRECACHE = \[([\s\S]*?)\];/) || [])[1] || '';
  for (const url of precache.match(/'([^']+)'/g) || []) {
    const clean = url.slice(1, -1).split('?')[0];
    const file = clean === '/' ? path.join(ROOT, 'public', 'index.html') : path.join(ROOT, 'public', clean.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(file), 'precache path exists in public/: ' + clean);
  }

  const I18N = require(path.join(ROOT, 'public', 'i18n.js'));
  assert.deepStrictEqual(Object.keys(I18N.es).sort(), Object.keys(I18N.en).sort(), 'EN/ES i18n parity with groups keys');
  const keys = new Set();
  for (const match of groupsSrc.matchAll(/\b(?:t|tpl)\('([^']+)'/g)) {
    if (!match[1].endsWith('_')) keys.add(match[1]); // skip dynamic prefixes like 'mixName_'
  }
  for (const k of ['kind_mc', 'kind_mag', 'kind_rarity', 'mixName_classic', 'mixName_naming', 'home', 'copied',
    'fbNailed', 'fbClose', 'fbMissed', 'fbNoAnswer', 'fbNotListed', 'fbYourGuess', 'fbOffBy',
    'tier2', 'tier3', 'tier4', 'tier5', 'unitAria', 'magEquiv', 'formErrMag', 'formErrMagRange']) keys.add(k);
  for (const key of keys) {
    assert.ok(typeof I18N.en[key] === 'string' && I18N.en[key].trim(), 'EN group string: ' + key);
    assert.ok(typeof I18N.es[key] === 'string' && I18N.es[key].trim(), 'ES group string: ' + key);
  }
  assert.ok(I18N.en.gTitle && I18N.es.gTitle, 'groups title copy present');
  assert.ok(I18N.en.gUnavailable.includes('src/server.js') && I18N.es.gUnavailable.includes('src/server.js'), 'unavailable copy points at new server entry');
  console.log('ok wiring: public/groups.js + app hooks + groups CSS + i18n parity + SW precache');
}

/* ---------------- 2. pure scoring + units ---------------- */
function checkScoreAnswerUnits() {
  const magKm = findItem('mag', 'mag-01'); // 384400 km
  const magL = findItem('mag', 'mag-03');  // 5 litres (L)
  const magCount = findItem('mag', 'mag-02'); // 100000 beats (no dimension)

  let r = scoreAnswer('mag', magKm, '384400');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.guess, 384400);
  assert.strictEqual(r.entered, 384400);
  assert.strictEqual(r.unitId, 'km');

  r = scoreAnswer('mag', magKm, 384400000, 'm');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.guess, 384400);
  assert.strictEqual(r.entered, 384400000);
  assert.strictEqual(r.unitId, 'm');

  r = scoreAnswer('mag', magKm, '384.4k', 'km');
  assert.strictEqual(r.pts, 5, 'suffix number formats accepted in group answers');

  r = scoreAnswer('mag', magKm, 384400, 'bogus');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.unitId, 'km', 'invalid unit id falls back to canonical unit');

  r = scoreAnswer('mag', magL, 5000, 'mL');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.guess, 5);
  assert.strictEqual(r.entered, 5000);
  assert.strictEqual(r.unitId, 'mL');

  r = scoreAnswer('mag', magL, '0.005', 'm3');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.guess, 5);
  assert.strictEqual(r.entered, 0.005);
  assert.strictEqual(r.unitId, 'm3');

  r = scoreAnswer('mag', magCount, '100k');
  assert.strictEqual(r.pts, 5);
  assert.strictEqual(r.guess, 100000);
  assert.strictEqual(r.entered, 100000);
  assert.strictEqual(r.unitId, null, 'count estimate has no convertible unit');

  for (const bad of [true, {}, [], 'abc', 0, -5]) {
    assert.deepStrictEqual(scoreAnswer('mag', magKm, bad, 'm'), { error: 'bad_answer' }, 'bad mag raw rejected: ' + JSON.stringify(bad));
  }
  assert.deepStrictEqual(scoreAnswer('mag', magKm, 384400, { x: 1 }), { error: 'bad_answer' });
  assert.deepStrictEqual(scoreAnswer('mag', magKm, '', 'm'), { pts: 0, guess: null, entered: null, unitId: null, skipped: true });
  assert.deepStrictEqual(scoreAnswer('mag', magKm, null), { pts: 0, guess: null, entered: null, unitId: null, skipped: true });

  const mc = D.mc[0];
  assert.strictEqual(scoreAnswer('mc', mc, mc.correct).pts, 5);
  assert.strictEqual(scoreAnswer('mc', mc, (mc.correct + 1) % mc.options.length).pts, 0);
  for (const bad of [null, '', {}, [], true]) {
    assert.strictEqual(scoreAnswer('mc', mc, bad).error, 'bad_answer');
  }

  // Matcher v2 in the server score path: aliases, case/diacritics/word order accepted.
  const rar = D.rarity.find((x) => x.answers.some((a) => Array.isArray(a.aliases) && a.aliases.length));
  const withAlias = rar.answers.find((a) => Array.isArray(a.aliases) && a.aliases.length);
  const matched = scoreAnswer('rarity', rar, withAlias.aliases[0].toUpperCase());
  assert.strictEqual(matched.pts, L.rarityPoints(withAlias.tier));
  assert.strictEqual(matched.matched, withAlias.en);
  assert.strictEqual(scoreAnswer('rarity', rar, 'zzzzzz').pts, 0);
  assert.strictEqual(scoreAnswer('rarity', rar, 'zzzzzz').matched, null);
  assert.strictEqual(scoreAnswer('rarity', rar, { x: 1 }).error, 'bad_answer');
  console.log('ok scoring units + matcher: unit conversion, legacy canonical payloads, suffix formats, matcher v2');
}

/* ---------------- 3. API: rooms, auth, validation, full session ---------------- */
async function checkRoomsAndSession() {
  await withServer({}, async ({ base, call, groups }) => {
    /* create / join / reconnect */
    let res = await call('POST', '/api/groups', { name: 'Friday Quiz', hostName: 'Dennis', preset: 'classic' });
    assert.strictEqual(res.status, 201);
    assert.ok(/^[A-Z2-9]{6}$/.test(res.json.code), 'code format');
    const code = res.json.code;
    assert.strictEqual(normalizeCode(code.toLowerCase() + '-'), code, 'code normalization');
    const hostId = res.json.playerId; // secret bearer token — never public
    const pubHost = res.json.group.players[0].id;
    assert.ok(pubHost && pubHost !== hostId, 'public player id differs from bearer token');
    assert.strictEqual(res.json.group.selfId, pubHost);
    assert.strictEqual(res.json.group.isHost, true);
    assert.strictEqual(res.json.group.players.length, 1);
    assert.strictEqual(res.json.group.hostId, pubHost);
    assert.strictEqual(res.json.group.session, null);
    assert.ok(!JSON.stringify(res.json.group).includes(hostId), 'group payload must not leak host token');

    res = await call('POST', '/api/groups/' + code + '/join', { name: 'Ana' });
    assert.strictEqual(res.status, 201);
    const anaId = res.json.playerId;
    const pubAna = res.json.group.selfId;
    assert.notStrictEqual(anaId, hostId);
    assert.notStrictEqual(pubAna, anaId);
    assert.strictEqual(res.json.group.players.length, 2);
    assert.strictEqual(res.json.group.isHost, false);
    assert.ok(!JSON.stringify(res.json.group).includes(anaId), 'join payload must not leak Ana token');
    assert.ok(!JSON.stringify(res.json.group).includes(hostId), 'join payload must not leak host token');

    res = await call('POST', '/api/groups/' + code + '/join', { playerId: anaId, name: 'Ana María' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.playerId, anaId, 'reconnect keeps the same player id');
    assert.strictEqual(res.json.group.selfId, pubAna, 'reconnect keeps the same public id');

    res = await call('GET', '/api/groups/' + code.toLowerCase() + '?pid=' + hostId);
    assert.strictEqual(res.status, 200);
    const fetched = res.json.group;
    assert.strictEqual(fetched.players.find((p) => p.id === pubAna).name, 'Ana María');
    assert.strictEqual(fetched.isHost, true);
    assert.strictEqual(fetched.selfId, pubHost);
    assert.ok(!JSON.stringify(fetched).includes(hostId), 'GET payload must not leak host token');
    assert.ok(!JSON.stringify(fetched).includes(anaId), 'GET payload must not leak Ana token');

    res = await call('GET', '/api/groups/' + code);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.group.selfId, null);
    assert.strictEqual(res.json.group.isHost, false);
    assert.ok(!JSON.stringify(res.json.group).includes(hostId));

    const health = await call('GET', '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.json.groups, 1);
    assert.strictEqual(health.json.features.groups, true);
    console.log('ok groups: create, join, reconnect, public ids (bearer tokens never exposed)');

    /* validation + auth + hostile payloads */
    res = await call('POST', '/api/groups', { name: '', hostName: 'X' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.error, 'group_name_required');
    res = await call('POST', '/api/groups', { name: 'G', hostName: '' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.error, 'name_required');
    assert.strictEqual((await call('POST', '/api/groups/ZZZZZZ/join', { name: 'X' })).status, 404);
    assert.strictEqual((await call('GET', '/api/groups/ZZZZZZ')).status, 404);
    res = await call('POST', '/api/groups/' + code + '/join', { name: '' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.error, 'name_required');
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: anaId, preset: 'classic' });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error, 'not_host');
    // Public ids are not credentials: knowing the host's public id must not grant host powers.
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: pubHost, preset: 'classic' });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error, 'not_in_group');
    res = await call('POST', '/api/groups/' + code + '/answer', { playerId: 'nobody', qIndex: 0, raw: 0 });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error, 'not_in_group');

    // Unknown routes/methods reject cleanly.
    res = await call('GET', '/api/groups');
    assert.strictEqual(res.status, 405);
    assert.strictEqual(res.json.error, 'method_not_allowed');
    res = await call('GET', '/api/groups/' + code + '/start');
    assert.strictEqual(res.status, 405);
    assert.strictEqual(res.json.error, 'method_not_allowed');
    res = await call('POST', '/api/groups/' + code + '/nope', { playerId: hostId });
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.json.error, 'not_found');
    res = await call('POST', '/api/groups/' + code, { playerId: hostId });
    assert.strictEqual(res.status, 404);

    // Malformed/oversized bodies are rejected with JSON, not a dropped socket.
    res = await call('POST', '/api/groups', { name: 'x' });
    assert.strictEqual(res.status, 400);
    let rawRes = await fetch(base + '/api/groups', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x'.repeat(70000), hostName: 'a' })
    });
    assert.strictEqual(rawRes.status, 413, 'oversized body -> 413');
    assert.strictEqual((await rawRes.json()).error, 'too_large');
    rawRes = await fetch(base + '/api/groups', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad'
    });
    assert.strictEqual(rawRes.status, 400, 'malformed JSON -> 400');
    assert.strictEqual((await rawRes.json()).error, 'bad_request');
    rawRes = await fetch(base + '/api/groups/' + code + '/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad'
    });
    assert.strictEqual(rawRes.status, 400);
    assert.strictEqual((await rawRes.json()).error, 'bad_request');
    res = await call('POST', '/api/groups', {});
    assert.strictEqual(res.status, 400);

    // Names are cleaned and truncated.
    res = await call('POST', '/api/groups', { name: '<b>' + 'N'.repeat(80) + '</b>', hostName: '  A\u0000  B  ', preset: 'bogus' });
    assert.strictEqual(res.status, 201);
    assert.ok(res.json.group.name.length <= 48 && !/[<>]/.test(res.json.group.name), 'group name cleaned/truncated');
    assert.strictEqual(res.json.group.players[0].name, 'A B', 'host name cleaned');
    assert.strictEqual(res.json.group.preset, 'classic', 'unknown preset defaults to classic');
    console.log('ok validation: names, codes, hostile JSON, public-id spoofing rejected');

    /* session start */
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
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'classic' });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.json.error, 'session_active');
    const fullMix = [];

    let expected = { [pubHost]: 0, [pubAna]: 0 };

    for (let qi = 0; qi < 8; qi++) {
      res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
      group = res.json.group;
      assert.strictEqual(group.session.qIndex, qi);
      assert.strictEqual(group.session.phase, 'answer');
      assert.strictEqual(group.session.items.length, qi + 1, 'no future questions leaked');
      const ref = group.session.items[qi];
      const item = findItem(ref.kind, ref.id);
      fullMix.push(ref);
      const goodHost = qi % 2 === 0;
      const goodAna = qi % 2 === 1;
      const hostPts = expectedPts(ref.kind, item, goodHost);
      const anaPts = expectedPts(ref.kind, item, goodAna);
      const beforeHost = expected[pubHost];
      const beforeAna = expected[pubAna];
      expected[pubHost] += hostPts;
      expected[pubAna] += anaPts;

      // Bad raw payloads are rejected without being scored.
      if (ref.kind === 'mc') {
        for (const bad of [null, '', {}, []]) {
          res = await call('POST', '/api/groups/' + code + '/answer', { playerId: hostId, sessionId, qIndex: qi, raw: bad });
          assert.strictEqual(res.status, 400, 'MC rejects non-scalar raw ' + JSON.stringify(bad));
          assert.strictEqual(res.json.error, 'bad_answer');
        }
      } else if (ref.kind === 'rarity') {
        res = await call('POST', '/api/groups/' + code + '/answer', { playerId: hostId, sessionId, qIndex: qi, raw: { x: 1 } });
        assert.strictEqual(res.status, 400, 'rarity rejects object raw');
      } else if (ref.kind === 'mag') {
        res = await call('POST', '/api/groups/' + code + '/answer', { playerId: hostId, sessionId, qIndex: qi, raw: true });
        assert.strictEqual(res.status, 400, 'mag rejects boolean raw');
        res = await call('POST', '/api/groups/' + code + '/answer', { playerId: hostId, sessionId, qIndex: qi, raw: 'abc' });
        assert.strictEqual(res.status, 400, 'mag rejects unparseable raw');
        res = await call('POST', '/api/groups/' + code + '/answer', { playerId: hostId, sessionId, qIndex: qi, raw: item.answer, unitId: { x: 1 } });
        assert.strictEqual(res.status, 400, 'mag rejects non-string unitId');
      }

      // Host answers first (legacy payload shape: no unitId for mag).
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: hostId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodHost)
      });
      assert.strictEqual(res.status, 200, 'host answer accepted q' + qi + ' ' + JSON.stringify(res.json));

      // State must show who answered but NOT leak points/answers before reveal.
      res = await call('GET', '/api/groups/' + code + '?pid=' + anaId);
      const live = res.json.group.session;
      assert.deepStrictEqual(live.answeredIds, [pubHost]);
      assert.strictEqual(live.results[qi], undefined, 'no result leak before reveal');
      assert.strictEqual(live.totals[pubHost], beforeHost, 'no point leak before reveal (host)');
      assert.strictEqual(live.totals[pubAna], beforeAna, 'no point leak before reveal (ana)');
      assert.strictEqual(live.items.length, qi + 1);

      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: hostId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodHost)
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'already_answered');

      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId: 'wrong-session', qIndex: qi, raw: answerFor(ref.kind, item, goodAna)
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'stale_session');

      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi + 1, raw: answerFor(ref.kind, item, goodAna)
      });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'stale_question');

      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi, raw: answerFor(ref.kind, item, goodAna)
      });
      assert.strictEqual(res.status, 200, 'ana answer accepted q' + qi + ' ' + JSON.stringify(res.json));

      assert.strictEqual((await call('POST', '/api/groups/' + code + '/reveal', { playerId: anaId })).status, 403);
      assert.strictEqual((await call('POST', '/api/groups/' + code + '/next', { playerId: anaId })).status, 403);
      res = await call('POST', '/api/groups/' + code + '/next', { playerId: hostId });
      assert.strictEqual(res.status, 409);
      assert.strictEqual(res.json.error, 'wrong_phase');

      res = await call('POST', '/api/groups/' + code + '/reveal', { playerId: hostId });
      assert.strictEqual(res.status, 200);
      group = res.json.group;
      assert.strictEqual(group.session.phase, 'reveal');
      assert.strictEqual(group.session.results[qi][pubHost].pts, hostPts, 'host pts q' + qi);
      assert.strictEqual(group.session.results[qi][pubAna].pts, anaPts, 'ana pts q' + qi);
      assert.strictEqual(group.session.totals[pubHost], expected[pubHost]);
      assert.strictEqual(group.session.totals[pubAna], expected[pubAna]);
      if (ref.kind === 'rarity' && goodAna) {
        assert.ok(group.session.results[qi][pubAna].matched, 'matcher v2 matched the rarity answer');
      }
      assert.ok(!JSON.stringify(group).includes(hostId), 'reveal payload must not leak host token');
      assert.ok(!JSON.stringify(group).includes(anaId), 'reveal payload must not leak Ana token');

      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: anaId, sessionId, qIndex: qi, raw: 0
      });
      assert.strictEqual(res.status, 409, 'answering during reveal is refused');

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

    /* final leaderboard */
    assert.strictEqual(group.session.phase, 'done');
    assert.strictEqual(group.session.items.length, 8, 'full mix revealed at the end');
    assert.deepStrictEqual(group.session.items, fullMix);
    const maxTotal = Math.max(expected[pubHost], expected[pubAna]);
    const expectedWinners = [pubHost, pubAna].filter((id) => expected[id] === maxTotal).sort();
    assert.deepStrictEqual(group.session.winnerIds.slice().sort(), expectedWinners, 'winnerIds match top score');
    assert.strictEqual(group.session.totals[pubHost] + group.session.totals[pubAna],
      Object.values(group.session.results).reduce((sum, by) => sum + Object.values(by).reduce((s, x) => s + x.pts, 0), 0),
      'totals equal the sum of results');
    assert.ok(!JSON.stringify(group).includes(hostId));
    assert.ok(!JSON.stringify(group).includes(anaId));
    assert.notStrictEqual(hostId, undefined);
    console.log('ok live session: 8 synced prompts, hidden pre-reveal points, authoritative scores, matcher v2, winner');

    /* rematch: same mix, zeroed scores */
    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, rematch: true });
    assert.strictEqual(res.status, 200);
    group = res.json.group;
    assert.strictEqual(group.session.qIndex, 0);
    assert.strictEqual(group.session.phase, 'answer');
    assert.deepStrictEqual(group.session.totals, { [pubHost]: 0, [pubAna]: 0 });
    assert.deepStrictEqual(group.session.results, {});
    assert.strictEqual(group.session.items.length, 1);
    assert.deepStrictEqual(group.session.items[0], fullMix[0], 'rematch reuses the same mix');
    assert.notStrictEqual(group.session.id, sessionId, 'rematch is a new session id');

    res = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'naming' });
    assert.strictEqual(res.status, 409, 'still refuses to replace a live session');
    res = await call('POST', '/api/groups', { name: 'Mix presets', hostName: 'Host', preset: 'naming' });
    assert.strictEqual(res.status, 201);
    const code2 = res.json.code;
    const host2 = res.json.playerId;
    res = await call('POST', '/api/groups/' + code2 + '/start', { playerId: host2, preset: 'naming' });
    assert.strictEqual(res.status, 200);
    group = res.json.group;
    assert.strictEqual(group.session.preset, 'naming');
    assert.strictEqual(group.session.qIndex, 0);
    assert.strictEqual(group.session.phase, 'answer');
    const namingMix = groups.groups.get(code2).session.mix;
    assert.strictEqual(namingMix.filter((x) => x.kind === 'rarity').length, 4, 'naming preset has 4 rarity prompts');
    assert.strictEqual(namingMix.filter((x) => x.kind === 'mc').length, 2);
    assert.strictEqual(namingMix.filter((x) => x.kind === 'mag').length, 2);
    console.log('ok rematch (same mix, zeroed totals) + new mix preset + active-session guard');

    /* tie leaderboard */
    res = await call('POST', '/api/groups', { name: 'Tie room', hostName: 'Host' });
    const code3 = res.json.code;
    const host3 = res.json.playerId;
    const pubHost3 = res.json.group.selfId;
    res = await call('POST', '/api/groups/' + code3 + '/join', { name: 'Guest' });
    const guest3 = res.json.playerId;
    const pubGuest3 = res.json.group.selfId;
    res = await call('POST', '/api/groups/' + code3 + '/start', { playerId: host3, preset: 'classic' });
    assert.strictEqual(res.status, 200);
    const session3 = res.json.group.session.id;
    for (let qi = 0; qi < 8; qi++) {
      res = await call('GET', '/api/groups/' + code3 + '?pid=' + host3);
      const ref = res.json.group.session.items[qi];
      const item = findItem(ref.kind, ref.id);
      const wrong = ref.kind === 'mc' ? (item.correct + 1) % item.options.length
        : (ref.kind === 'mag' ? item.answer * 100 : 'zzzzzz');
      assert.strictEqual((await call('POST', '/api/groups/' + code3 + '/answer', { playerId: host3, sessionId: session3, qIndex: qi, raw: wrong })).status, 200);
      assert.strictEqual((await call('POST', '/api/groups/' + code3 + '/answer', { playerId: guest3, sessionId: session3, qIndex: qi, raw: wrong })).status, 200);
      assert.strictEqual((await call('POST', '/api/groups/' + code3 + '/reveal', { playerId: host3 })).status, 200);
      res = await call('POST', '/api/groups/' + code3 + '/next', { playerId: host3 });
      assert.strictEqual(res.status, 200);
    }
    group = res.json.group;
    assert.strictEqual(group.session.phase, 'done');
    assert.deepStrictEqual(group.session.totals, { [pubHost3]: 0, [pubGuest3]: 0 });
    assert.deepStrictEqual(group.session.winnerIds.slice().sort(), [pubHost3, pubGuest3].sort(), 'all-zero tie lists both winners');
    console.log('ok tie leaderboard: all tied players are winners');
  });
}

/* ---------------- 4. estimate units in a live group answer ---------------- */
function findConvertibleMagMix(store) {
  for (const [code, g] of store.groups) {
    if (!g.session || !Array.isArray(g.session.mix)) continue;
    for (let qi = 0; qi < g.session.mix.length; qi++) {
      const ref = g.session.mix[qi];
      if (ref.kind !== 'mag') continue;
      const item = findItem('mag', ref.id);
      if (item && L.unitsForItem(item).length) return { code, group: g, qi, item };
    }
  }
  return null;
}

async function checkLiveUnitAnswers() {
  await withServer({}, async ({ call, groups }) => {
    let setup = null;
    for (let attempt = 0; attempt < 120 && !setup; attempt++) {
      const res = await call('POST', '/api/groups', { name: 'Units room', hostName: 'Host', preset: 'classic' });
      assert.strictEqual(res.status, 201);
      const code = res.json.code;
      const hostId = res.json.playerId;
      const started = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'classic' });
      assert.strictEqual(started.status, 200);
      const found = findConvertibleMagMix(groups);
      if (found && found.code === code) setup = Object.assign({ hostId, pubHost: started.json.group.selfId, sessionId: started.json.group.session.id }, found);
    }
    assert.ok(setup, 'found a group session with a convertible estimate question');
    const { code, hostId, pubHost, sessionId, qi: targetQi, item } = setup;
    const base = L.itemBaseUnit(item);
    assert.ok(base, 'convertible item has canonical base unit');

    // Advance to the target estimate question.
    for (let qi = 0; qi < targetQi; qi++) {
      let res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
      const ref = res.json.group.session.items[qi];
      const it = findItem(ref.kind, ref.id);
      res = await call('POST', '/api/groups/' + code + '/answer', {
        playerId: hostId, sessionId, qIndex: qi, raw: answerFor(ref.kind, it, true)
      });
      assert.strictEqual(res.status, 200);
      res = await call('POST', '/api/groups/' + code + '/reveal', { playerId: hostId });
      assert.strictEqual(res.status, 200);
      res = await call('POST', '/api/groups/' + code + '/next', { playerId: hostId });
      assert.strictEqual(res.status, 200);
    }

    let res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
    assert.strictEqual(res.json.group.session.qIndex, targetQi);
    const ref = res.json.group.session.items[targetQi];
    assert.strictEqual(ref.kind, 'mag');
    assert.strictEqual(ref.id, item.id);
    const earlierTotal = res.json.group.session.totals[pubHost] || 0;

    // Invalid unit payloads are rejected without consuming the question.
    res = await call('POST', '/api/groups/' + code + '/answer', {
      playerId: hostId, sessionId, qIndex: targetQi, raw: 'abc', unitId: base
    });
    assert.strictEqual(res.status, 400);
    res = await call('POST', '/api/groups/' + code + '/answer', {
      playerId: hostId, sessionId, qIndex: targetQi, raw: item.answer, unitId: { bad: true }
    });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.json.error, 'bad_answer');

    // Submit the correct answer in a different supported unit; server converts to canonical.
    const units = L.unitsForItem(item);
    const altUnit = units.find((u) => u !== base);
    assert.ok(altUnit, 'convertible item has an alternate unit');
    const entered = L.convertUnit(item.answer, base, altUnit);
    res = await call('POST', '/api/groups/' + code + '/answer', {
      playerId: hostId, sessionId, qIndex: targetQi, raw: entered, unitId: altUnit
    });
    assert.strictEqual(res.status, 200, 'unit answer accepted: ' + JSON.stringify(res.json));

    // Polling before reveal must still hide the stored answer/points.
    res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
    assert.strictEqual(res.json.group.session.results[targetQi], undefined);
    assert.strictEqual(res.json.group.session.totals[pubHost], earlierTotal, 'current question points stay hidden before reveal');

    res = await call('POST', '/api/groups/' + code + '/reveal', { playerId: hostId });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.group.session.totals[pubHost], earlierTotal + 5, 'revealed total adds 5 for the converted answer');
    const stored = res.json.group.session.results[targetQi][pubHost];
    assert.strictEqual(stored.pts, 5, 'converted guess scored perfect');
    assert.strictEqual(stored.unitId, altUnit, 'stored answer keeps entered unit');
    assert.strictEqual(stored.entered, entered, 'stored answer keeps entered value');
    const rel = Math.abs(stored.guess - item.answer) / item.answer;
    assert.ok(rel < 1e-9, 'canonical guess matches item answer within float tolerance: ' + stored.guess + ' vs ' + item.answer);
    assert.ok(!('playerId' in stored));
    console.log('ok live units: group estimate answer with unitId converts + stores entered value/unit for reveal');
  });
}

/* ---------------- 5. TTL + player limit ---------------- */
async function checkTtlAndLimits() {
  let fakeNow = 1_000_000;
  const store = createGroupsStore({ ttlMs: 5000, now: () => fakeNow, autoSweep: false });
  await withServer({ groupsStore: store }, async ({ call }) => {
    let res = await call('POST', '/api/groups', { name: 'TTL room', hostName: 'Host' });
    assert.strictEqual(res.status, 201);
    const code = res.json.code;
    const hostId = res.json.playerId;
    assert.strictEqual((await call('GET', '/api/health')).json.groups, 1);

    // Polling refreshes seenAt without changing updatedAt.
    fakeNow += 4000;
    res = await call('GET', '/api/groups/' + code + '?pid=' + hostId);
    assert.strictEqual(res.status, 200);
    fakeNow += 4000; // 8 s since creation, only 4 s since last poll
    assert.strictEqual((await call('GET', '/api/groups/' + code + '?pid=' + hostId)).status, 200, 'polling refreshes TTL');
    // Host token can still act after >TTL since creation because seenAt was refreshed.
    assert.strictEqual((await call('POST', '/api/groups/' + code + '/start', { playerId: hostId })).status, 200);

    fakeNow += 5001;
    res = await call('GET', '/api/groups/' + code);
    assert.strictEqual(res.status, 404, 'expired group is gone');
    assert.strictEqual((await call('GET', '/api/health')).json.groups, 0, 'expired groups removed from health count');

    // Health cleanup also prunes without a GET.
    res = await call('POST', '/api/groups', { name: 'TTL room 2', hostName: 'Host' });
    const code2 = res.json.code;
    assert.strictEqual((await call('GET', '/api/health')).json.groups, 1);
    fakeNow += 6000;
    const health = await call('GET', '/api/health');
    assert.strictEqual(health.json.groups, 0, 'health answers with live group count after cleanup');
    assert.strictEqual((await call('POST', '/api/groups/' + code2 + '/join', { name: 'X' })).status, 404);
  });
  console.log('ok TTL: 12h-style inactivity window, polling refresh, expiry + health cleanup');

  await withServer({}, async ({ call }) => {
    let res = await call('POST', '/api/groups', { name: 'Big room', hostName: 'Host' });
    assert.strictEqual(res.status, 201);
    const code = res.json.code;
    const players = [];
    for (let i = 1; i < 40; i++) {
      res = await call('POST', '/api/groups/' + code + '/join', { name: 'P' + i });
      assert.strictEqual(res.status, 201, 'join #' + i + ' accepted');
      players.push(res.json.playerId);
      assert.strictEqual(res.json.group.players.length, i + 1);
    }
    res = await call('POST', '/api/groups/' + code + '/join', { name: 'Overflow' });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.json.error, 'group_full');
    // Reconnecting an existing player still works when the room is full.
    res = await call('POST', '/api/groups/' + code + '/join', { playerId: players[0], name: 'P1 back' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.group.players.length, 40);
  });
  console.log('ok limits: 40 players max, group_full, reconnect still allowed');
}

/* ---------------- 6. request logging privacy ---------------- */
async function checkLoggingPrivacy() {
  const captured = [];
  const logger = {
    debug() {},
    warn() {},
    error() {},
    info(msg, fields) { captured.push(Object.assign({ msg }, fields)); }
  };
  const secretAnswer = 'super-secret-answer-value';
  await withServer({ logger }, async ({ base, call }) => {
    const created = await call('POST', '/api/groups', { name: 'Log room', hostName: 'Host', preset: 'naming' });
    assert.strictEqual(created.status, 201);
    const code = created.json.code;
    const hostId = created.json.playerId;
    const joined = await call('POST', '/api/groups/' + code + '/join', { name: 'Guest' });
    const guestId = joined.json.playerId;
    const started = await call('POST', '/api/groups/' + code + '/start', { playerId: hostId, preset: 'naming' });
    assert.strictEqual(started.status, 200);
    const sessionId = started.json.group.session.id;
    // Naming q0 is a rarity prompt: an arbitrary answer string is accepted and stored.
    const answered = await call('POST', '/api/groups/' + code + '/answer', {
      playerId: hostId, sessionId, qIndex: 0, raw: secretAnswer
    });
    assert.strictEqual(answered.status, 200);
    const poll = await call('GET', '/api/groups/' + code + '?pid=' + hostId + '&token=query-secret');
    assert.strictEqual(poll.status, 200);
    const join2 = await fetch(base + '/api/groups/' + code + '/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: guestId, name: 'Guest' })
    });
    assert.strictEqual(join2.status, 200);
    await join2.json();
    for (let i = 0; i < 60 && !captured.some((e) => e.msg === 'request' && e.path === '/api/groups/' + code); i++) await sleep(10);
    // Tokens must never leak into captured logs either.
    const serializedNow = JSON.stringify(captured);
    assert.ok(!serializedNow.includes(hostId) && !serializedNow.includes(guestId), 'bearer tokens are never logged');
  });
  const requests = captured.filter((e) => e.msg === 'request');
  assert.ok(requests.length >= 4, 'request logs captured');
  for (const entry of requests) {
    assert.ok(!String(entry.path).includes('?'), 'query string stripped from logged path: ' + entry.path);
    assert.ok(!('headers' in entry) && !('body' in entry) && !('query' in entry), 'logs never include headers/body/query');
  }
  const serialized = JSON.stringify(captured);
  assert.ok(!serialized.includes(secretAnswer), 'answer text is never logged');
  assert.ok(!serialized.includes('query-secret'), 'query token is never logged');
  assert.ok(!serialized.includes('?pid='), 'pid query is never logged');
  assert.ok(requests.some((e) => e.path === '/api/groups'), 'create logged by pathname');
  assert.ok(requests.some((e) => e.path.endsWith('/answer')), 'answer logged by pathname');
  console.log('ok logging: group requests log method/path/status only — no pid tokens, queries or answer text');
}

async function main() {
  checkClientWiring();
  checkScoreAnswerUnits();
  await checkRoomsAndSession();
  await checkLiveUnitAnswers();
  await checkTtlAndLimits();
  await checkLoggingPrivacy();
  console.log('GROUPS-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
