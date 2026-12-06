-- Uncover build path (Evan, 2026-12-06): merge related threads, and generate next-step paths with master prompts.
-- A merged thread is closed as done with merged_into set; the merge row keeps what it needs to undo.
ALTER TABLE threads ADD COLUMN merged_into INTEGER REFERENCES threads(id) ON DELETE SET NULL;

CREATE TABLE thread_merges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  member_ids TEXT NOT NULL,          -- JSON list of thread ids, parent included
  why TEXT,
  shared TEXT,
  first_step TEXT,
  source TEXT NOT NULL CHECK (source IN ('coach','plain')),
  status TEXT NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested','accepted','dismissed','undone')),
  undo TEXT,                         -- JSON: earlier thread state and moved repos, set on accept
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_thread_merges_status ON thread_merges(status);

CREATE TABLE path_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan TEXT NOT NULL,                -- JSON: where, paths (without prompts; prompts are built from live data)
  source TEXT NOT NULL CHECK (source IN ('coach','plain')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
