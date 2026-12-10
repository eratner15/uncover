-- M7 item 1 (Calm layer v2, MASTER_PROMPT.md section 9). SQLite cannot change a CHECK, so the table is rebuilt.
-- New: protocol 'card' (Stillpoint protocol cards and 5 Whys), triggers 'evening' and 'hard_thread'
-- (section 9.2 smart triggers), and `variant` (which meditation or card). Mood stays ciphertext only.
CREATE TABLE calm_sessions_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  protocol TEXT NOT NULL CHECK (protocol IN ('box','4-7-8','physiological_sigh','coherent','grounding_54321','meditation','card')),
  variant TEXT,
  trigger TEXT NOT NULL CHECK (trigger IN ('manual','transition','rsd','low_mood','travel','evening','hard_thread')),
  duration_seconds INTEGER,
  mood_before_enc TEXT,
  mood_after_enc TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO calm_sessions_v2 (id, protocol, variant, trigger, duration_seconds, mood_before_enc, mood_after_enc, created_at, updated_at)
  SELECT id, protocol, NULL, trigger, duration_seconds, mood_before_enc, mood_after_enc, created_at, updated_at FROM calm_sessions;
DROP TABLE calm_sessions;
ALTER TABLE calm_sessions_v2 RENAME TO calm_sessions;
CREATE INDEX IF NOT EXISTS idx_calm_sessions_created ON calm_sessions(created_at);
