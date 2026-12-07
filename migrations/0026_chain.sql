-- M4 item 3: chain analysis (DBT). The whole chain (links, cut point, rule) is stored only encrypted.
CREATE TABLE IF NOT EXISTS chain_analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chain_enc TEXT NOT NULL,
  rule_id INTEGER REFERENCES playbook(id),
  from_screen TEXT NOT NULL DEFAULT 'home',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_chain_created ON chain_analyses(created_at);
