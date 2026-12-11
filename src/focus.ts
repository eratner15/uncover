// Focus v1 (M1 item 4a). Up to 3 threads in focus; a session is one thread, one step, one timer.
// Evan chose a warn-only switch guard: the server records whether a session was in focus and how many
// threads were touched today, and never blocks a start. No scores, streaks or points (M1 item 9).
import type { Env } from "./env";

export const FOCUS_CAP = 3;
export const IDEA_COOLING_HOURS = 72; // novelty chase: park now, look again in 3 days
export class FocusError extends Error {}

type T = { id: number; name: string; domain: string; status: string; next_step: string | null; sweep_rating: string | null; rank_position: number | null; focus_slot: number | null };

const now = () => new Date().toISOString();
const int = (v: unknown, name: string): number => {
  if (!Number.isInteger(v) || (v as number) < 1) throw new FocusError(`bad ${name}`);
  return v as number;
};
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Start of "today" from the client (local midnight as ISO). Falls back to the last 24 hours. */
function since(v: unknown): string {
  const s = typeof v === "string" ? v : "";
  const d = new Date(s);
  if (!s || Number.isNaN(d.getTime()) || Date.now() - d.getTime() > 36 * 3600 * 1000 || d.getTime() > Date.now()) {
    return new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  }
  return d.toISOString();
}

async function threads(env: Env): Promise<T[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, status, next_step, sweep_rating, rank_position, focus_slot FROM threads
     WHERE domain != 'Self' AND status NOT IN ('killed','done')
     ORDER BY rank_position IS NULL, rank_position, name`,
  ).all<T>();
  return results;
}

const view = (t: T) => ({ id: t.id, name: t.name, domain: t.domain, status: t.status, next_step: t.next_step, rating: t.sweep_rating, rank: t.rank_position, slot: t.focus_slot });

/** First visit after a ranking exists: suggest the top 3 live threads as the focus set. */
async function seedFocus(env: Env, all: T[]): Promise<boolean> {
  if (all.some((t) => t.focus_slot !== null)) return false;
  const top = all.filter((t) => t.rank_position !== null && t.status !== "parked").slice(0, FOCUS_CAP);
  if (!top.length) return false;
  await env.DB.batch(top.map((t, i) => env.DB.prepare(`UPDATE threads SET focus_slot = ?, updated_at = ? WHERE id = ?`).bind(i + 1, now(), t.id)));
  return true;
}

export async function getFocus(env: Env, sinceParam: unknown) {
  let all = await threads(env);
  if (await seedFocus(env, all)) all = await threads(env);
  const from = since(sinceParam);
  const { results: touched } = await env.DB.prepare(
    `SELECT DISTINCT t.id, t.name FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.started_at >= ? ORDER BY s.started_at`,
  ).bind(from).all<{ id: number; name: string }>();
  const active = await env.DB.prepare(
    `SELECT s.id, s.thread_id, s.step, s.planned_minutes, s.started_at, s.parked_thoughts, s.in_focus, t.name AS thread_name
     FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1`,
  ).first();
  return {
    cap: FOCUS_CAP,
    focus: all.filter((t) => t.focus_slot !== null).sort((a, b) => a.focus_slot! - b.focus_slot!).map(view),
    others: all.filter((t) => t.focus_slot === null).map(view),
    touched_today: touched,
    active,
  };
}

/** Replace the focus set. At most 3, live threads only. Order sets the slot. */
export async function setFocus(env: Env, body: Record<string, unknown>): Promise<void> {
  const ids = Array.isArray(body.ids) ? body.ids : null;
  if (!ids || ids.length > FOCUS_CAP || new Set(ids).size !== ids.length) throw new FocusError(`pick up to ${FOCUS_CAP} different threads`);
  ids.forEach((id) => int(id, "thread id"));
  const live = new Set((await threads(env)).map((t) => t.id));
  if (!ids.every((id) => live.has(id as number))) throw new FocusError("unknown or closed thread");
  const stamp = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE threads SET focus_slot = NULL, updated_at = ? WHERE focus_slot IS NOT NULL`).bind(stamp),
    ...ids.map((id, i) => env.DB.prepare(`UPDATE threads SET focus_slot = ?, updated_at = ? WHERE id = ?`).bind(i + 1, stamp, id)),
  ]);
}

/** Start a session. An open session ends as "switched" (switching is logged, never blocked). */
export async function startSession(env: Env, body: Record<string, unknown>) {
  const threadId = int(body.thread_id, "thread id");
  const minutes = Number(body.minutes);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 120) throw new FocusError("minutes must be 5 to 120");
  const t = await env.DB.prepare(`SELECT id, next_step, focus_slot, status FROM threads WHERE id = ?`).bind(threadId).first<{ id: number; next_step: string | null; focus_slot: number | null; status: string }>();
  if (!t || t.status === "killed") throw new FocusError("unknown or closed thread");
  const step = text(body.step, 500) || t.next_step || "Decide the next step.";
  const stamp = now();
  const r = await env.DB.batch([
    env.DB.prepare(`UPDATE focus_sessions SET ended_at = ?, outcome = 'switched', updated_at = ? WHERE ended_at IS NULL`).bind(stamp, stamp),
    env.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, planned_minutes, in_focus, started_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(threadId, step, minutes, t.focus_slot !== null ? 1 : 0, stamp),
  ]);
  void r;
  const row = await env.DB.prepare(`SELECT id FROM focus_sessions WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`).first<{ id: number }>();
  return { session_id: row!.id };
}

/** Novelty chase: capture the thought in seconds, park it for 3 days, stay in the session. */
export async function parkThought(env: Env, body: Record<string, unknown>): Promise<void> {
  const idea = text(body.text, 2000);
  if (!idea) throw new FocusError("text is required");
  const cooling = new Date(Date.now() + IDEA_COOLING_HOURS * 3600 * 1000).toISOString();
  const stmts = [env.DB.prepare(`INSERT INTO idea_inbox (idea, cooling_until) VALUES (?, ?)`).bind(idea, cooling)];
  if (Number.isInteger(body.session_id)) {
    stmts.push(env.DB.prepare(`UPDATE focus_sessions SET parked_thoughts = parked_thoughts + 1, updated_at = ? WHERE id = ? AND ended_at IS NULL`).bind(now(), body.session_id));
  }
  await env.DB.batch(stmts);
}

const OUTCOMES = ["done", "moved", "stuck"] as const;
const SUMMARY: Record<(typeof OUTCOMES)[number], string> = { done: "Focus session: step done", moved: "Focus session: moved forward", stuck: "Focus session: stuck" };

/** End a session with one tap and the next step. The next step goes on the thread. */
export async function endSession(env: Env, body: Record<string, unknown>): Promise<void> {
  const id = int(body.session_id, "session id");
  const outcome = String(body.outcome) as (typeof OUTCOMES)[number];
  if (!OUTCOMES.includes(outcome)) throw new FocusError("bad outcome");
  const s = await env.DB.prepare(`SELECT thread_id, step, ended_at FROM focus_sessions WHERE id = ?`).bind(id).first<{ thread_id: number; step: string; ended_at: string | null }>();
  if (!s) throw new FocusError("unknown session");
  if (s.ended_at) return; // already ended (double tap)
  const next = text(body.next_step, 500);
  const stamp = now();
  const stmts = [
    env.DB.prepare(`UPDATE focus_sessions SET ended_at = ?, outcome = ?, next_step = ?, updated_at = ? WHERE id = ? AND ended_at IS NULL`).bind(stamp, outcome, next || null, stamp, id),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'focus', ?, ?)`).bind(s.thread_id, `${SUMMARY[outcome]}. ${s.step}`, stamp),
    env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = 'focus', updated_at = ? WHERE id = ?`).bind(stamp, stamp, s.thread_id),
  ];
  if (next) stmts.push(env.DB.prepare(`UPDATE threads SET next_step = ? WHERE id = ?`).bind(next, s.thread_id));
  await env.DB.batch(stmts);
}
