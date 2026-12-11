-- Feedback loop (2026-12-05): Evan's notes about the app itself, from a Feedback button on every screen.
-- Build sessions read open notes first (npm run feedback), fix them, and mark them fixed.
-- Home then shows each fix once, so Evan sees the loop close.
CREATE TABLE IF NOT EXISTS app_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('bug','confusing','idea','love')),
  text TEXT NOT NULL,
  screen TEXT NOT NULL,                    -- onboarding step or page, e.g. "sweep", "home", "breathe"
  context TEXT NOT NULL DEFAULT '{}',      -- JSON: card or thread id, viewport, theme, app version
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','planned','fixed','wont_fix')),
  resolution TEXT,                         -- one plain sentence for Evan: what changed
  fixed_in TEXT,                           -- commit SHA
  resolved_at TEXT,
  seen_at TEXT,                            -- when Home showed the fix to Evan
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_app_feedback_status ON app_feedback(status);
