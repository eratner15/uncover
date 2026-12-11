-- M4 item 9: skill of the week. One open row (ended_at IS NULL) is the skill he practices now. graduated_at marks a skill
-- that is automatic now; it is never prompted again. Labels only, no personal text.
CREATE TABLE IF NOT EXISTS skill_weeks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL,
  skill_key TEXT NOT NULL CHECK (skill_key IN ('snap','facts','chain','repair','thought','rsd')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  graduated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_skill_open ON skill_weeks(ended_at);
