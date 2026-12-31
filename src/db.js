/* Saber — custom backend persistence layer (zero npm dependencies).
   Uses Node's built-in node:sqlite (DatabaseSync) and applies versioned SQL
   migrations from src/migrations/*.sql at startup. All application data —
   accounts, sessions, OAuth transactions, scores/progress, suggestions,
   custom presets, tournaments, groups and finished group matches — is stored
   in one SQLite database (memory in tests, file on disk in production). */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function nowIso(ms) {
  return new Date(ms == null ? Date.now() : ms).toISOString();
}

function newId() {
  return crypto.randomBytes(16).toString('hex');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function parseJson(raw, fallback) {
  if (raw == null) return fallback;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed == null ? fallback : parsed;
  } catch (err) {
    return fallback;
  }
}

function listMigrations() {
  let entries;
  try {
    entries = fs.readdirSync(MIGRATIONS_DIR);
  } catch (err) {
    return [];
  }
  return entries
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort()
    .map((name) => ({
      version: Number(String(name).split('_')[0]),
      name,
      sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8')
    }));
}

function applyMigrations(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (' +
    'version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)'
  );
  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((row) => Number(row.version)));
  const migrations = listMigrations();
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, nowIso());
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
      throw err;
    }
  }
  return migrations.length;
}

/* Opens (and migrates) the custom backend database. `path` may be ':memory:'
   or a filesystem path; parent directories are created for file databases.
   Open failures include path/user/permission diagnostics for operators. */
function openDatabase(options) {
  const opts = options || {};
  const dbPath = opts.path || ':memory:';
  const memory = dbPath === ':memory:';
  const dir = memory ? ':memory:' : path.dirname(dbPath);
  try {
    if (!memory) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    if (!memory) {
      try { db.exec('PRAGMA journal_mode = WAL'); } catch (err) { /* ignore */ }
      try { db.exec('PRAGMA synchronous = NORMAL'); } catch (err) { /* ignore */ }
    }
    applyMigrations(db);
    return db;
  } catch (err) {
    let diagnostics = '';
    if (!memory) {
      let dirStat = 'unknown';
      try {
        const st = fs.statSync(dir);
        dirStat = `uid=${st.uid} gid=${st.gid} mode=${(st.mode & 0o777).toString(8)}`;
      } catch (statErr) {
        dirStat = 'stat_error=' + (statErr.code || statErr.message);
      }
      let writable = 'unknown';
      try {
        fs.accessSync(dir, fs.constants.W_OK);
        writable = 'yes';
      } catch (accessErr) {
        writable = 'no:' + (accessErr.code || accessErr.message);
      }
      diagnostics = ` [path=${dbPath} uid=${typeof process.getuid === 'function' ? process.getuid() : '-'} dir=${dir} ${dirStat} writable=${writable}]`;
    }
    const wrapped = new Error((err && err.message ? err.message : String(err)) + diagnostics);
    wrapped.cause = err;
    throw wrapped;
  }
}

function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
    throw err;
  }
}

module.exports = {
  MIGRATIONS_DIR,
  nowIso,
  newId,
  sha256Hex,
  parseJson,
  listMigrations,
  applyMigrations,
  openDatabase,
  withTransaction
};
