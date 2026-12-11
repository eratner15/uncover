-- M4 item 7: RSD reframe. Fact, story, generous reading, action and the sting ratings are stored only encrypted.
-- action_key is a fixed label (none, ask, keep, wait, own) with no personal text, kept plain for pattern counts.
CREATE TABLE IF NOT EXISTS rsd_reframes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reframe_enc TEXT NOT NULL,
  action_key TEXT NOT NULL CHECK (action_key IN ('none','ask','keep','wait','own')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_rsd_created ON rsd_reframes(created_at);
