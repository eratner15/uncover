// Daily catch log (M4 item 2).
//   POST /api/catch   { day: snapped | caught | caught_early | calm } for tonight's evening date (one per date; a redo replaces)
// Stored only encrypted. Without a key nothing is stored and the reply says so.
import type { Env } from "./env";
import { decryptField, encryptField, importKey } from "./crypto";
import { eveningDate } from "./evening/routes";
import { getEveningSettings } from "./push/evening";
import { isCatchDay, type CatchCounts } from "./shared/snap";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Counts for the local dates given (the review's 7 days), plus Snap kit catches since `since`. */
export async function catchCounts(env: Env, days: string[], since: string): Promise<CatchCounts> {
  const c: CatchCounts = { caught: 0, caught_early: 0, snapped: 0, calm: 0, kit_catches: 0 };
  const kit = await env.DB.prepare(`SELECT COUNT(*) AS n FROM snap_events WHERE kind = 'about_to' AND created_at >= ?`).bind(since).first<{ n: number }>().catch(() => null);
  c.kit_catches = kit?.n ?? 0;
  if (!env.ENCRYPTION_KEY || !days.length) return c;
  const key = await importKey(env.ENCRYPTION_KEY);
  const { results } = await env.DB.prepare(`SELECT day_enc FROM catch_log WHERE date >= ? AND date <= ?`).bind(days[0], days[days.length - 1]).all<{ day_enc: string }>();
  for (const r of results) {
    const v = await decryptField(key, r.day_enc).catch(() => "");
    if (isCatchDay(v)) c[v]++;
  }
  return c;
}

export async function handleCatch(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/catch") return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const now = (deps.now ?? (() => new Date()))();
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (!isCatchDay(b.day)) return json({ error: "bad_request", reason: "day must be snapped, caught, caught_early or calm" }, 400);
  if (!env.ENCRYPTION_KEY) return json({ ok: true, saved: false });
  const date = eveningDate(now, (await getEveningSettings(env.DB)).timezone);
  const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), b.day);
  await env.DB.prepare(`INSERT INTO catch_log (date, day_enc, created_at, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET day_enc = excluded.day_enc, updated_at = excluded.updated_at`).bind(date, enc, now.toISOString(), now.toISOString()).run();
  return json({ ok: true, saved: true, date });
}
