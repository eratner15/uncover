// Coach chat changes a thread, only after Evan taps to confirm (M6 item 4; uploaded master prompt v1 phase F).
//   POST /api/coach/thread { kind: park | kill | step | new, thread_id?, step?, name?, domain? }
// The coach only proposes (an ACTION line); this route runs only from the confirm tap on the phone.
// Park: parked for 30 days (it comes back for a call). Kill: killed (a win, not a failure). Step: a new next step.
// New: a new active thread, but only with a domain, and the phone first shows how many threads are open (rule: finish first).
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { cleanThreadName, cleanThreadStep, THREAD_DOMAINS, PARK_DAYS_COACH, slugFor } from "./shared/coach";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const OPEN = `status NOT IN ('killed','done','parked') AND merged_into IS NULL AND domain != 'Self'`;

export async function openThreadCount(env: Env): Promise<number> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM threads WHERE ${OPEN}`).first<{ n: number }>())?.n ?? 0;
}

export async function handleCoachThread(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/coach/thread") return null;
  if (request.method === "GET") return json({ open: await openThreadCount(env) });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const now = (deps.now ?? (() => new Date()))();
  const stamp = now.toISOString();
  const kind = b.kind;

  if (kind === "new") {
    const name = cleanThreadName(b.name);
    if (!name) return json({ error: "bad_request", reason: "name the thread" }, 400);
    if (typeof b.domain !== "string" || !(THREAD_DOMAINS as readonly string[]).includes(b.domain)) return json({ error: "bad_request", reason: "pick an area" }, 400);
    if (suggestsCrisis(name)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let slug = slugFor(name);
    for (let i = 2; await env.DB.prepare(`SELECT 1 FROM threads WHERE slug = ?`).bind(slug).first(); i++) slug = `${slugFor(name)}-${i}`;
    const r = await env.DB.prepare(`INSERT INTO threads (slug, name, domain, status, last_activity_at, activity_source, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, 'coach', ?, ?)`)
      .bind(slug, name, b.domain, stamp, stamp, stamp).run();
    const id = Number(r.meta.last_row_id);
    await env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'coach', 'New thread from the coach chat.', ?)`).bind(id, stamp).run();
    return json({ ok: true, thread_id: id, open: await openThreadCount(env) });
  }

  const id = b.thread_id;
  if (!Number.isInteger(id)) return json({ error: "bad_request", reason: "thread_id is required" }, 400);
  const t = await env.DB.prepare(`SELECT id, name, status FROM threads WHERE id = ?`).bind(id).first<{ id: number; name: string; status: string }>();
  if (!t) return json({ error: "not_found" }, 404);

  if (kind === "step") {
    const step = cleanThreadStep(b.step);
    if (!step) return json({ error: "bad_request", reason: "write the next step" }, 400);
    if (suggestsCrisis(step)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    await env.DB.batch([
      env.DB.prepare(`UPDATE threads SET next_step = ?, status = CASE WHEN status IN ('unknown','stalled') THEN 'active' ELSE status END, last_activity_at = ?, activity_source = 'coach', updated_at = ? WHERE id = ?`).bind(step, stamp, stamp, id),
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'coach', ?, ?)`).bind(id, `Next step from the coach chat: ${step}`, stamp),
    ]);
    return json({ ok: true });
  }
  if (kind === "park" || kind === "kill") {
    const status = kind === "park" ? "parked" : "killed";
    const due = kind === "park" ? new Date(now.getTime() + PARK_DAYS_COACH * 86400000).toISOString() : null;
    await env.DB.batch([
      env.DB.prepare(`UPDATE threads SET status = ?, decision_due_at = ?, focus_slot = NULL, last_activity_at = ?, activity_source = 'coach', updated_at = ? WHERE id = ?`).bind(status, due, stamp, stamp, id),
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'coach', ?, ?)`).bind(id, kind === "park" ? "Parked from the coach chat. It comes back in 30 days." : "Killed from the coach chat. Closing a thread is a win.", stamp),
    ]);
    return json({ ok: true, open: await openThreadCount(env) });
  }
  return json({ error: "bad_request", reason: "kind must be park, kill, step or new" }, 400);
}
