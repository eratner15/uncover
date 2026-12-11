// Snap kit API (M4 item 1).
//   GET  /api/snap   this week's catches (plain count) and the stock line
//   POST /api/snap   { kind, signals, choice, tipp, note, seconds, from } log one use
// The note is crisis-checked, then stored only encrypted. Without a key the note is dropped.
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { encryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { catchLine, cleanSignals, SNAP_CHOICES, STOCK_LINE, TIPP } from "./shared/snap";

export class SnapError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Start of the local week (Monday 00:00) as an ISO time. */
async function weekStart(env: Env, now: Date): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  const local = localNow(now, tz);
  const d = new Date(`${local.date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  // Step back to local midnight, then to Monday.
  return new Date(now.getTime() - (dow * 1440 + local.minutes) * 60000).toISOString();
}

export async function snapWeek(env: Env, now: Date): Promise<{ caught: number; after: number }> {
  const since = await weekStart(env, now);
  const r = await env.DB.prepare(`SELECT SUM(kind = 'about_to') AS caught, SUM(kind = 'after') AS after FROM snap_events WHERE created_at >= ?`).bind(since).first<{ caught: number | null; after: number | null }>();
  return { caught: r?.caught ?? 0, after: r?.after ?? 0 };
}

export async function handleSnap(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/snap") return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET") {
    const w = await snapWeek(env, now);
    return json({ ...w, line: catchLine(w.caught), stock_line: STOCK_LINE });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const b = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    const kind = b.kind === "about_to" || b.kind === "after" ? b.kind : null;
    if (!kind) throw new SnapError("kind must be about_to or after");
    const choice = b.choice == null ? null : SNAP_CHOICES.find((c) => c.key === b.choice)?.key ?? null;
    if (b.choice != null && !choice) throw new SnapError("unknown choice");
    const tipp = b.tipp == null ? null : TIPP.find((t) => t.key === b.tipp)?.key ?? null;
    if (b.tipp != null && !tipp) throw new SnapError("unknown tipp");
    const seconds = Number(b.seconds ?? 0);
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600) throw new SnapError("bad seconds");
    const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
    if (note && suggestsCrisis(note)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    const from = typeof b.from === "string" && /^[a-z0-9_:-]{1,30}$/.test(b.from) ? b.from : null;
    let noteEnc: string | null = null;
    if (note && env.ENCRYPTION_KEY) noteEnc = await encryptField(await importKey(env.ENCRYPTION_KEY), note);
    const r = await env.DB.prepare(`INSERT INTO snap_events (kind, signals, choice, tipp, note_enc, seconds, from_screen, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(kind, JSON.stringify(cleanSignals(b.signals)), choice, tipp, noteEnc, seconds, from, now.toISOString(), now.toISOString()).run();
    const w = await snapWeek(env, now);
    return json({ ok: true, id: Number(r.meta.last_row_id), note_saved: !!noteEnc, ...w, line: catchLine(w.caught) });
  } catch (e) {
    if (e instanceof SnapError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
