// Clinician summary API (M4 item 10).
//   GET /api/summary?days=30|90  -> { from, to, days, sections: [{ title, lines }], note, complete }
// Patterns only. Encrypted rows are decrypted in memory to count labels (feeling, cut link, catch day, mood) and the
// text is dropped at once. No thought, note or chain text ever leaves this function. Without ENCRYPTION_KEY the encrypted
// parts are left out and `complete` is false. Nothing is stored, and nothing is sent anywhere: Evan prints or saves it.
import type { Env } from "./env";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { shiftDay } from "./shared/activation";
import { isCatchDay } from "./shared/snap";
import { cleanTags } from "./shared/thought";
import { buildSummary, isSummaryPeriod, SHORT_SLEEP_HOURS, SUMMARY_NOTE, summaryText, type Counts, type SummaryInput } from "./shared/summary";
import { latestAsrs } from "./asrs";
import { skillState } from "./skills";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const bump = (c: Counts, k: unknown) => { if (typeof k === "string" && k) c[k] = (c[k] ?? 0) + 1; };
const round1 = (x: number) => Math.round(x * 10) / 10;

export async function gatherSummary(env: Env, now: Date, days: number): Promise<{ from: string; to: string; input: SummaryInput; complete: boolean }> {
  const tzRow = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = tzRow?.value && validTimeZone(tzRow.value) ? tzRow.value : "America/New_York";
  const to = localNow(now, tz).date;
  const from = shiftDay(to, -(days - 1));
  const since = new Date(now.getTime() - days * 86400000).toISOString();
  const all = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results ?? []).catch(() => [] as R[]);
  const key = env.ENCRYPTION_KEY ? await importKey(env.ENCRYPTION_KEY) : null;
  const open = async (v: string | null): Promise<string | null> => (key && v ? decryptField(key, v).catch(() => null) : null);

  const [catchRows, snaps, chains, repairs, facts, thoughts, rsd, mornings, focus, switches, threads, activation, skill] = await Promise.all([
    all<{ date: string; day_enc: string }>(`SELECT date, day_enc FROM catch_log WHERE date >= ? AND date <= ?`, from, to),
    all<{ kind: string; signals: string }>(`SELECT kind, signals FROM snap_events WHERE created_at >= ?`, since),
    all<{ chain_enc: string }>(`SELECT chain_enc FROM chain_analyses WHERE created_at >= ?`, since),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM repair_events WHERE created_at >= ?`).bind(since).first<{ n: number }>().catch(() => null),
    all<{ check_enc: string }>(`SELECT check_enc FROM facts_checks WHERE created_at >= ?`, since),
    all<{ distortion_tags: string }>(`SELECT distortion_tags FROM thought_records WHERE created_at >= ?`, since),
    all<{ action_key: string }>(`SELECT action_key FROM rsd_reframes WHERE created_at >= ?`, since),
    all<{ date: string; sleep_hours: number | null; mood_enc: string | null }>(`SELECT date, sleep_hours, mood_enc FROM checkins WHERE type = 'morning' AND date >= ? AND date <= ? ORDER BY id`, from, to),
    env.DB.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN ended_at IS NOT NULL THEN (julianday(ended_at) - julianday(started_at)) * 1440 ELSE 0 END) AS m FROM focus_sessions WHERE started_at >= ?`).bind(since).first<{ n: number; m: number | null }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM transitions WHERE planned_at >= ?`).bind(since).first<{ n: number }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM threads WHERE status IN ('active','stalled') AND domain != 'Self'`).first<{ n: number }>().catch(() => null),
    all<{ status: string }>(`SELECT status FROM activation_events WHERE date >= ? AND date <= ?`, from, to),
    skillState(env, now).catch(() => null),
  ]);

  const catches = { caught: 0, caught_early: 0, snapped: 0, calm: 0, logged: false };
  const snappedDays: string[] = [];
  for (const r of catchRows) {
    const v = await open(r.day_enc);
    if (!isCatchDay(v)) continue;
    catches.logged = true;
    catches[v]++;
    if (v === "snapped") snappedDays.push(r.date);
  }

  const signals: Counts = {};
  let about = 0, after = 0;
  for (const s of snaps) {
    if (s.kind === "about_to") about++; else after++;
    try { for (const k of JSON.parse(s.signals ?? "[]") as unknown[]) bump(signals, k); } catch { /* skip */ }
  }

  const cuts: Counts = {};
  for (const c of chains) { const t = await open(c.chain_enc); if (t) { try { bump(cuts, (JSON.parse(t) as { cut?: string }).cut); } catch { /* skip */ } } }

  const emotions: Counts = {}, fits: Counts = {};
  const drops: number[] = [];
  for (const f of facts) {
    const t = await open(f.check_enc);
    if (!t) continue;
    try {
      const j = JSON.parse(t) as { emotion?: string; fits?: string; before?: number; after?: number };
      bump(emotions, j.emotion); bump(fits, j.fits);
      if (typeof j.before === "number" && typeof j.after === "number") drops.push(j.before - j.after);
    } catch { /* skip */ }
  }

  const traps: Counts = {};
  for (const t of thoughts) { try { for (const k of cleanTags(JSON.parse(t.distortion_tags ?? "[]"))) bump(traps, k); } catch { /* skip */ } }
  const actions: Counts = {};
  for (const r of rsd) bump(actions, r.action_key);

  const sleepByDate = new Map<string, number>();
  const moods: number[] = [];
  for (const m of mornings) {
    if (m.sleep_hours != null) sleepByDate.set(m.date, m.sleep_hours);
    const v = Number(await open(m.mood_enc));
    if (Number.isInteger(v) && v >= 1 && v <= 5) moods.push(v);
  }
  const sleeps = [...sleepByDate.values()];
  const withSleep = snappedDays.filter((d) => sleepByDate.has(d));

  const input: SummaryInput = {
    days,
    catches,
    snapKit: { about_to: about, after, signals },
    chains: { count: chains.length, cuts },
    repairs: repairs?.n ?? 0,
    facts: { count: facts.length, emotions, fits, avg_drop: drops.length ? round1(drops.reduce((a, b) => a + b, 0) / drops.length) : null },
    thoughts: { count: thoughts.length, traps },
    rsd: { count: rsd.length, actions },
    sleep: { nights: sleeps.length, avg: sleeps.length ? round1(sleeps.reduce((a, b) => a + b, 0) / sleeps.length) : null, short: sleeps.filter((h) => h < SHORT_SLEEP_HOURS).length },
    mood: { days: moods.length, avg: moods.length ? round1(moods.reduce((a, b) => a + b, 0) / moods.length) : null, low: moods.filter((m) => m <= 2).length, logged: !!key },
    snapSleep: { snapped_days: snappedDays.length, with_sleep: withSleep.length, after_short: withSleep.filter((d) => sleepByDate.get(d)! < SHORT_SLEEP_HOURS).length },
    load: { focus_sessions: focus?.n ?? 0, focus_minutes: Math.round(focus?.m ?? 0), switches: switches?.n ?? 0, open_threads: threads?.n ?? 0 },
    activation: { offered: activation.length, done: activation.filter((a) => a.status === "done").length },
    skills: { current: skill?.current?.label ?? null, graduated: skill?.graduated ?? [] },
  };
  return { from, to, input, complete: !!key };
}

export async function handleSummary(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  const m = /^\/api\/summary(\/export)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const q = url.searchParams.get("days") ?? "30";
  if (!isSummaryPeriod(q)) return json({ error: "bad_request", reason: "days must be 30 or 90" }, 400);
  const days = Number(q);
  const [g, asrs] = await Promise.all([gatherSummary(env, (deps.now ?? (() => new Date()))(), days), latestAsrs(env)]);
  const page = { from: g.from, to: g.to, days, sections: buildSummary(g.input), note: SUMMARY_NOTE, complete: g.complete, screener: asrs?.line ?? null };
  if (!m[1]) return json(page);
  // M5 item 5: the same page as a plain text file he downloads. Nothing is sent anywhere.
  return new Response(summaryText(page), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="uncover-clinician-summary-${g.to}.txt"`,
      "cache-control": "no-store",
    },
  });
}
