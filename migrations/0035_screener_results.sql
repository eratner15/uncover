-- M5 item 5: ASRS v1.1 Part A screener (MASTER_PROMPT.md section 3.7: "screener, not a diagnosis").
-- Health data: the answers and the result are stored only encrypted (one JSON field). Without a key nothing is stored.
CREATE TABLE IF NOT EXISTS screener_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  screener TEXT NOT NULL CHECK (screener IN ('asrs_a')),
  result_enc TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
