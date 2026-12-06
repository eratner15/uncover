-- Transition coach (M2 item 2). Plans hold per-transition choices and which pushes went out.
-- Calendar events are keyed by a hash; their titles are never stored (calendar metadata stays
-- workload context only). Manual transitions keep Evan's own short label.
CREATE TABLE transition_plans (
  key TEXT PRIMARY KEY,                          -- "e" + hash for calendar events, "m<id>" for manual ones
  kind TEXT NOT NULL CHECK (kind IN ('event','manual')),
  label TEXT,                                    -- manual only
  start_at TEXT NOT NULL,
  travel_minutes INTEGER,                        -- null: default (0 online, 20 in person)
  online INTEGER CHECK (online IN (0,1)),
  skip INTEGER NOT NULL DEFAULT 0 CHECK (skip IN (0,1)),
  wrap_sent_at TEXT,
  walk_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_transition_plans_start ON transition_plans(start_at);

ALTER TABLE transitions ADD COLUMN plan_key TEXT;
ALTER TABLE transitions ADD COLUMN thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL;
