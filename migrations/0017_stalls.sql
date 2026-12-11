-- Stall detection (M3 item 1, MASTER_PROMPT.md Phase 7 and section 8.3 Stall Heatmap).
-- stalled_by: who marked the stall. 'evan' (his sweep or rescue said stuck) never auto-revives;
-- 'detector' (no activity for 14 days) goes back to active when activity returns.
-- stall_stage_source: 'detector' means the stage is a guess the detector may refresh; 'evan' means he set it.
ALTER TABLE threads ADD COLUMN stalled_by TEXT CHECK (stalled_by IN ('detector','evan'));
ALTER TABLE threads ADD COLUMN stalled_at TEXT;
ALTER TABLE threads ADD COLUMN stall_stage_source TEXT CHECK (stall_stage_source IN ('detector','evan'));
UPDATE threads SET stalled_by = 'evan', stalled_at = COALESCE(last_activity_at, updated_at) WHERE status = 'stalled';
