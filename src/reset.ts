// Reset API: logs one reset. Never stores what Evan says. Loudness is stored only encrypted.
import { encryptField, importKey } from "./crypto";
import { BODY_ACTIONS, NEXT, SPIRALS } from "./shared/reset";
import type { Env } from "./env";

export class ResetError extends Error {}

const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);
const loud = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? (v as number) : null);

export async function saveReset(env: Env, body: Record<string, unknown>): Promise<{ id: number; loudness_saved: boolean }> {
  const spiral = body.spiral == null ? null : oneOf(body.spiral, SPIRALS.map((s) => s.id));
  if (body.spiral != null && !spiral) throw new ResetError("bad spiral");
  const bodyAction = body.body_action == null ? null : oneOf(body.body_action, [...BODY_ACTIONS.map((b) => b.id), "skipped"]);
  if (body.body_action != null && !bodyAction) throw new ResetError("bad body_action");
  const next = body.next == null ? null : oneOf(body.next, NEXT);
  if (body.next != null && !next) throw new ResetError("bad next");
  const seconds = Number(body.seconds);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 7200) throw new ResetError("bad seconds");
  const from = typeof body.from === "string" && /^[a-z0-9_:-]{1,30}$/.test(body.from) ? body.from : null;

  const before = loud(body.loud_before);
  const after = loud(body.loud_after);
  let beforeEnc: string | null = null;
  let afterEnc: string | null = null;
  let saved = false;
  if ((before || after) && env.ENCRYPTION_KEY) {
    const key = await importKey(env.ENCRYPTION_KEY);
    beforeEnc = before ? await encryptField(key, String(before)) : null;
    afterEnc = after ? await encryptField(key, String(after)) : null;
    saved = true;
  }
  const r = await env.DB.prepare(
    `INSERT INTO reset_sessions (spiral, body_action, next, loud_before_enc, loud_after_enc, seconds, from_screen) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(spiral, bodyAction, next, beforeEnc, afterEnc, seconds, from).run();
  return { id: Number(r.meta.last_row_id), loudness_saved: saved };
}
