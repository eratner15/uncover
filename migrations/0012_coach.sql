-- Coach in a box (Evan, 2026-12-05: "the adhd coach in a box with the api to guide me").
-- Conversation text is personal, so it is stored only encrypted (AES-GCM, "v1:" prefix).
-- Without ENCRYPTION_KEY nothing is stored; the phone keeps the conversation for the session.
CREATE TABLE coach_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  starter TEXT,                                  -- quick-start key, never free text
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE coach_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES coach_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  text_enc TEXT NOT NULL,
  action TEXT,                                   -- one suggested app action, e.g. reset, focus:12
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_coach_messages_conv ON coach_messages(conversation_id, id);
