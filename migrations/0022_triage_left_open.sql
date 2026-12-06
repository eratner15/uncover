-- Second stall in a row (M3 item 8, MASTER_PROMPT.md section 10.6.3: "No thread stays stalled for two reviews in a row").
-- left_open: JSON list of thread ids that still needed a decision when the week was closed.
ALTER TABLE weekly_reviews ADD COLUMN left_open TEXT;
