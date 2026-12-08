-- M5 item 4: monthly retro (MASTER_PROMPT.md section 10.8). One row per month: when he first opened it, and the
-- coach's read (JSON lines with "I think", no thought records or mood text). The plain read is computed on the fly.
CREATE TABLE IF NOT EXISTS monthly_retros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL UNIQUE,                    -- YYYY-MM
  seen_at TEXT,
  read TEXT,
  read_source TEXT CHECK (read_source IN ('coach','plain')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
