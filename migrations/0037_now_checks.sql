-- M6 item 7 (uploaded master prompt v1 phase B): energy and time available, one tap each on Home. The pick weighs them.
CREATE TABLE IF NOT EXISTS now_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  energy TEXT CHECK (energy IN ('low','medium','high')),
  minutes INTEGER CHECK (minutes IN (15,30,60,120)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_now_checks_date ON now_checks(date);
