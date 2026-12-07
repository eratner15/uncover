-- M4 item 8: behavioral activation. One row per local day at most: which small action (a fixed key, or 'own' with no
-- text) and whether he picked it, did it or said "Not today". No mood value is stored here; mood stays encrypted in checkins.
CREATE TABLE IF NOT EXISTS activation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  activity_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('picked','done','skipped')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
