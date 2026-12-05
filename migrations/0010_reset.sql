-- Reset (Evan, 2026-12-05): "a way to pause and refresh during the day and break out of a spiral."
-- One row per reset. What Evan says in "Put it down" is never stored. Loudness (1 to 5) is a mood
-- field: it is stored only encrypted, or not at all when ENCRYPTION_KEY is missing.
CREATE TABLE IF NOT EXISTS reset_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spiral TEXT CHECK (spiral IN ('too_many','reaction','behind','cant_start','body','other')),
  body_action TEXT CHECK (body_action IN ('stretch','water','window','walk','cold_water','skipped')),
  next TEXT CHECK (next IN ('focus','rest','home')),
  loud_before_enc TEXT,
  loud_after_enc TEXT,
  seconds INTEGER CHECK (seconds BETWEEN 0 AND 7200),
  from_screen TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
