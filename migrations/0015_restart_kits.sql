-- Restart kits (MASTER_PROMPT.md section 7.4, M2 item 4). One kit per thread: where the work lives
-- and how to start again. Paths and links only; never source code, secrets or LCS client data.
CREATE TABLE restart_kits (
  thread_id INTEGER PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
  folder TEXT,                 -- local folder, e.g. ~/Code/levy
  repo_url TEXT,               -- https link to the repo
  chat_url TEXT,               -- https link to a claude.ai chat or artifact
  run_cmd TEXT,                -- how to run it, e.g. npm run dev
  status_note TEXT,            -- last status in one or two lines (from STATUS.md or by hand)
  last_restart_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
