-- M9 items 2 and 3 (First Uncover chapter 5 "Your days and your brain", MASTER_PROMPT.md section 7.3).
-- One row per part: the weekday and travel Day Rings, the energy curve, the hard transitions and the behavior
-- ratings. Health data, so each part is stored only encrypted (one JSON field). Without a key nothing is stored.
-- Tools he names in the tools sweep go to tools_registry, not here.
CREATE TABLE IF NOT EXISTS brain_profile (
  part TEXT PRIMARY KEY CHECK (part IN ('weekday_ring','travel_ring','energy','transitions','behaviors')),
  data_enc TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
