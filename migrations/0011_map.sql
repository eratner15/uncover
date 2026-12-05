-- 0011: Your Map v1 (M1 item 3). One row per synthesis run. The newest 'done' row is the map Evan sees.
-- body is JSON: {patterns:[{text,evidence}], stalls:[{thread_id,thread,reason}], experiment:{text,measure}}.
-- Every inferred line starts with "I think". Plain text like threads and evening_reviews (no mood, no thought records).
CREATE TABLE IF NOT EXISTS map_syntheses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','done','failed')),
  source TEXT NOT NULL CHECK (source IN ('opus','simple')),
  body TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_map_syntheses_status ON map_syntheses(status, id);
