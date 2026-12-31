/* Node tests for retention/deletion cleanup of stale rows (src/retention.js)
   and the account-deletion UGC cleanup (src/auth.js / src/groups.js).
   Uses the in-process pg-mem engine. Run: node tests/retention.test.js */
'use strict';

const assert = require('assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { openDatabase, nowIso } = require(path.join(ROOT, 'src', 'db.js'));
const { runRetentionCleanup, createMaintenanceScheduler, RETENTION, DAY_MS } = require(path.join(ROOT, 'src', 'retention.js'));
const { createGroupsStore } = require(path.join(ROOT, 'src', 'groups.js'));

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (ms) => nowIso(NOW - ms);
const inFuture = (ms) => nowIso(NOW + ms);

async function insertUser(db, id, stamp) {
  await db.run(
    'INSERT INTO users (id, google_sub, email, email_verified, display_name, avatar_url, locale, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, 'sub-' + id, id + '@example.com', 1, 'User ' + id, null, 'en', stamp, stamp]
  );
}

async function insertSession(db, user, hash, lastSeen, expiresAt) {
  await db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)',
    [hash, user, lastSeen, lastSeen, expiresAt]
  );
}

async function insertOauth(db, id, expiresAt) {
  await db.run(
    'INSERT INTO oauth_transactions (id, state_hash, pkce_verifier, nonce_hash, return_to, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, 'state-' + id, 'verifier', 'nonce-' + id, '/', ago(DAY_MS), expiresAt]
  );
}

async function insertGroup(db, code, expiresAt) {
  await db.run(
    'INSERT INTO groups (code, state_json, created_at, updated_at, seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [code, JSON.stringify({ code: code, players: [] }), ago(DAY_MS), ago(DAY_MS), ago(DAY_MS), expiresAt]
  );
}

async function insertMatch(db, sessionId, createdAt) {
  await db.run(
    'INSERT INTO group_matches (code, session_id, preset, started_at, done_at, player_count, players_json, results_json, totals_json, winner_ids_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ['ABC123', sessionId, 'classic', createdAt, createdAt, 2, JSON.stringify([{ id: 'p1', name: 'Alex' }]), '{}', '{}', '[]', createdAt]
  );
}

async function insertSuggestion(db, userId, text, status, createdAt) {
  await db.run(
    'INSERT INTO question_suggestions (user_id, prompt_id, suggestion, lang, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, 'rar-01', text, 'en', status, createdAt]
  );
  return db.get('SELECT id FROM question_suggestions WHERE suggestion = ?', [text]);
}

async function insertDaily(db, userId, date, updatedAt) {
  await db.run(
    'INSERT INTO daily_results (user_id, date, preset, score, max_score, marks_json, items_json, answers_json, fun, repair_json, client_updated_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)',
    [userId, date, 'classic', 20, 40, '[]', '[]', '[]', updatedAt, updatedAt]
  );
}

async function insertRun(db, userId, clientId, createdAt) {
  await db.run(
    'INSERT INTO runs (user_id, client_id, date, mode, preset, score, max_score, fun, client_updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)',
    [userId, clientId, '2026-12-30', 'daily', 'classic', 20, 40, createdAt, createdAt]
  );
}

async function testCleanup() {
  const db = openDatabase({ path: ':memory:' });
  await db.ready;
  try {
    // Users: inactive (old login + no recent activity), active-via-recent-run,
    // active-via-recent-daily, fresh.
    await insertUser(db, 'inactive', ago((RETENTION.inactiveAccountDays + 10) * DAY_MS));
    await insertUser(db, 'active-run', ago((RETENTION.inactiveAccountDays + 10) * DAY_MS));
    await insertUser(db, 'active-daily', ago((RETENTION.inactiveAccountDays + 10) * DAY_MS));
    await insertUser(db, 'fresh', ago(10 * DAY_MS));

    await insertSession(db, 'inactive', 'sess-expired', ago(800 * DAY_MS), ago(790 * DAY_MS));
    await insertSession(db, 'fresh', 'sess-fresh', ago(DAY_MS), inFuture(20 * DAY_MS));
    await insertSession(db, 'active-run', 'sess-old-active', ago(5 * DAY_MS), inFuture(20 * DAY_MS));

    await insertOauth(db, 'oauth-expired', ago(60 * 1000));
    await insertOauth(db, 'oauth-fresh', inFuture(5 * 60 * 1000));

    await insertGroup(db, 'OLDGRP', ago(60 * 60 * 1000));
    await insertGroup(db, 'NEWGRP', inFuture(6 * 60 * 60 * 1000));

    // Group matches: 31 days old deleted, 29 days old kept.
    await insertMatch(db, 'match-old', ago(31 * DAY_MS));
    await insertMatch(db, 'match-fresh', ago(29 * DAY_MS));

    // Suggestions retention + account linkage.
    const sPendingOld = await insertSuggestion(db, null, 'pending-old', 'pending', ago(366 * DAY_MS));
    const sPendingFresh = await insertSuggestion(db, null, 'pending-fresh', 'pending', ago(100 * DAY_MS));
    const sRejectedOld = await insertSuggestion(db, null, 'rejected-old', 'rejected', ago(400 * DAY_MS));
    const sApprovedOld = await insertSuggestion(db, null, 'approved-old', 'approved', ago(731 * DAY_MS));
    const sApprovedFresh = await insertSuggestion(db, null, 'approved-fresh', 'approved', ago(400 * DAY_MS));
    const sInactiveUser = await insertSuggestion(db, 'inactive', 'inactive-user-suggestion', 'pending', ago(10 * DAY_MS));
    const sActiveUser = await insertSuggestion(db, 'active-run', 'active-user-suggestion', 'pending', ago(10 * DAY_MS));

    await insertDaily(db, 'inactive', '2024-01-01', ago(800 * DAY_MS));
    await insertRun(db, 'inactive', 'run-old', ago(800 * DAY_MS));
    await insertRun(db, 'active-run', 'run-recent', ago(10 * DAY_MS));
    await insertDaily(db, 'active-daily', '2026-12-20', ago(10 * DAY_MS));
    await db.run('INSERT INTO user_settings (user_id, lang, mix, client_updated_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['fresh', 'en', 'classic', ago(DAY_MS), ago(DAY_MS)]);
    await db.run('INSERT INTO user_presets (user_id, id, slug, name_en, name_es, categories_json, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', ['fresh', 'custom-a', 'custom-a', 'A', 'A', '["*"]', '{}', ago(DAY_MS), ago(DAY_MS)]);
    await db.run('INSERT INTO tournaments (user_id, id, name_en, name_es, preset_id, category, days, start_date, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ['fresh', 'tour-a', 'T', 'T', 'classic', 'all', 3, null, '{}', ago(DAY_MS), ago(DAY_MS)]);

    const counts = await runRetentionCleanup(db, { now: NOW });
    assert.strictEqual(counts.expiredSessions, 1, 'only expired session deleted (old last_seen but unexpired kept)');
    assert.strictEqual(counts.expiredOauthTransactions, 1);
    assert.strictEqual(counts.expiredGroups, 1);
    assert.strictEqual(counts.staleGroupMatches, 1);
    assert.strictEqual(counts.staleSuggestions, 3, 'pending-old + rejected-old + approved-old deleted; approved-fresh and pending-fresh kept');
    assert.strictEqual(counts.inactiveAccounts, 1, 'only fully inactive account purged');
    assert.strictEqual(counts.inactiveAccountSuggestions, 1, 'suggestion linked to inactive account deleted rather than orphaned');

    // Expired rows gone, fresh kept.
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?', ['sess-expired'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?', ['sess-fresh'])).n, 1);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM oauth_transactions WHERE id = ?', ['oauth-expired'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM oauth_transactions WHERE id = ?', ['oauth-fresh'])).n, 1);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM groups WHERE code = ?', ['OLDGRP'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM groups WHERE code = ?', ['NEWGRP'])).n, 1);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM group_matches WHERE session_id = ?', ['match-old'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM group_matches WHERE session_id = ?', ['match-fresh'])).n, 1);

    for (const id of [sPendingOld.id, sRejectedOld.id, sApprovedOld.id, sInactiveUser.id]) {
      assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM question_suggestions WHERE id = ?', [id])).n, 0, 'stale/deleted suggestion gone: ' + id);
    }
    for (const id of [sPendingFresh.id, sApprovedFresh.id, sActiveUser.id]) {
      assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM question_suggestions WHERE id = ?', [id])).n, 1, 'kept suggestion remains: ' + id);
    }

    // Inactive user cascaded; active users remain.
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM users WHERE id = ?', ['inactive'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', ['inactive'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM daily_results WHERE user_id = ?', ['inactive'])).n, 0);
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM runs WHERE user_id = ?', ['inactive'])).n, 0);
    for (const id of ['active-run', 'active-daily', 'fresh']) {
      assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM users WHERE id = ?', [id])).n, 1, 'active user kept: ' + id);
    }

    // Second run is a no-op.
    const again = await runRetentionCleanup(db, { now: NOW });
    assert.deepStrictEqual(again, {
      expiredSessions: 0,
      expiredOauthTransactions: 0,
      expiredGroups: 0,
      staleGroupMatches: 0,
      staleSuggestions: 0,
      inactiveAccounts: 0,
      inactiveAccountSuggestions: 0
    });

    // Scheduler wrapper runs cleanup and returns counts, supports start/stop.
    const scheduler = createMaintenanceScheduler({ db, now: () => NOW, intervalMs: 60000 });
    const schedCounts = await scheduler.runNow();
    assert.strictEqual(schedCounts.inactiveAccounts, 0);
    scheduler.start();
    scheduler.stop();
    console.log('ok retention cleanup: sessions/oauth/groups/group_matches/suggestions/inactive accounts + idempotence');
  } finally {
    await db.close();
  }
}

async function testGroupsStoreMatchCleanup() {
  const db = openDatabase({ path: ':memory:' });
  await db.ready;
  try {
    const fakeNow = Date.parse('2026-12-31T12:00:00.000Z');
    await insertMatch(db, 'store-old-match', nowIso(fakeNow - 31 * DAY_MS));
    await insertMatch(db, 'store-fresh-match', nowIso(fakeNow - 29 * DAY_MS));
    const store = createGroupsStore({ db, now: () => fakeNow, autoSweep: false });
    await store.ready;
    await store.cleanup();
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM group_matches WHERE session_id = ?', ['store-old-match'])).n, 0, 'store cleanup deletes 30+ day snapshots');
    assert.strictEqual((await db.get('SELECT COUNT(*) AS n FROM group_matches WHERE session_id = ?', ['store-fresh-match'])).n, 1, 'fresh snapshot kept');
    store.stop();
    console.log('ok groups store cleanup: stale group_matches rows deleted with the 30-day retention');
  } finally {
    await db.close();
  }
}

async function main() {
  await testCleanup();
  await testGroupsStoreMatchCleanup();
  console.log('RETENTION-TESTS-OK');
}

main().catch((err) => { console.error(err); process.exit(1); });
