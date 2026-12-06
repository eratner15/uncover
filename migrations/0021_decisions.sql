-- Decision Stack log (M3 item 6, MASTER_PROMPT.md section 4). One row per hard call made with the 5 layers.
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  week TEXT,                                     -- review week, e.g. 2026-W49
  stakes TEXT NOT NULL CHECK (stakes IN ('low','some','high')),
  signal TEXT NOT NULL CHECK (signal IN ('moving','asked','unused','hunch')),
  value TEXT NOT NULL,
  suggested TEXT CHECK (suggested IN ('finish','shrink','park','kill')),
  decision TEXT NOT NULL CHECK (decision IN ('finish','shrink','park','kill')),
  commitment TEXT,                               -- next step, or the lesson for a kill
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_decisions_thread ON decisions(thread_id, created_at);
