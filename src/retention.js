/* Saber — retention cleanup for stale rows (GDPR storage limitation).

   Concrete schedule (kept in sync with src/legal.js and docs/LEGAL_PRIVACY.md):
   - sessions: expire after 30 days; expired rows deleted
   - oauth_transactions: expire after 10 minutes; expired rows deleted
   - groups: 12 hours of inactivity (existing groups store sweep + expired rows)
   - group_matches: finished snapshots deleted 30 days after creation
   - question_suggestions: pending/rejected deleted after 12 months;
     approved deleted after 24 months
   - users: accounts inactive for 24 months (no login/session/sync activity) are
     deleted with their cascaded data; account-linked suggestions deleted too

   `runRetentionCleanup(db, { now })` is safe to call repeatedly and returns
   per-category deletion counts. `createMaintenanceScheduler` wraps it for the
   server interval. */
'use strict';

const { nowIso } = require('./db');

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION = {
  sessionDays: 30,
  oauthTransactionMinutes: 10,
  groupInactivityHours: 12,
  groupMatchesDays: 30,
  suggestionPendingDays: 365,
  suggestionApprovedDays: 730,
  inactiveAccountDays: 730
};
const DEFAULT_MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000; // every 6 hours

function cutoffIso(nowMs, amount, unitMs) {
  return nowIso(nowMs - amount * unitMs);
}

function changed(result) {
  if (!result) return 0;
  if (typeof result.changes === 'number') return result.changes;
  if (typeof result.rowCount === 'number') return result.rowCount;
  return 0;
}

async function countActivity(db, sql, params) {
  const row = await db.get(sql, params);
  if (!row) return 0;
  const value = row.n != null ? row.n : row.count;
  return Number(value) || 0;
}

async function runRetentionCleanup(db, options) {
  const opts = options || {};
  if (!db) throw new Error('runRetentionCleanup requires a db');
  const nowMs = typeof opts.now === 'function' ? opts.now() : (typeof opts.now === 'number' ? opts.now : Date.now());
  const stamp = nowIso(nowMs);
  const counts = {
    expiredSessions: 0,
    expiredOauthTransactions: 0,
    expiredGroups: 0,
    staleGroupMatches: 0,
    staleSuggestions: 0,
    inactiveAccounts: 0,
    inactiveAccountSuggestions: 0
  };

  // 1) Expired auth rows.
  counts.expiredSessions = changed(await db.run('DELETE FROM sessions WHERE expires_at <= ?', [stamp]));
  counts.expiredOauthTransactions = changed(await db.run('DELETE FROM oauth_transactions WHERE expires_at <= ?', [stamp]));

  // 2) Expired live group rooms (the in-memory store has its own sweep too).
  counts.expiredGroups = changed(await db.run('DELETE FROM groups WHERE expires_at <= ?', [stamp]));

  // 3) Finished group match snapshots are kept 30 days, then deleted.
  const matchCutoff = cutoffIso(nowMs, RETENTION.groupMatchesDays, DAY_MS);
  counts.staleGroupMatches = changed(await db.run('DELETE FROM group_matches WHERE created_at <= ?', [matchCutoff]));

  // 4) Suggestions: pending/rejected 12 months, approved 24 months.
  const pendingCutoff = cutoffIso(nowMs, RETENTION.suggestionPendingDays, DAY_MS);
  const approvedCutoff = cutoffIso(nowMs, RETENTION.suggestionApprovedDays, DAY_MS);
  counts.staleSuggestions += changed(await db.run(
    "DELETE FROM question_suggestions WHERE status IN ('pending', 'rejected') AND created_at <= ?",
    [pendingCutoff]
  ));
  counts.staleSuggestions += changed(await db.run(
    "DELETE FROM question_suggestions WHERE status = 'approved' AND created_at <= ?",
    [approvedCutoff]
  ));

  // 5) Inactive accounts: 24 months without login, session, sync or settings
  // activity. Deleting the user cascades sessions/daily_results/runs/settings/
  // presets/tournaments; account-linked suggestions are deleted explicitly
  // (the FK is ON DELETE SET NULL, which would otherwise retain free text).
  const accountCutoff = cutoffIso(nowMs, RETENTION.inactiveAccountDays, DAY_MS);
  const candidates = await db.all('SELECT id FROM users WHERE updated_at <= ?', [accountCutoff]);
  for (const candidate of candidates) {
    const userId = candidate.id;
    const activityChecks = [
      'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND last_seen_at > ?',
      'SELECT COUNT(*) AS n FROM daily_results WHERE user_id = ? AND updated_at > ?',
      'SELECT COUNT(*) AS n FROM runs WHERE user_id = ? AND created_at > ?',
      'SELECT COUNT(*) AS n FROM user_settings WHERE user_id = ? AND updated_at > ?',
      'SELECT COUNT(*) AS n FROM user_presets WHERE user_id = ? AND updated_at > ?',
      'SELECT COUNT(*) AS n FROM tournaments WHERE user_id = ? AND updated_at > ?'
    ];
    let active = false;
    for (const sql of activityChecks) {
      if (await countActivity(db, sql, [userId, accountCutoff]) > 0) {
        active = true;
        break;
      }
    }
    if (active) continue;
    counts.inactiveAccountSuggestions += changed(await db.run('DELETE FROM question_suggestions WHERE user_id = ?', [userId]));
    counts.inactiveAccounts += changed(await db.run('DELETE FROM users WHERE id = ?', [userId]));
  }

  return counts;
}

function createMaintenanceScheduler(options) {
  const opts = options || {};
  const db = opts.db;
  const logger = opts.logger || null;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const intervalMs = Number(opts.intervalMs) > 0 ? Number(opts.intervalMs) : DEFAULT_MAINTENANCE_INTERVAL_MS;
  let timer = null;
  let running = null;

  function runNow() {
    if (!db) return Promise.resolve(null);
    if (running) return running;
    running = runRetentionCleanup(db, { now })
      .then((counts) => {
        if (logger && typeof logger.info === 'function') {
          logger.info('retention cleanup', counts);
        }
        return counts;
      })
      .catch((err) => {
        if (logger && typeof logger.warn === 'function') {
          logger.warn('Saber: retention cleanup failed: ' + (err && err.message ? err.message : err));
        }
        return null;
      })
      .finally(() => { running = null; });
    return running;
  }

  function start() {
    if (timer || !db) return;
    timer = setInterval(() => { runNow(); }, intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { runNow, start, stop, intervalMs };
}

module.exports = {
  DAY_MS,
  RETENTION,
  DEFAULT_MAINTENANCE_INTERVAL_MS,
  runRetentionCleanup,
  createMaintenanceScheduler
};
