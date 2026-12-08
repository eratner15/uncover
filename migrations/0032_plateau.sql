-- M5 item 2: plateau detector (MASTER_PROMPT.md section 1A.4). One row per review week where a plateau showed:
-- his choice (change, rest or keep). Labels only, no personal text. A rest week also sets app_settings 'rest_until'.
CREATE TABLE IF NOT EXISTS plateau_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('plateau','moving','unsteady','too_new')),
  choice TEXT CHECK (choice IN ('change','rest','keep')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
