// Paste import API (M3 item 3, MASTER_PROMPT.md section 11.5).
//   POST /api/restart/:id/paste        { text }  -> a draft { status, next_step, blocker }. Saves nothing.
//   POST /api/restart/:id/paste/save   { status, next_step, blocker } -> kit status, thread next step, thread event
// The pasted text itself is never stored. Haiku (job ingest_summary) drafts when it can; a plain parser otherwise.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { COACH_RULES } from "./prompts";
import { cleanField, PASTE_JOB, PASTE_MAX, parsePasteReply, pasteEvent, plainDraft, type PasteDraft } from "./shared/paste";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handlePaste(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/restart\/(\d+)\/paste(\/save)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  const id = Number(m[1]);
  const t = await env.DB.prepare(`SELECT id, domain FROM threads WHERE id = ?`).bind(id).first<{ id: number; domain: string }>();
  if (!t) return json({ error: "not_found" }, 404);
  const now = (deps.now ?? (() => new Date()))();

  if (!m[2]) {
    const text = typeof body.text === "string" ? body.text.slice(0, PASTE_MAX).trim() : "";
    if (!text) return json({ error: "bad_request", reason: "paste some text first" }, 400);
    if (suggestsCrisis(text)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let draft: PasteDraft | null = null;
    let notice: string | null = null;
    try {
      const r = await callClaude(env, { job: "ingest_summary", system: `${COACH_RULES}\n\n${PASTE_JOB}`, messages: [{ role: "user", content: `Pasted text:\n${text}` }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parsePasteReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) draft = parsed; else notice = "I could not read that well. Here is a plain read. Fix anything that is off.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Here is a plain read."
        : "The reader did not answer. Here is a plain read.";
    }
    const source = draft ? "coach" : "plain";
    draft ??= plainDraft(text);
    return json({ draft, source, notice });
  }

  const d: PasteDraft = { status: cleanField(body.status), next_step: cleanField(body.next_step, 120), blocker: cleanField(body.blocker) };
  if (!d.status && !d.next_step && !d.blocker) return json({ error: "bad_request", reason: "nothing to save" }, 400);
  if (suggestsCrisis([d.status, d.next_step, d.blocker].join(" "))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const stamp = now.toISOString();
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(`UPDATE threads SET next_step = COALESCE(?, next_step), last_activity_at = ?, activity_source = 'paste', updated_at = ? WHERE id = ?`).bind(d.next_step, stamp, stamp, id),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'paste', ?, ?)`).bind(id, pasteEvent(d), stamp),
  ];
  if (d.status) {
    stmts.push(env.DB.prepare(
      `INSERT INTO restart_kits (thread_id, status_note, status_source, status_at, updated_at) VALUES (?, ?, 'paste', ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET status_note = excluded.status_note, status_source = 'paste', status_at = excluded.status_at, updated_at = excluded.updated_at`,
    ).bind(id, d.status, stamp, stamp));
  }
  await env.DB.batch(stmts);
  return json({ ok: true, saved: d });
}
