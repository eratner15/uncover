-- Playbook v1 (M3 item 5, MASTER_PROMPT.md sections 1A.6 and 10.6.5). Rules that work for Evan.
-- dropped_at: he dropped the rule. It stays for history and is never shown to the coach again.
ALTER TABLE playbook ADD COLUMN dropped_at TEXT;
ALTER TABLE playbook ADD COLUMN graduated_at TEXT;
CREATE INDEX IF NOT EXISTS idx_playbook_live ON playbook(dropped_at, graduated);
