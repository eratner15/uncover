-- 0005: First Uncover (M1 item 2). Sweep ratings, cull rescue, tournament, deep dive answers.
ALTER TABLE threads ADD COLUMN sweep_rating TEXT CHECK (sweep_rating IN ('alive','stuck','parked','dead','unsure'));
ALTER TABLE threads ADD COLUMN rescued INTEGER NOT NULL DEFAULT 0;
ALTER TABLE threads ADD COLUMN rank_position INTEGER;
ALTER TABLE threads ADD COLUMN lives_in TEXT;
ALTER TABLE threads ADD COLUMN deep_answers TEXT NOT NULL DEFAULT '{}';   -- JSON keyed by deep question
ALTER TABLE threads ADD COLUMN deep_status TEXT CHECK (deep_status IN ('in_progress','done'));

-- Chapter 4 head-to-head matches. Ratings and the ranking are recomputed from this table (resume anywhere).
CREATE TABLE rank_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  a_thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  b_thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  winner_thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  too_close INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
