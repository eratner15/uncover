-- M5 item 3: "Is this still serving you?" (MASTER_PROMPT.md section 1A.5). Every 4 weeks, keep, change or drop for each
-- active ritual; "back" brings a dropped one back. Labels only, no personal text. The on or off state of each ritual
-- lives in app_settings (ritual_morning, ritual_evening, evening_push, transition_push, ritual_skill).
CREATE TABLE IF NOT EXISTS ritual_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ritual TEXT NOT NULL CHECK (ritual IN ('morning','evening','evening_ping','transitions','skill')),
  verdict TEXT NOT NULL CHECK (verdict IN ('keep','change','drop','back')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ritual_checks_created ON ritual_checks(created_at);
