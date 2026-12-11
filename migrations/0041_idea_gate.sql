-- M10 item 2: idea inbox, novelty gate and shiny-object mirror (MASTER_PROMPT.md sections 1B.3, 1B.4 and 10.7).
-- SQLite cannot change a CHECK, so the table is rebuilt. Outcomes add 'merged' (added to an existing thread) and
-- 'killed' ('dropped' stays for old rows). New: the score parts, the thread it became or joined, and the per-week
-- open count for the shiny-object mirror. Idea text stays as it was (plain, the same as Home capture writes it).
CREATE TABLE idea_inbox_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idea TEXT NOT NULL,
  captured_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  cooling_until TEXT NOT NULL,
  idea_lab_score REAL,
  score_parts TEXT,                              -- JSON { fit, size, energy, overlap }, each 1 to 5
  open_count INTEGER NOT NULL DEFAULT 0,         -- shiny-object mirror (section 1B.4): all opens
  opens_week TEXT,                               -- ISO week of the last open, e.g. 2026-W50
  week_opens INTEGER NOT NULL DEFAULT 0,         -- opens in opens_week
  outcome TEXT CHECK (outcome IN ('promoted','merged','parked','killed','dropped')),
  outcome_at TEXT,
  thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO idea_inbox_v2 (id, idea, captured_at, cooling_until, idea_lab_score, open_count, outcome, created_at, updated_at)
  SELECT id, idea, captured_at, cooling_until, idea_lab_score, open_count, outcome, created_at, updated_at FROM idea_inbox;
DROP TABLE idea_inbox;
ALTER TABLE idea_inbox_v2 RENAME TO idea_inbox;
CREATE INDEX IF NOT EXISTS idx_idea_inbox_outcome ON idea_inbox(outcome, captured_at);
