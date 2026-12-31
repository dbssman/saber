/* Saber — custom backend persistence layer.
   Production uses PostgreSQL (Railway Postgres service, DATABASE_URL) through
   the `pg` driver with versioned SQL migrations from src/migrations/*.sql.
   Development/tests without DATABASE_URL use an in-process Postgres-compatible
   engine (pg-mem, devDependency) so the same SQL/API runs everywhere. */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed == null ? fallback : parsed;
  } catch (err) {
    return fallback;
  }
}

/* Converts '?' positional placeholders to PostgreSQL '$1, $2, ...' while
   respecting single-quoted SQL literals (our SQL never uses ? outside literals). */
function toPg(sql) {
  const input = String(sql);
  let out = '';
  let index = 0;
  let inQuote = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'") {
      out += ch;
      if (inQuote && input[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inQuote = !inQuote;
      }
      continue;
    }
    if (ch === '?' && !inQuote) {
      index += 1;
      out += '$' + index;
      continue;
    }
    out += ch;
  }
  return out;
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

function splitStatements(sql) {
  const withoutComments = String(sql)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
  return withoutComments.split(';').map((s) => s.trim()).filter(Boolean);
}

async function applyMigrations(runQuery) {
  const existing = await runQuery(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations'"
  );
  if (!existing.rows || !existing.rows.length) {
    await runQuery(
      'CREATE TABLE IF NOT EXISTS schema_migrations (' +
      'version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)'
    );
  }
  const appliedRows = await runQuery('SELECT version FROM schema_migrations');
  const applied = new Set((appliedRows.rows || []).map((row) => Number(row.version)));
  const migrations = listMigrations();
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    await runQuery('BEGIN');
    try {
      for (const statement of splitStatements(migration.sql)) {
        await runQuery(statement);
      }
      await runQuery('INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)', [
        migration.version,
        migration.name,
        nowIso()
      ]);
      await runQuery('COMMIT');
    } catch (err) {
      try { await runQuery('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
      throw err;
    }
  }
  return migrations.length;
}

function makeExecutor(queryFn) {
  async function query(sql, params) {
    const result = await queryFn(toPg(sql), Array.isArray(params) ? params : []);
    return result;
  }
  return {
    query,
    async all(sql, params) {
      return (await query(sql, params)).rows || [];
    },
    async get(sql, params) {
      const rows = (await query(sql, params)).rows || [];
      return rows[0] || null;
    },
    async run(sql, params) {
      const result = await query(sql, params);
      return { changes: result.rowCount || 0, rowCount: result.rowCount || 0, rows: result.rows || [] };
    }
  };
}

function sslFor(url) {
  const raw = String(url || '');
  const explicit = String(process.env.DATABASE_SSL || process.env.PGSSLMODE || '').trim().toLowerCase();
  if (explicit === 'require' || explicit === '1' || explicit === 'true' || /[?&]sslmode=require\b/i.test(raw)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

/* Process-local registry for named pg-mem databases (used by tests/dev to
   simulate a persistent database across server instances). */
const memoryDatabases = new Map();

function createMemoryPool(name) {
  let pgMem;
  try {
    pgMem = require('pg-mem');
  } catch (err) {
    throw new Error('DATABASE_URL is not set and pg-mem is unavailable (install devDependencies or set DATABASE_URL)');
  }
  const key = name || ':memory:';
  // ':memory:' gets a fresh engine per open; named paths are shared in-process
  // so tests can simulate a persistent database across server restarts.
  const shared = key !== ':memory:';
  let memDb = shared ? memoryDatabases.get(key) : null;
  if (!memDb) {
    memDb = pgMem.newDb({ autoCreateForeignKeyIndices: true });
    // pg-mem implements few native functions; register the checks our schema uses.
    try {
      const { DataType } = pgMem;
      const lengthImpl = (value) => (value == null ? null : Array.from(String(value)).length);
      memDb.public.registerFunction({ name: 'length', args: [DataType.text], returns: DataType.integer, implementation: lengthImpl });
      memDb.public.registerFunction({ name: 'char_length', args: [DataType.text], returns: DataType.integer, implementation: lengthImpl });
    } catch (err) { /* ignore if API shape differs */ }
    if (shared) memoryDatabases.set(key, memDb);
  }
  const adapter = memDb.adapters.createPg();
  return new adapter.Pool();
}

function createPostgresPool(url, options) {
  const { Pool } = require('pg');
  const opts = options || {};
  return new Pool({
    connectionString: url,
    ssl: sslFor(url),
    max: Number(opts.max) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: Number(opts.connectionTimeoutMs) || 8000
  });
}

/* Opens the custom backend database. Options:
   - url: PostgreSQL connection URL (Railway DATABASE_URL)
   - path: fallback identifier for the in-process pg-mem store when no url is
     provided (':memory:' fresh per open; any other path shares the named db)
   Returns an async database wrapper; `ready` resolves after migrations. */
function openDatabase(options) {
  const opts = options || {};
  const url = opts.url || opts.connectionString || '';
  const pathName = opts.path || ':memory:';
  let kind = 'postgres';
  let pool;
  if (url) {
    pool = createPostgresPool(url, opts);
  } else {
    kind = 'pg-mem';
    pool = createMemoryPool(pathName);
  }
  let executor;
  const rawQuery = (sql, params) => pool.query(sql, params);

  const wrapper = {
    kind,
    memoryName: url ? null : pathName,
    async query(sql, params) {
      await wrapper.ready;
      return executor.query(sql, params);
    },
    async all(sql, params) {
      await wrapper.ready;
      return executor.all(sql, params);
    },
    async get(sql, params) {
      await wrapper.ready;
      return executor.get(sql, params);
    },
    async run(sql, params) {
      await wrapper.ready;
      return executor.run(sql, params);
    },
    async transaction(fn) {
      await wrapper.ready;
      const client = await pool.connect();
      const tx = makeExecutor((sql, params) => client.query(sql, params));
      await tx.query('BEGIN');
      try {
        const result = await fn(tx);
        await tx.query('COMMIT');
        return result;
      } catch (err) {
        try { await tx.query('ROLLBACK'); } catch (rollbackErr) { /* ignore */ }
        throw err;
      } finally {
        if (typeof client.release === 'function') client.release();
      }
    },
    async close() {
      try { await wrapper.ready; } catch (err) { /* ignore */ }
      if (kind === 'pg-mem') return; // in-process engine: keep named stores alive for reopen tests
      if (pool && typeof pool.end === 'function') {
        try { await pool.end(); } catch (err) { /* ignore */ }
      }
    }
  };

  wrapper.ready = (async () => {
    const client = await pool.connect();
    const runQuery = (sql, params) => client.query(sql, params || []);
    try {
      await applyMigrations(runQuery);
    } finally {
      if (typeof client.release === 'function') client.release();
    }
    executor = makeExecutor((sql, params) => pool.query(sql, params));
  })();
  // Avoid unhandled rejection warnings before a request awaits ready; callers
  // (and server startup readiness) still surface the error.
  wrapper.ready.catch(() => {});
  return wrapper;
}

module.exports = {
  MIGRATIONS_DIR,
  nowIso,
  newId,
  sha256Hex,
  parseJson,
  toPg,
  listMigrations,
  splitStatements,
  applyMigrations,
  openDatabase
};
