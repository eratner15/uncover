-- Notion ingest v1 (M3 item 10, MASTER_PROMPT.md section 11.4: "Notion: pages linked to threads"). Read only.
-- notion_url: the page Evan linked on the thread's restart kit. notion_edited_at: the last edit time already logged.
ALTER TABLE restart_kits ADD COLUMN notion_url TEXT;
ALTER TABLE restart_kits ADD COLUMN notion_edited_at TEXT;
ALTER TABLE restart_kits ADD COLUMN notion_checked_at TEXT;
