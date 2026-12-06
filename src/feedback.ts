// Feedback loop: Evan's notes about the app, saved from any screen. Build sessions fix them
// (scripts/feedback.ts) and Home shows each fix once. Plain text: these are notes about the app,
// not thoughts or mood, so they are not in the encrypted field set.
import type { Env } from "./env";

export const KINDS = ["bug", "confusing", "idea", "love"] as const;
const MAX_TEXT = 4000;

export class FeedbackError extends Error {}

export async function addFeedback(env: Env, body: Record<string, unknown>): Promise<{ id: number }> {
  const kind = String(body.kind ?? "");
  if (!(KINDS as readonly string[]).includes(kind)) throw new FeedbackError("bad kind");
  const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
  if (!text) throw new FeedbackError("text is required");
  const screen = typeof body.screen === "string" && /^[a-z0-9_:-]{1,40}$/i.test(body.screen) ? body.screen : "unknown";
  const ctx = body.context && typeof body.context === "object" && !Array.isArray(body.context) ? body.context : {};
  const context = JSON.stringify(ctx).slice(0, 2000);
  const r = await env.DB.prepare(`INSERT INTO app_feedback (kind, text, screen, context) VALUES (?, ?, ?, ?)`).bind(kind, text, screen, context).run();
  return { id: Number(r.meta.last_row_id) };
}

/** Fixes Evan has not seen yet, newest first. */
export async function unseenFixes(env: Env): Promise<Array<{ id: number; text: string; resolution: string | null }>> {
  const { results } = await env.DB.prepare(
    `SELECT id, text, resolution FROM app_feedback WHERE status = 'fixed' AND seen_at IS NULL ORDER BY resolved_at DESC LIMIT 5`,
  ).all<{ id: number; text: string; resolution: string | null }>();
  return results;
}

export async function markSeen(env: Env, ids: unknown): Promise<void> {
  const list = Array.isArray(ids) ? ids.filter((x): x is number => Number.isInteger(x)).slice(0, 50) : [];
  if (!list.length) throw new FeedbackError("ids required");
  await env.DB.prepare(`UPDATE app_feedback SET seen_at = ?1, updated_at = ?1 WHERE seen_at IS NULL AND id IN (${list.map(() => "?").join(",")})`)
    .bind(new Date().toISOString(), ...list)
    .run();
}
