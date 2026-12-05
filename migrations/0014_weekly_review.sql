-- Weekly review (M2 item 3). One row per ISO week. stats and read are JSON.
CREATE TABLE weekly_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL UNIQUE,                     -- e.g. 2026-W49
  stats TEXT,                                    -- the numbers he saw
  read TEXT,                                     -- the coach's read: observations, experiment, notebook
  read_source TEXT CHECK (read_source IN ('coach','plain')),
  triaged INTEGER NOT NULL DEFAULT 0,
  experiment_id INTEGER REFERENCES experiments(id) ON DELETE SET NULL,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
