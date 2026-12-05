-- Uncover D1 schema v1. Source: MASTER_PROMPT.md section 6.
-- Conventions:
--   * Every table has created_at and updated_at (ISO 8601 UTC text).
--   * Columns ending in _enc hold ciphertext (AES-256-GCM, base64 "v1:<iv>:<ct>").
--     The key lives in Workers Secrets (ENCRYPTION_KEY). See src/crypto.ts.
--   * JSON columns hold JSON text. D1 is SQLite, so CHECK constraints guard enums.

PRAGMA foreign_keys = ON;

-- 6.1 Belief store -----------------------------------------------------------
CREATE TABLE beliefs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL CHECK (subject IN ('self','thread','pattern','preference','context')),
  statement TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('stated','observed','inferred','unknown')),
  evidence TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (status IN ('unconfirmed','confirmed','corrected','rejected')),
  value_score REAL NOT NULL DEFAULT 0,          -- interviewer priority for 'unknown' beliefs
  group_label TEXT,                              -- Chapter 1 card group: Work, Ventures, Patterns, Preferences
  thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  last_confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_beliefs_confidence_status ON beliefs(confidence, status);
CREATE UNIQUE INDEX idx_beliefs_statement ON beliefs(subject, statement);

-- 6.2 Threads ----------------------------------------------------------------
CREATE TABLE threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('LCS','Cafecito','Joy+Revenue','Personal','Self')),
  status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown','active','stalled','parked','killed','done')),
  description TEXT,                              -- one plain sentence (Chapter 3 card)
  last_heard TEXT,                               -- latest known status (Chapter 3 card)
  last_noted_at TEXT,
  energy INTEGER CHECK (energy BETWEEN 1 AND 5),
  why_it_matters TEXT,
  definition_of_done TEXT,
  next_step TEXT,
  stall_stage TEXT CHECK (stall_stage IN ('start','middle','finish','ship','sell')),
  stall_reason TEXT,
  last_activity_at TEXT,
  activity_source TEXT,
  decision_due_at TEXT,
  rank_score REAL,                               -- Chapter 4 tournament (Elo-like)
  lesson TEXT,                                   -- one-line lesson when closed
  restart_kit TEXT,                              -- JSON: path, repo, resume command (section 7.4)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_threads_status ON threads(status);

CREATE TABLE thread_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  summary TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_thread_events_thread ON thread_events(thread_id, occurred_at);

CREATE TABLE idea_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idea TEXT NOT NULL,
  captured_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  cooling_until TEXT NOT NULL,
  idea_lab_score REAL,
  open_count INTEGER NOT NULL DEFAULT 0,         -- shiny-object mirror (section 1B.4)
  outcome TEXT CHECK (outcome IN ('promoted','parked','dropped')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE tools_registry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  location TEXT,
  purpose TEXT,
  decision TEXT CHECK (decision IN ('absorb','separate','retire')),
  migration_status TEXT NOT NULL DEFAULT 'not_started' CHECK (migration_status IN ('not_started','located','planned','in_progress','done','blocked')),
  migration_plan TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE voice_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  r2_key TEXT NOT NULL,                          -- audio object is encrypted before upload
  transcript_enc TEXT,
  parsed_json_enc TEXT,
  context TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('morning','evening')),
  date TEXT NOT NULL,
  energy INTEGER CHECK (energy BETWEEN 1 AND 5),
  mood_enc TEXT,
  sleep_hours REAL,
  top_three TEXT,                                -- JSON list
  done TEXT,                                     -- JSON list of booleans
  voice_note_id INTEGER REFERENCES voice_notes(id) ON DELETE SET NULL,
  completion_seconds INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_checkins_date ON checkins(date);

CREATE TABLE evening_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  rose TEXT,
  thorn TEXT,
  bud TEXT,
  biggest_win TEXT,
  grateful_for TEXT,
  tomorrow_first_step TEXT,
  voice_note_id INTEGER REFERENCES voice_notes(id) ON DELETE SET NULL,
  completion_seconds INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_evening_reviews_date ON evening_reviews(date);

CREATE TABLE wins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  text TEXT NOT NULL,
  domain TEXT CHECK (domain IN ('LCS','Cafecito','Joy+Revenue','Personal','Self')),
  thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  size TEXT NOT NULL DEFAULT 'small' CHECK (size IN ('small','medium','big')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  planned_at TEXT NOT NULL,
  actual_at TEXT,
  delta_minutes REAL,
  friction_tags TEXT NOT NULL DEFAULT '[]',
  breath_used INTEGER NOT NULL DEFAULT 0 CHECK (breath_used IN (0,1)),
  fix_next_time TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Encrypted at rest. Only distortion_tags stays plain (labels, no personal text) for weekly pattern counts.
CREATE TABLE thought_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  situation_enc TEXT NOT NULL,
  automatic_thought_enc TEXT NOT NULL,
  emotion_enc TEXT,
  intensity_before_enc TEXT,
  distortion_tags TEXT NOT NULL DEFAULT '[]',
  balanced_thought_enc TEXT,
  intensity_after_enc TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE calm_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  protocol TEXT NOT NULL CHECK (protocol IN ('box','4-7-8','physiological_sigh','coherent','grounding_54321','meditation')),
  trigger TEXT NOT NULL CHECK (trigger IN ('manual','transition','rsd','low_mood','travel')),
  duration_seconds INTEGER,
  mood_before_enc TEXT,
  mood_after_enc TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE experiments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hypothesis TEXT NOT NULL,
  behavior TEXT NOT NULL,
  start_at TEXT,
  end_at TEXT,
  metric TEXT,
  result TEXT,
  verdict TEXT CHECK (verdict IN ('keep','change','drop','inconclusive')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE playbook (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  rule TEXT NOT NULL,
  evidence_count INTEGER NOT NULL DEFAULT 0,
  graduated INTEGER NOT NULL DEFAULT 0 CHECK (graduated IN (0,1)),  -- section 1A.6
  last_confirmed_at TEXT,
  source_experiment_id INTEGER REFERENCES experiments(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE coach_notebook (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL,                            -- ISO week, e.g. 2026-W49
  notes TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE onboarding_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chapter TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started','in_progress','done')),
  state TEXT NOT NULL DEFAULT '{}',              -- JSON resume point; progress saves on every answer
  started_at TEXT,
  completed_at TEXT,
  minutes_spent REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE friction_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow TEXT NOT NULL,
  completion_seconds INTEGER,
  skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
  date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_friction_flow_date ON friction_metrics(flow, date);

CREATE TABLE time_allocation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week TEXT NOT NULL UNIQUE,
  lcs_pct REAL,
  cafecito_pct REAL,
  joy_pct REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE run_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job TEXT NOT NULL,
  model TEXT,
  effort TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,             -- total of the four counts above
  cost_usd REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ok','error','skipped_budget','skipped_config')),
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_run_log_started ON run_log(started_at);

-- Repo inventory (STATUS.md Phase 1 item 5, docs/repo-inventory.md) ---------
CREATE TABLE repos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL UNIQUE,                -- owner/name
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  html_url TEXT,
  default_branch TEXT,
  is_private INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_fork INTEGER NOT NULL DEFAULT 0,
  pushed_at TEXT,
  thread_id INTEGER REFERENCES threads(id) ON DELETE SET NULL,
  match_confidence TEXT CHECK (match_confidence IN ('high','likely','guess','confirmed')),
  synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_repos_thread ON repos(thread_id);

-- Connector health (section 11: "show connector health on a settings screen") -
CREATE TABLE connector_health (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connector TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'not_connected' CHECK (status IN ('not_connected','ok','failing')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_success_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
