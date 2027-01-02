// Shared thread status changes, so every screen that parks, kills or brings back a thread writes the same rows.
// Used by the coach chat confirm (src/coachThread.ts) and Your Map (src/map.ts).
// Park: parked for 30 days (it comes back for a call). Kill: killed (a win, not a failure). Both leave focus.
import type { Env } from "./env";
import { PARK_DAYS_COACH } from "./shared/coach";

export const PARK_DAYS_THREAD = PARK_DAYS_COACH;

/** Statements that park or kill a thread and log one event. Run them in one batch. */
export function parkOrKillStatements(env: Env, id: number, kind: "park" | "kill", now: Date, source: string, summary: string): D1PreparedStatement[] {
  const stamp = now.toISOString();
  const status = kind === "park" ? "parked" : "killed";
  const due = kind === "park" ? new Date(now.getTime() + PARK_DAYS_THREAD * 86400000).toISOString() : null;
  return [
    env.DB.prepare(`UPDATE threads SET status = ?, decision_due_at = ?, focus_slot = NULL, last_activity_at = ?, activity_source = ?, updated_at = ? WHERE id = ?`)
      .bind(status, due, stamp, source, stamp, id),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, ?, ?, ?)`).bind(id, source, summary, stamp),
  ];
}

/** Statements that make a parked, unsure or unswept thread active again and log one event. */
export function bringBackStatements(env: Env, id: number, now: Date, source: string, summary: string): D1PreparedStatement[] {
  const stamp = now.toISOString();
  return [
    env.DB.prepare(`UPDATE threads SET status = 'active', decision_due_at = NULL, last_activity_at = ?, activity_source = ?, updated_at = ? WHERE id = ?`)
      .bind(stamp, source, stamp, id),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, ?, ?, ?)`).bind(id, source, summary, stamp),
  ];
}
