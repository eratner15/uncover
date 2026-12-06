-- Friction review (M3 item 4, MASTER_PROMPT.md sections 1.8 and 10.6.4). One verdict per flow per review week.
-- A flow skipped more than 40% of the time for 2 weeks must be kept, changed or cut.
CREATE TABLE friction_verdicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL,                            -- review week, e.g. 2026-W49
  flow TEXT NOT NULL,                            -- friction_metrics.flow
  verdict TEXT NOT NULL CHECK (verdict IN ('keep','change','cut')),
  skip_rate REAL,                                -- this week's rate when he decided
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (week, flow)
);
