// Behavioral activation API (M4 item 8).
//   GET  /api/activation  -> { offer: two low mornings in a row and nothing logged today, today: status or null, options: 3 }
//   POST /api/activation  { status: picked | done | skipped, key? } -> one row per local day (a later status replaces it)
// Mood comes from the morning check-in (1 to 5, stored only encrypted). Without ENCRYPTION_KEY no mood can be read,
// so there is no offer. The words of an own action are never sent or stored, only the key "own".
import type { Env } from "./env";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { isActivationStatus, isActivity, lowTwoDays, optionsFor, shiftDay } from "./shared/activation";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function today(env: Env, now: Date): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  return localNow(now, tz).date;
}

/** Morning moods for the last 3 local days, decrypted. Empty without a key or on a bad row. */
async function recentMoods(env: Env, day: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!env.ENCRYPTION_KEY) return out;
  const key = await importKey(env.ENCRYPTION_KEY);
  const { results } = await env.DB.prepare(`SELECT date, mood_enc FROM checkins WHERE type = 'morning' AND mood_enc IS NOT NULL AND date >= ? AND date <= ? ORDER BY id`)
    .bind(shiftDay(day, -2), day).all<{ date: string; mood_enc: string }>();
  for (const r of results ?? []) {
    const n = Number(await decryptField(key, r.mood_enc).catch(() => "NaN"));
    if (Number.isInteger(n) && n >= 1 && n <= 5) out.set(r.date, n);
  }
  return out;
}

export async function handleActivation(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (!/^\/api\/activation\/?$/.test(url.pathname)) return null;
  const now = (deps.now ?? (() => new Date()))();
  const day = await today(env, now);

  if (request.method === "GET") {
    const [moods, row, done] = await Promise.all([
      recentMoods(env, day),
      env.DB.prepare(`SELECT status, activity_key FROM activation_events WHERE date = ?`).bind(day).first<{ status: string; activity_key: string | null }>(),
      env.DB.prepare(`SELECT activity_key FROM activation_events WHERE status = 'done' AND date >= ? AND activity_key IS NOT NULL`).bind(shiftDay(day, -7)).all<{ activity_key: string }>(),
    ]);
    const low = lowTwoDays(moods, day);
    return json({
      date: day,
      offer: low && !row,
      today: row ? { status: row.status, key: row.activity_key } : null,
      options: optionsFor(day, new Set((done.results ?? []).map((r) => r.activity_key))),
    });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  if (!isActivationStatus(body.status)) return json({ error: "bad_request", reason: "status must be picked, done or skipped" }, 400);
  if (body.key != null && !isActivity(body.key)) return json({ error: "bad_request", reason: "unknown action" }, 400);
  if (body.status !== "skipped" && body.key == null) return json({ error: "bad_request", reason: "pick an action" }, 400);
  const key = (body.key as string | undefined) ?? null;
  const stamp = now.toISOString();
  await env.DB.prepare(
    `INSERT INTO activation_events (date, activity_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET activity_key = COALESCE(excluded.activity_key, activation_events.activity_key), status = excluded.status, updated_at = excluded.updated_at`,
  ).bind(day, key, body.status, stamp, stamp).run();
  return json({ ok: true, date: day });
}
