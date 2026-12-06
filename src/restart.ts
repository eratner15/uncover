// Restart kits API (M2 item 4, MASTER_PROMPT.md section 7.4).
//   GET  /api/restart                 open threads, focus first, with kit state
//   GET  /api/restart/:id             one kit: where it lives, resume command, next step, last status
//   POST /api/restart/:id             save the kit { folder, repo_url, chat_url, run_cmd, status_note, notion_url }
//   POST /api/restart/:id/restarted   he copied the command: log it as activity on the thread
// Paths and links only. The app never runs the command; Evan pastes it on his computer.
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { KitInputError, cleanFolder, cleanNotionUrl, cleanText, cleanUrl, EMPTY_KIT, livesInFocus, resumeCommand, tidyFlags, type Kit } from "./shared/restart";

export class RestartError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type ThreadRow = { id: number; slug: string; name: string; domain: string; status: string; next_step: string | null; lives_in: string | null; stall_reason: string | null; last_activity_at: string | null; focus_slot: number | null };
type KitRow = Kit & { last_restart_at: string | null; status_source: string | null; status_at: string | null };
const OPEN = `status NOT IN ('killed','done')`;

async function kitFor(env: Env, id: number): Promise<{ kit: Kit; last_restart_at: string | null; saved: boolean; suggested: boolean; status_source?: string | null; status_at?: string | null }> {
  const row = await env.DB.prepare(`SELECT folder, repo_url, chat_url, run_cmd, status_note, notion_url, status_source, status_at, last_restart_at FROM restart_kits WHERE thread_id = ?`).bind(id).first<KitRow>();
  if (row) {
    const { last_restart_at, status_source, status_at, ...kit } = row;
    return { kit, last_restart_at, saved: true, suggested: false, status_source, status_at };
  }
  // No kit yet: suggest the repo the matcher (or Evan) tied to this thread, newest push first.
  const repo = await env.DB.prepare(`SELECT html_url FROM repos WHERE thread_id = ? AND is_archived = 0 AND html_url IS NOT NULL ORDER BY pushed_at DESC LIMIT 1`).bind(id).first<{ html_url: string }>().catch(() => null);
  return { kit: { ...EMPTY_KIT, repo_url: repo?.html_url ?? null }, last_restart_at: null, saved: false, suggested: !!repo };
}

export async function handleRestart(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  const m = /^\/api\/restart(?:\/(\d+))?(\/restarted)?\/?$/.exec(url.pathname);
  if (!m) return null;
  const now = (deps.now ?? (() => new Date()))();
  const id = m[1] ? Number(m[1]) : null;
  try {
    if (request.method === "GET" && id === null) {
      const { results } = await env.DB.prepare(
        `SELECT t.id, t.name, t.domain, t.status, t.next_step, t.focus_slot, t.lives_in, t.last_activity_at,
                k.folder, k.repo_url, k.chat_url, k.last_restart_at,
                (SELECT html_url FROM repos r WHERE r.thread_id = t.id AND r.is_archived = 0 ORDER BY r.pushed_at DESC LIMIT 1) AS matched_repo
         FROM threads t LEFT JOIN restart_kits k ON k.thread_id = t.id
         WHERE t.${OPEN} AND t.domain != 'Self'
         ORDER BY t.focus_slot IS NULL, t.focus_slot, t.last_activity_at IS NULL, t.last_activity_at DESC, t.rank_position IS NULL, t.rank_position, t.name`).all<{
        id: number; name: string; domain: string; status: string; next_step: string | null; focus_slot: number | null; lives_in: string | null; last_activity_at: string | null;
        folder: string | null; repo_url: string | null; chat_url: string | null; last_restart_at: string | null; matched_repo: string | null }>();
      return json({
        threads: results.map((t) => ({
          id: t.id, name: t.name, domain: t.domain, status: t.status, next_step: t.next_step, focus_slot: t.focus_slot,
          ready: !!(t.folder || t.repo_url || t.matched_repo),
          where: t.folder ? "folder" : t.repo_url || t.matched_repo ? "repo" : t.chat_url ? "chat" : null,
          last_restart_at: t.last_restart_at, last_activity_at: t.last_activity_at,
        })),
      });
    }
    if (id === null) return json({ error: "method_not_allowed" }, 405);
    const t = await env.DB.prepare(`SELECT id, slug, name, domain, status, next_step, lives_in, stall_reason, last_activity_at, focus_slot FROM threads WHERE id = ?`).bind(id).first<ThreadRow>();
    if (!t) return json({ error: "not_found" }, 404);

    if (request.method === "GET" && !m[2]) {
      const k = await kitFor(env, id);
      const events = await env.DB.prepare(`SELECT summary, occurred_at FROM thread_events WHERE thread_id = ? ORDER BY occurred_at DESC, id DESC LIMIT 3`).bind(id)
        .all<{ summary: string; occurred_at: string }>().then((r) => r.results).catch(() => []);
      return json({
        thread: { id: t.id, slug: t.slug, name: t.name, domain: t.domain, status: t.status, next_step: t.next_step, lives_in: t.lives_in, stall_reason: t.stall_reason, last_activity_at: t.last_activity_at, focus_slot: t.focus_slot },
        kit: k.kit, saved: k.saved, suggested_repo: k.suggested, last_restart_at: k.last_restart_at, status_source: k.status_source ?? null, status_at: k.status_at ?? null,
        resume: resumeCommand(k.kit, t.slug),
        tidy: tidyFlags(k.kit, t.slug),
        ask_first: livesInFocus(t.lives_in),
        events,
      });
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const stamp = now.toISOString();

    if (m[2]) {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO restart_kits (thread_id, last_restart_at) VALUES (?, ?) ON CONFLICT(thread_id) DO UPDATE SET last_restart_at = excluded.last_restart_at, updated_at = excluded.last_restart_at`).bind(id, stamp),
        env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = 'restart_kit', updated_at = ? WHERE id = ?`).bind(stamp, stamp, id),
        env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'restart_kit', 'Restarted from the restart kit', ?)`).bind(id, stamp),
      ]);
      return json({ ok: true });
    }

    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) throw new RestartError("bad request");
    const kit: Kit = {
      folder: cleanFolder(body.folder),
      repo_url: cleanUrl(body.repo_url, "repo link"),
      chat_url: cleanUrl(body.chat_url, "chat link"),
      run_cmd: cleanText(body.run_cmd),
      status_note: cleanText(body.status_note, 400),
      notion_url: cleanNotionUrl(body.notion_url),
    };
    if (suggestsCrisis(`${kit.run_cmd ?? ""} ${kit.status_note ?? ""}`)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    await env.DB.prepare(
      `INSERT INTO restart_kits (thread_id, folder, repo_url, chat_url, run_cmd, status_note, status_source, status_at, notion_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET folder = excluded.folder, repo_url = excluded.repo_url, chat_url = excluded.chat_url,
         run_cmd = excluded.run_cmd,
         notion_edited_at = CASE WHEN excluded.notion_url IS restart_kits.notion_url THEN restart_kits.notion_edited_at ELSE NULL END,
         notion_url = excluded.notion_url,
         status_source = CASE WHEN excluded.status_note IS restart_kits.status_note THEN restart_kits.status_source WHEN excluded.status_note IS NULL THEN NULL ELSE 'evan' END,
         status_at = CASE WHEN excluded.status_note IS restart_kits.status_note THEN restart_kits.status_at ELSE excluded.updated_at END,
         status_note = excluded.status_note, updated_at = excluded.updated_at`)
      .bind(id, kit.folder, kit.repo_url, kit.chat_url, kit.run_cmd, kit.status_note, kit.status_note ? "evan" : null, kit.status_note ? stamp : null, kit.notion_url ?? null, stamp).run();
    return json({ ok: true, kit, resume: resumeCommand(kit, t.slug), tidy: tidyFlags(kit, t.slug) });
  } catch (e) {
    if (e instanceof RestartError || e instanceof KitInputError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
