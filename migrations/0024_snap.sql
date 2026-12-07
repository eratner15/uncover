-- M4 item 1: Snap kit (DBT STOP + TIPP). One row per use. Counts catches, never failures.
-- kind: about_to = he used it before snapping (a catch); after = he used it after a snap.
-- The note holds feelings, so it is stored only encrypted (or not at all without a key).
CREATE TABLE snap_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('about_to','after')),
  signals TEXT NOT NULL DEFAULT '[]',   -- JSON keys from SNAP_SIGNALS
  choice TEXT,                          -- key from SNAP_CHOICES
  tipp TEXT,                            -- key from TIPP, or null
  note_enc TEXT,
  seconds INTEGER CHECK (seconds BETWEEN 0 AND 3600),
  from_screen TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_snap_events_created ON snap_events(created_at);
