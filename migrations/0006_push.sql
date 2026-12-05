-- M1 item 7: evening web push. Subscriptions, app settings, and a one-per-day send log.

-- One row per browser push subscription (Evan's installed PWA; normally one).
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,                          -- browser public key, base64url
  auth TEXT NOT NULL,                            -- browser auth secret, base64url
  user_agent TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  last_status INTEGER,
  last_sent_at TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Small key/value store for user settings (evening time, time zone, push on/off).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT OR IGNORE INTO app_settings (key, value) VALUES
  ('evening_time', '21:00'),
  ('timezone', 'America/New_York'),
  ('evening_push', 'on');

-- The send log enforces "at most one ping per day" with a unique key: the cron claims the row before it sends.
CREATE TABLE IF NOT EXISTS push_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('evening','test')),
  local_date TEXT NOT NULL,                      -- YYYY-MM-DD in Evan's time zone
  status TEXT NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed','sent','failed','skipped')),
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_log_evening_day ON push_log(local_date) WHERE kind = 'evening';
