// Monthly retro API (M5 item 4, MASTER_PROMPT.md section 10.8).
//   GET  /api/retro[?month=YYYY-MM]  -> { month, partial, months: [4 months of counts], read, read_source, plain }
//   GET  /api/retro/due              -> { due, month } (Home: the first 7 days of a month, until he opens it)
//   POST /api/retro/read  { month? } -> the coach's read (Opus, job monthly_retro, max effort); plain read without a key
// Counts and averages only. Calm moods are decrypted in memory to average the lift; no text is read.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis } from "./crisis";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { coachContext } from "./coach";
import { getCurve } from "./curve";
import { plateauState } from "./plateau";
import { flowLabel } from "./shared/review";
import {
  addMonths, monthOf, parseRetro, plainRetro, RETRO_JOB, RETRO_METRICS, RETRO_TOOLS, retroMonth, retroMonths,
  type RetroMetric, type RetroMonthStats, type RetroRead, type RetroTool,
} from "./shared/retro";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function zoneToday(env: Env, now: Date): Promise<{ tz: string; today: string }> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  return { tz, today: localNow(now, tz).date };
}

export async function retroStats(env: Env, now: Date, month: string): Promise<RetroMonthStats[]> {
  const { tz } = await zoneToday(env, now);
  const months = retroMonths(month);
  const from = `${months[0]}-01`;
  const end = `${addMonths(month, 1)}-01`;
  // Timestamps are UTC; a day of margin on each side, then each row is placed by its local date.
  const fromIso = new Date(Date.parse(`${from}T00:00:00Z`) - 86400000).toISOString();
  const endIso = new Date(Date.parse(`${end}T00:00:00Z`) + 86400000).toISOString();
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results ?? []).catch(() => [] as R[]);
  const local = (iso: string) => localNow(new Date(iso), tz).date;
  const [mornings, evenings, wins, closed, snaps, focus, transitions, calm, resets, coach, friction] = await Promise.all([
    q<{ d: string }>(`SELECT date AS d FROM checkins WHERE type = 'morning' AND completion_seconds IS NOT NULL AND date >= ? AND date < ?`, from, end),
    q<{ d: string }>(`SELECT date AS d FROM evening_reviews WHERE skipped = 0 AND date >= ? AND date < ?`, from, end),
    q<{ d: string }>(`SELECT date AS d FROM wins WHERE date >= ? AND date < ?`, from, end),
    q<{ t: string }>(`SELECT updated_at AS t FROM threads WHERE status IN ('done','killed') AND merged_into IS NULL AND domain != 'Self' AND updated_at >= ? AND updated_at < ?`, fromIso, endIso),
    q<{ t: string; kind: string }>(`SELECT created_at AS t, kind FROM snap_events WHERE created_at >= ? AND created_at < ?`, fromIso, endIso),
    q<{ t: string; e: string | null }>(`SELECT started_at AS t, ended_at AS e FROM focus_sessions WHERE started_at >= ? AND started_at < ?`, fromIso, endIso),
    q<{ t: string; delta: number | null }>(`SELECT planned_at AS t, delta_minutes AS delta FROM transitions WHERE planned_at >= ? AND planned_at < ?`, fromIso, endIso),
    q<{ t: string; b: string | null; a: string | null }>(`SELECT created_at AS t, mood_before_enc AS b, mood_after_enc AS a FROM calm_sessions WHERE created_at >= ? AND created_at < ?`, fromIso, endIso),
    q<{ t: string }>(`SELECT created_at AS t FROM reset_sessions WHERE created_at >= ? AND created_at < ?`, fromIso, endIso),
    q<{ t: string }>(`SELECT created_at AS t FROM coach_conversations WHERE created_at >= ? AND created_at < ?`, fromIso, endIso),
    q<{ flow: string; skipped: number; date: string }>(`SELECT flow, skipped, date FROM friction_metrics WHERE date >= ? AND date < ?`, from, end),
  ]);
  const zero = <K extends string>(keys: readonly { key: K }[]) => Object.fromEntries(keys.map((k) => [k.key, 0])) as Record<K, number>;
  const stats: RetroMonthStats[] = months.map((m) => ({ month: m, had_use: false, counts: zero(RETRO_METRICS), tools: zero(RETRO_TOOLS), calm_lift: null, late: null, flows: [] }));
  const at = (day: string) => months.indexOf(monthOf(day));
  const count = (day: string, k: RetroMetric) => { const i = at(day); if (i >= 0) stats[i]!.counts[k]++; };
  const tool = (day: string, k: RetroTool) => { const i = at(day); if (i >= 0) stats[i]!.tools[k]++; };
  for (const r of mornings) count(r.d, "mornings");
  for (const r of evenings) count(r.d, "evenings");
  for (const r of wins) count(r.d, "wins");
  for (const r of closed) count(local(r.t), "closed");
  for (const r of snaps) { const d = local(r.t); tool(d, "snap"); if (r.kind === "about_to") count(d, "catches"); }
  for (const r of focus) {
    const d = local(r.t);
    tool(d, "focus");
    const i = at(d);
    if (i >= 0 && r.e) stats[i]!.counts.focus_minutes += Math.max(0, Math.min(180, Math.round((Date.parse(r.e) - Date.parse(r.t)) / 60000)));
  }
  const lates: number[][] = months.map(() => []);
  for (const r of transitions) {
    const d = local(r.t);
    tool(d, "switches");
    const i = at(d);
    if (i >= 0 && r.delta != null) { lates[i]!.push(r.delta); if (r.delta <= 0) stats[i]!.counts.on_time++; }
  }
  const key = env.ENCRYPTION_KEY ? await importKey(env.ENCRYPTION_KEY).catch(() => null) : null;
  const lifts: number[][] = months.map(() => []);
  for (const r of calm) {
    const d = local(r.t);
    tool(d, "calm");
    const i = at(d);
    if (i < 0 || !key || !r.b || !r.a) continue;
    const b = Number(await decryptField(key, r.b).catch(() => "NaN"));
    const a = Number(await decryptField(key, r.a).catch(() => "NaN"));
    if (b >= 1 && b <= 5 && a >= 1 && a <= 5) lifts[i]!.push(a - b);
  }
  for (const r of resets) tool(local(r.t), "resets");
  for (const r of coach) tool(local(r.t), "coach");
  const flows: Array<Map<string, { runs: number; skips: number }>> = months.map(() => new Map());
  for (const r of friction) {
    const i = at(r.date);
    if (i < 0) continue;
    const f = flows[i]!.get(r.flow) ?? { runs: 0, skips: 0 };
    f.runs++; if (r.skipped) f.skips++;
    flows[i]!.set(r.flow, f);
  }
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  stats.forEach((s, i) => {
    s.calm_lift = mean(lifts[i]!);
    s.late = mean(lates[i]!);
    s.flows = [...flows[i]!.entries()].map(([flow, f]) => ({ flow, label: flowLabel(flow), ...f }));
    s.had_use = Object.values(s.counts).some((n) => n > 0) || Object.values(s.tools).some((n) => n > 0);
  });
  return stats;
}

async function pickMonth(env: Env, now: Date, asked: unknown): Promise<{ month: string; partial: boolean; today: string }> {
  const { today } = await zoneToday(env, now);
  const current = monthOf(today);
  const month = typeof asked === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= current ? asked : retroMonth(today);
  return { month, partial: month === current, today };
}

export async function getRetro(env: Env, now: Date, asked?: unknown) {
  const { month, partial } = await pickMonth(env, now, asked);
  const [months, row, curve] = await Promise.all([
    retroStats(env, now, month),
    env.DB.prepare(`SELECT read, read_source FROM monthly_retros WHERE month = ?`).bind(month).first<{ read: string | null; read_source: string | null }>(),
    getCurve(env, now).catch(() => null),
  ]);
  await env.DB.prepare(`INSERT INTO monthly_retros (month, seen_at) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET seen_at = COALESCE(monthly_retros.seen_at, excluded.seen_at)`).bind(month, now.toISOString()).run();
  return {
    month, partial, months,
    plain: plainRetro(months, { partial }),
    read: row?.read ? (JSON.parse(row.read) as RetroRead) : null,
    read_source: row?.read_source ?? null,
    curve: curve ? { total: curve.total, line: curve.line } : null,
  };
}

export async function handleRetro(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/retro")) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET" && url.pathname === "/api/retro/due") {
    const { today } = await zoneToday(env, now);
    const month = addMonths(monthOf(today), -1);
    if (Number(today.slice(8, 10)) > 7) return json({ due: false, month });
    const [row, used] = await Promise.all([
      env.DB.prepare(`SELECT seen_at FROM monthly_retros WHERE month = ?`).bind(month).first<{ seen_at: string | null }>(),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM checkins WHERE date >= ? AND date < ?`).bind(`${month}-01`, `${monthOf(today)}-01`).first<{ n: number }>(),
    ]);
    return json({ due: !row?.seen_at && (used?.n ?? 0) > 0, month });
  }
  if (request.method === "GET" && /^\/api\/retro\/?$/.test(url.pathname)) return json(await getRetro(env, now, url.searchParams.get("month")));
  if (request.method === "POST" && url.pathname === "/api/retro/read") {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { month, partial } = await pickMonth(env, now, body.month);
    const months = await retroStats(env, now, month);
    let read: RetroRead | null = null;
    let source: "coach" | "plain" = "plain";
    let notice: string | null = null;
    try {
      const [{ pack }, plateau] = await Promise.all([coachContext(env, now), plateauState(env, now).catch(() => null)]);
      const r = await callClaude(env, {
        job: "monthly_retro", system: RETRO_JOB, cachedContext: pack, fetchImpl: deps.fetchImpl, now: deps.now,
        messages: [{ role: "user", content: `Month: ${month}${partial ? " (so far)" : ""}. Months, oldest first:\n${JSON.stringify(months)}\nPlateau check: ${plateau ? `${plateau.state}. ${plateau.line}` : "none"}` }],
      });
      const parsed = parseRetro(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) { read = parsed; source = "coach"; } else notice = "The coach's reply was not usable. Here is a plain read.";
    } catch (e) {
      notice = e instanceof ConfigError ? "The coach needs the Claude API key. Here is a plain read."
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Here is a plain read." : "The coach did not answer. Here is a plain read.";
    }
    read ??= plainRetro(months, { partial });
    if (source === "coach") {
      await env.DB.prepare(`INSERT INTO monthly_retros (month, seen_at, read, read_source) VALUES (?, ?, ?, 'coach') ON CONFLICT(month) DO UPDATE SET read = excluded.read, read_source = 'coach', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
        .bind(month, now.toISOString(), JSON.stringify(read)).run();
      if (read.notebook) await env.DB.prepare(`INSERT INTO coach_notebook (week, notes) VALUES (?, ?)`).bind(month, `Monthly retro: ${read.notebook}`).run();
    }
    return json({ read, source, notice });
  }
  return json({ error: "not_found" }, 404);
}
