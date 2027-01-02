-- M10 item 3 (MASTER_PROMPT.md section 7.3 chapter 7): Your Map is a living page. Evan accepts, swaps or removes
-- threads in the active 7. Each change adds one row; the newest row is the current set. Threads that close, park
-- or merge later drop out of the set on read, so the Map follows the weekly review.
CREATE TABLE IF NOT EXISTS map_seven (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_ids TEXT NOT NULL,          -- JSON list of thread ids, in order
  change TEXT NOT NULL CHECK (change IN ('accept','swap','remove','add')),
  accepted_at TEXT,                  -- set once he accepts the set; kept through later changes
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
