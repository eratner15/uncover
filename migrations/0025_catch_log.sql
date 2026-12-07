-- M4 item 2: daily catch log. One optional tap in the evening review. One row per evening date.
-- The value is about anger, so it is stored only encrypted (dropped without a key).
CREATE TABLE catch_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  day_enc TEXT NOT NULL,       -- encrypted key from CATCH_DAYS
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
