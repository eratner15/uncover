-- M4 item 5: check the facts + opposite action (DBT). The whole check (feeling, ratings, facts, story, fit, action) is stored only encrypted.
-- Plain columns hold no feeling or thought: only where it was opened from and when.
CREATE TABLE IF NOT EXISTS facts_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  check_enc TEXT NOT NULL,
  from_screen TEXT NOT NULL DEFAULT 'home',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_facts_created ON facts_checks(created_at);
