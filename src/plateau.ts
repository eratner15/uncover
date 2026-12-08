// Plateau detector API (M5 item 2, MASTER_PROMPT.md section 1A.4).
//   GET  /api/plateau            -> { ...PlateauResult, choice, rest_until }
//   GET  /api/plateau/rest       -> { rest_until } (light, for Home)
//   POST /api/plateau/end-rest   -> ends a rest week early
// Counts and averages only. Calm moods are decrypted in memory to average the lift; no text is read.
import type { Env } from "./env";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { reviewWeek } from "./shared/review";
import {
  detectPlateau, PLATEAU_CHOICES, plateauAvg, plateauContextLine, plateauWindows, REST_DAYS, shift, USE_KEYS, windowOf,
  type PlateauChoice, type PlateauResult, type PlateauWeek, type UseKey,
} from "./shared/plateau";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function zoneToday(env: Env, now: Date): Promise<{ tz: string; today: string }> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  return { tz, today: localNow(now, tz).date };
}

export async function plateauWeeks(env: Env, now: Date): Promise<PlateauWeek[]> {
  const { tz, today } = await zoneToday(env, now);
  const starts = plateauWindows(today);
  const sinceIso = new Date(now.getTime() - 23 * 86400000).toISOString();
  const local = (iso: string) => localNow(new Date(iso), tz).date;
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results ?? []).catch(() => [] as R[]);
  const [mornings, evenings, focus, calm, resets, snaps, transitions, closed] = await Promise.all([
    q<{ d: string }>(`SELECT date AS d FROM checkins WHERE type = 'morning' AND skipped = 0 AND date >= ?`, starts[0]),
    q<{ d: string }>(`SELECT date AS d FROM evening_reviews WHERE skipped = 0 AND date >= ?`, starts[0]),
    q<{ t: string }>(`SELECT started_at AS t FROM focus_sessions WHERE started_at >= ?`, sinceIso),
    q<{ t: string; b: string | null; a: string | null }>(`SELECT created_at AS t, mood_before_enc AS b, mood_after_enc AS a FROM calm_sessions WHERE created_at >= ?`, sinceIso),
    q<{ t: string }>(`SELECT created_at AS t FROM reset_sessions WHERE created_at >= ?`, sinceIso),
    q<{ t: string; kind: string }>(`SELECT created_at AS t, kind FROM snap_events WHERE created_at >= ?`, sinceIso),
    q<{ t: string; delta: number | null }>(`SELECT planned_at AS t, delta_minutes AS delta FROM transitions WHERE planned_at >= ? AND delta_minutes IS NOT NULL`, sinceIso),
    q<{ t: string }>(`SELECT updated_at AS t FROM threads WHERE status IN ('done','killed') AND merged_into IS NULL AND domain != 'Self' AND updated_at >= ?`, sinceIso),
  ]);
  const weeks: PlateauWeek[] = starts.map((from) => ({ from, use: 0, uses: Object.fromEntries(USE_KEYS.map((k) => [k, 0])) as Record<UseKey, number>, calm_lift: null, late: null, closed: 0, catches: 0 }));
  const bump = (day: string, k: UseKey) => { const i = windowOf(day, today); if (i >= 0) { weeks[i]!.uses[k]++; weeks[i]!.use++; } };
  for (const r of mornings) bump(r.d, "mornings");
  for (const r of evenings) bump(r.d, "evenings");
  for (const r of focus) bump(local(r.t), "focus");
  for (const r of resets) bump(local(r.t), "resets");
  for (const r of snaps) {
    bump(local(r.t), "snap");
    const i = windowOf(local(r.t), today);
    if (i >= 0 && r.kind === "about_to") weeks[i]!.catches++;
  }
  const lifts: number[][] = [[], [], []];
  const key = env.ENCRYPTION_KEY ? await importKey(env.ENCRYPTION_KEY).catch(() => null) : null;
  for (const r of calm) {
    const day = local(r.t);
    bump(day, "calm");
    const i = windowOf(day, today);
    if (i < 0 || !key || !r.b || !r.a) continue;
    const b = Number(await decryptField(key, r.b).catch(() => "NaN"));
    const a = Number(await decryptField(key, r.a).catch(() => "NaN"));
    if (b >= 1 && b <= 5 && a >= 1 && a <= 5) lifts[i]!.push(a - b);
  }
  const lates: number[][] = [[], [], []];
  for (const r of transitions) { const i = windowOf(local(r.t), today); if (i >= 0 && r.delta != null) lates[i]!.push(r.delta); }
  for (const r of closed) { const i = windowOf(local(r.t), today); if (i >= 0) weeks[i]!.closed++; }
  weeks.forEach((w, i) => { w.calm_lift = plateauAvg(lifts[i]!); w.late = plateauAvg(lates[i]!); });
  return weeks;
}

export async function restUntil(env: Env, now: Date): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'rest_until'`).first<{ value: string }>().catch(() => null);
  if (!row?.value) return null;
  const { today } = await zoneToday(env, now);
  return row.value > today ? row.value : null;
}

export async function plateauState(env: Env, now: Date) {
  const { today } = await zoneToday(env, now);
  const week = reviewWeek(today);
  const [result, choiceRow, rest] = await Promise.all([
    plateauWeeks(env, now).then(detectPlateau),
    env.DB.prepare(`SELECT week, choice FROM plateau_checks WHERE choice IS NOT NULL ORDER BY week DESC LIMIT 1`).first<{ week: string; choice: PlateauChoice }>().catch(() => null),
    restUntil(env, now),
  ]);
  // A choice holds for the plateau it answered: it counts until 3 weeks later, then a new check can ask again.
  const recent = choiceRow && weeksBetween(choiceRow.week, week) < 3 ? choiceRow : null;
  return { ...result, week, choice: recent, rest_until: rest };
}

function weeksBetween(a: string, b: string): number {
  const n = (w: string) => { const [y, k] = w.split("-W"); return Number(y) * 53 + Number(k); };
  return n(b) - n(a);
}

export async function plateauContext(env: Env, now: Date): Promise<string> {
  const s = await plateauState(env, now).catch(() => null);
  if (!s) return "";
  return plateauContextLine(s, s.choice, s.rest_until);
}

/** Records his answer for this review week. "rest" pauses the evening and switch pings for REST_DAYS days. */
export async function applyPlateauChoice(env: Env, choice: unknown, week: string, state: PlateauResult["state"], now: Date): Promise<PlateauChoice | null> {
  if (typeof choice !== "string" || !(PLATEAU_CHOICES as readonly string[]).includes(choice)) return null;
  const c = choice as PlateauChoice;
  const stmts = [
    env.DB.prepare(`INSERT INTO plateau_checks (week, state, choice) VALUES (?, ?, ?) ON CONFLICT(week) DO UPDATE SET state = excluded.state, choice = excluded.choice, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(week, state, c),
  ];
  if (c === "rest") {
    const { today } = await zoneToday(env, now);
    stmts.push(env.DB.prepare(`INSERT INTO app_settings (key, value) VALUES ('rest_until', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(shift(today, REST_DAYS)));
  }
  await env.DB.batch(stmts);
  return c;
}

export async function handlePlateau(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/plateau")) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET" && /^\/api\/plateau\/rest\/?$/.test(url.pathname)) return json({ rest_until: await restUntil(env, now) });
  if (request.method === "GET" && /^\/api\/plateau\/?$/.test(url.pathname)) return json(await plateauState(env, now));
  if (request.method === "POST" && url.pathname === "/api/plateau/end-rest") {
    await env.DB.prepare(`DELETE FROM app_settings WHERE key = 'rest_until'`).run();
    return json({ ok: true });
  }
  return json({ error: "not_found" }, 404);
}
