// ASRS v1.1 Part A screener API (M5 item 5).
//   GET  /api/asrs              -> { latest: { date, marked, line } | null, can_save }
//   POST /api/asrs { answers }  -> { marked, at_threshold, line, saved }
// The answers and result are stored only encrypted. Without ENCRYPTION_KEY the result shows once and nothing is stored.
import type { Env } from "./env";
import { decryptField, encryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { asrsLine, scoreAsrs, validAnswers } from "./shared/asrs";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The latest result, decrypted in memory. Null without a result or a key. */
export async function latestAsrs(env: Env): Promise<{ date: string; marked: number; line: string } | null> {
  if (!env.ENCRYPTION_KEY) return null;
  const row = await env.DB.prepare(`SELECT result_enc, created_at FROM screener_results WHERE screener = 'asrs_a' ORDER BY id DESC LIMIT 1`).first<{ result_enc: string; created_at: string }>().catch(() => null);
  if (!row) return null;
  const tzRow = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = tzRow?.value && validTimeZone(tzRow.value) ? tzRow.value : "America/New_York";
  try {
    const r = JSON.parse(await decryptField(await importKey(env.ENCRYPTION_KEY), row.result_enc)) as { marked?: unknown };
    if (!Number.isInteger(r.marked)) return null;
    const date = localNow(new Date(row.created_at), tz).date;
    return { date, marked: r.marked as number, line: asrsLine(r.marked as number, fmt(date)) };
  } catch {
    return null;
  }
}

export async function handleAsrs(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (!/^\/api\/asrs\/?$/.test(url.pathname)) return null;
  if (request.method === "GET") return json({ latest: await latestAsrs(env), can_save: !!env.ENCRYPTION_KEY });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as { answers?: unknown } | null;
  const answers = validAnswers(body?.answers);
  if (!answers) return json({ error: "bad_request", reason: "answer all 6 questions" }, 400);
  const s = scoreAsrs(answers);
  let saved = false;
  if (env.ENCRYPTION_KEY) {
    const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), JSON.stringify({ answers, marked: s.marked }));
    await env.DB.prepare(`INSERT INTO screener_results (screener, result_enc) VALUES ('asrs_a', ?)`).bind(enc).run();
    saved = true;
  }
  return json({ ...s, line: asrsLine(s.marked), saved });
}
