-- M1 item 4a: Focus v1 (2026-12-05). Evan: "I'm doing too many things too many times and losing focus."
-- Up to 3 threads are in focus (focus_slot 1..3). Starting work outside them only warns (Evan's choice).
ALTER TABLE threads ADD COLUMN focus_slot INTEGER CHECK (focus_slot BETWEEN 1 AND 3);
CREATE UNIQUE INDEX IF NOT EXISTS idx_threads_focus_slot ON threads(focus_slot) WHERE focus_slot IS NOT NULL;

-- One row per focus session: one thread, one next step, a timer, one outcome.
CREATE TABLE IF NOT EXISTS focus_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  step TEXT NOT NULL,                              -- the one next step for this session
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 5 AND 120),
  in_focus INTEGER NOT NULL CHECK (in_focus IN (0,1)),  -- 0 = started outside the focus 3 (after a warning)
  started_at TEXT NOT NULL,
  ended_at TEXT,
  outcome TEXT CHECK (outcome IN ('done','moved','stuck','switched')),
  next_step TEXT,                                  -- what comes next, saved to threads.next_step
  parked_thoughts INTEGER NOT NULL DEFAULT 0,      -- ideas parked to idea_inbox during the session
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_focus_sessions_started ON focus_sessions(started_at);
