-- GitHub activity and STATUS.md (M3 item 2, MASTER_PROMPT.md section 11.1). Read only.
-- repos.activity_checked_at: last time new commits were read for this repo (the "since" for the next read).
-- restart_kits.status_source: 'github' (from the repo's STATUS.md, refreshed daily) or 'evan' (typed or pasted; never overwritten).
ALTER TABLE repos ADD COLUMN activity_checked_at TEXT;
ALTER TABLE repos ADD COLUMN last_commit_sha TEXT;
ALTER TABLE restart_kits ADD COLUMN status_source TEXT CHECK (status_source IN ('github','evan','paste'));
ALTER TABLE restart_kits ADD COLUMN status_at TEXT;
UPDATE restart_kits SET status_source = 'evan' WHERE status_note IS NOT NULL;
