-- Needs Evan O (2026-12-15): one experiment at a time, new replaces old. When a new experiment starts, the open one
-- ends as replaced (not kept, changed or dropped), so the weekly keep, change or drop question covers one experiment.
ALTER TABLE experiments ADD COLUMN replaced_at TEXT;
ALTER TABLE experiments ADD COLUMN replaced_by INTEGER;
-- Older rows: when more than one experiment is open, only the newest stays open.
UPDATE experiments
SET replaced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    replaced_by = (SELECT MAX(id) FROM experiments WHERE verdict IS NULL),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE verdict IS NULL AND id < (SELECT MAX(id) FROM experiments WHERE verdict IS NULL);
