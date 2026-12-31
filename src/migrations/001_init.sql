-- Saber custom backend — initial schema (SQLite, applied by src/db.js).
-- All application data lives here: accounts, opaque sessions, OAuth
-- transactions, synced progress/scores, suggestions, custom presets,
-- tournaments, persistent group rooms and finished group-match scores.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  display_name TEXT,
  avatar_url TEXT,
  locale TEXT CHECK (locale IS NULL OR locale IN ('en', 'es')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS oauth_transactions (
  id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  pkce_verifier TEXT NOT NULL,
  nonce_hash TEXT NOT NULL,
  return_to TEXT NOT NULL DEFAULT '/',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_transactions_expires_at_idx ON oauth_transactions (expires_at);

CREATE TABLE IF NOT EXISTS daily_results (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (length(date) = 10),
  preset TEXT NOT NULL CHECK (length(preset) BETWEEN 1 AND 64),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 40),
  max_score INTEGER NOT NULL CHECK (max_score BETWEEN 0 AND 40),
  marks_json TEXT NOT NULL DEFAULT '[]',
  items_json TEXT NOT NULL DEFAULT '[]',
  answers_json TEXT NOT NULL DEFAULT '[]',
  fun INTEGER CHECK (fun IS NULL OR fun IN (0, 1)),
  repair_json TEXT,
  client_updated_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);
CREATE INDEX IF NOT EXISTS daily_results_user_date_idx ON daily_results (user_id, date DESC);

CREATE TABLE IF NOT EXISTS runs (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL CHECK (length(client_id) BETWEEN 1 AND 80),
  date TEXT NOT NULL CHECK (length(date) = 10),
  mode TEXT NOT NULL CHECK (mode IN ('daily', 'practice', 'blitz', 'archive', 'challenge', 'turn', 'golden', 'grid', 'tournament')),
  preset TEXT NOT NULL CHECK (length(preset) BETWEEN 1 AND 64),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 40),
  max_score INTEGER NOT NULL CHECK (max_score BETWEEN 0 AND 40),
  fun INTEGER CHECK (fun IS NULL OR fun IN (0, 1)),
  client_updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, client_id)
);
CREATE INDEX IF NOT EXISTS runs_user_date_idx ON runs (user_id, date DESC);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  lang TEXT CHECK (lang IS NULL OR lang IN ('en', 'es')),
  mix TEXT CHECK (mix IS NULL OR length(mix) BETWEEN 1 AND 64),
  client_updated_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS question_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  prompt_id TEXT NOT NULL CHECK (length(prompt_id) BETWEEN 1 AND 40),
  suggestion TEXT NOT NULL CHECK (length(suggestion) BETWEEN 1 AND 200),
  lang TEXT NOT NULL CHECK (lang IN ('en', 'es')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS question_suggestions_user_id_idx ON question_suggestions (user_id);
CREATE INDEX IF NOT EXISTS question_suggestions_created_at_idx ON question_suggestions (created_at DESC);
CREATE INDEX IF NOT EXISTS question_suggestions_status_idx ON question_suggestions (status);

CREATE TABLE IF NOT EXISTS user_presets (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (length(id) BETWEEN 1 AND 64),
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 48),
  name_en TEXT NOT NULL CHECK (length(name_en) BETWEEN 1 AND 48),
  name_es TEXT NOT NULL CHECK (length(name_es) BETWEEN 1 AND 48),
  categories_json TEXT NOT NULL DEFAULT '["*"]',
  config_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, slug)
);
CREATE INDEX IF NOT EXISTS user_presets_user_id_idx ON user_presets (user_id);

CREATE TABLE IF NOT EXISTS tournaments (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (length(id) BETWEEN 1 AND 64),
  name_en TEXT NOT NULL CHECK (length(name_en) BETWEEN 1 AND 48),
  name_es TEXT NOT NULL CHECK (length(name_es) BETWEEN 1 AND 48),
  preset_id TEXT NOT NULL CHECK (length(preset_id) BETWEEN 1 AND 48),
  category TEXT NOT NULL DEFAULT 'all' CHECK (length(category) BETWEEN 1 AND 24),
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 14),
  start_date TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS tournaments_user_id_idx ON tournaments (user_id);

CREATE TABLE IF NOT EXISTS groups (
  code TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS groups_expires_at_idx ON groups (expires_at);

CREATE TABLE IF NOT EXISTS group_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  session_id TEXT NOT NULL UNIQUE,
  preset TEXT NOT NULL,
  started_at TEXT,
  done_at TEXT NOT NULL,
  player_count INTEGER NOT NULL,
  players_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  totals_json TEXT NOT NULL,
  winner_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS group_matches_code_idx ON group_matches (code, done_at DESC);
