-- M6 item 6 (uploaded master prompt v1 phase E): the weekly pattern note enters the coach context only after Evan approves it.
-- Notes written before this rule stay in use (approved at their creation time).
ALTER TABLE coach_notebook ADD COLUMN approved_at TEXT;
ALTER TABLE coach_notebook ADD COLUMN rejected_at TEXT;
UPDATE coach_notebook SET approved_at = created_at;
