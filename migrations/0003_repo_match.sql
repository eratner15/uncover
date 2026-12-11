-- Repo matcher fields (job repo_match, STATUS.md Phase 1 item 4).
-- match_reason:        short model reason for a 'likely' or 'guess' match. Shown on the confirm card.
-- new_thread_hint:     model name for a repo that fits no thread. Becomes a "found project" card in Chapter 3.
-- match_attempted_at:  last time the matcher looked at this repo. A repo is asked again only after a new push.
ALTER TABLE repos ADD COLUMN match_reason TEXT;
ALTER TABLE repos ADD COLUMN new_thread_hint TEXT;
ALTER TABLE repos ADD COLUMN match_attempted_at TEXT;
