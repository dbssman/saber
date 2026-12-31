-- Saber — indexes supporting the retention cleanup schedule (002_retention.sql).
-- Cleanup deletes stale sessions/oauth transactions/groups by expires_at
-- (already indexed in 001), group_matches by created_at, suggestions by
-- created_at (already indexed), and inactive users by updated_at/activity.

CREATE INDEX IF NOT EXISTS group_matches_created_at_idx ON group_matches (created_at);
CREATE INDEX IF NOT EXISTS users_updated_at_idx ON users (updated_at);
CREATE INDEX IF NOT EXISTS runs_created_at_idx ON runs (created_at);
CREATE INDEX IF NOT EXISTS daily_results_updated_at_idx ON daily_results (updated_at);
CREATE INDEX IF NOT EXISTS user_settings_updated_at_idx ON user_settings (updated_at);
CREATE INDEX IF NOT EXISTS user_presets_updated_at_idx ON user_presets (updated_at);
CREATE INDEX IF NOT EXISTS tournaments_updated_at_idx ON tournaments (updated_at);
