-- M8 (travel day mode, MASTER_PROMPT.md section 10.3). One row per local date. Calendar titles are never stored:
-- only the departure time (from the calendar or typed by Evan) and which stages he ticked.
CREATE TABLE IF NOT EXISTS travel_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('calendar','manual')),
  depart_at TEXT,
  travel_minutes INTEGER NOT NULL DEFAULT 30 CHECK (travel_minutes BETWEEN 0 AND 180),
  stages TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'on' CHECK (status IN ('on','off')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
