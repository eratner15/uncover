// Notion ingest v1 (M3 item 10, MASTER_PROMPT.md section 11.4: "Notion: pages linked to threads"). Read only.
// Runs daily with the repo jobs, before stall detection. For each restart kit with a Notion page link:
// when the page was edited since the last logged edit, add one thread event and count it as activity.
// Reads page metadata only (title and last edit time), never the page content. LCS threads: no title.
// Setup (Evan): a Notion internal integration with "Read content", shared with the linked pages,
// and its token as the NOTION_TOKEN Worker secret.
import type { Env } from "./env";
import { writeRunLog } from "./runlog";
import { markConnector } from "./repos";
import { notionPageId } from "./shared/restart";
import { suggestsCrisis } from "./shared/crisis";

const NOTION_VERSION = "2022-06-28";
const MAX_PAGES = 40;

type Row = { thread_id: number; notion_url: string; notion_edited_at: string | null; domain: string };
type Page = { last_edited_time?: string; archived?: boolean; in_trash?: boolean; properties?: Record<string, { type?: string; title?: Array<{ plain_text?: string }> }> };

class RateLimited extends Error {}

/** The page title from its properties, one plain line, or null. */
export function pageTitle(p: Page): string | null {
  for (const prop of Object.values(p.properties ?? {})) {
    if (prop?.type === "title" && Array.isArray(prop.title)) {
      const t = prop.title.map((x) => x.plain_text ?? "").join("").replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, 100);
      return t && !suggestsCrisis(t) ? t : null;
    }
  }
  return null;
}

export const notionEvent = (title: string | null): string => (title ? `Notion page edited: ${title}` : "Notion page edited.");

export async function syncNotion(env: Env, fetchImpl: typeof fetch = fetch, now: () => Date = () => new Date()): Promise<{ pages: number; events: number }> {
  const startedAt = now().toISOString();
  if (!env.NOTION_TOKEN) {
    await writeRunLog(env.DB, { job: "notion_ingest", status: "skipped_config", error: "NOTION_TOKEN is not set", startedAt });
    return { pages: 0, events: 0 };
  }
  const { results } = await env.DB.prepare(
    `SELECT k.thread_id, k.notion_url, k.notion_edited_at, t.domain FROM restart_kits k JOIN threads t ON t.id = k.thread_id
     WHERE k.notion_url IS NOT NULL AND t.status NOT IN ('killed','done') ORDER BY COALESCE(k.notion_checked_at, '') LIMIT ?`,
  ).bind(MAX_PAGES).all<Row>();
  const out = { pages: 0, events: 0 };
  const errors: string[] = [];
  for (const r of results) {
    const id = notionPageId(r.notion_url);
    const stamp = now().toISOString();
    if (!id) continue;
    try {
      const res = await fetchImpl(`https://api.notion.com/v1/pages/${id}`, {
        headers: { authorization: `Bearer ${env.NOTION_TOKEN}`, "notion-version": NOTION_VERSION, "user-agent": "uncover-notion" },
      });
      if (res.status === 429) throw new RateLimited("Notion 429");
      if (res.status === 404 || res.status === 403) throw new Error(`Notion ${res.status}: page not shared with the integration`);
      if (!res.ok) throw new Error(`Notion ${res.status}`);
      const page = (await res.json()) as Page;
      const edited = page.last_edited_time ?? null;
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(`UPDATE restart_kits SET notion_checked_at = ?, notion_edited_at = COALESCE(?, notion_edited_at) WHERE thread_id = ?`).bind(stamp, edited, r.thread_id),
      ];
      // The first read only sets the baseline: an old edit is not news.
      if (edited && r.notion_edited_at && edited > r.notion_edited_at && !page.archived && !page.in_trash) {
        stmts.push(
          env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'notion', ?, ?)`).bind(r.thread_id, notionEvent(r.domain === "LCS" ? null : pageTitle(page)), edited),
          env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = 'notion', updated_at = ? WHERE id = ? AND (last_activity_at IS NULL OR last_activity_at < ?)`).bind(edited, stamp, r.thread_id, edited),
        );
        out.events++;
      }
      await env.DB.batch(stmts);
      out.pages++;
    } catch (err) {
      errors.push(String(err));
      if (err instanceof RateLimited) break;
    }
  }
  const finishedAt = now().toISOString();
  if (results.length) await markConnector(env.DB, errors.length === 0, finishedAt, errors[0], "notion");
  await writeRunLog(env.DB, { job: "notion_ingest", status: errors.length ? "error" : "ok", error: errors.length ? errors.slice(0, 3).join("; ") : null, startedAt, finishedAt });
  return out;
}
