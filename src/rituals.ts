// "Is this still serving you?" API (M5 item 3, MASTER_PROMPT.md section 1A.5).
//   GET  /api/rituals   -> { due, active: [{key,label,what,drop,line}], dropped: [{key,label}] }
//   POST /api/rituals   { answers: {ritual: keep|change|drop}, back?: [ritual] } or { snooze: true }
// Counts and on or off settings only. Dropping turns the ritual off in the app; "back" turns it on again.
import type { Env } from "./env";
import { localNow, validTimeZone } from "./push/schedule";
import { isSkill, skillOf } from "./shared/skills";
import { shift } from "./shared/plateau";
import {
  isRitual, isVerdict, ritualOf, ritualSplit, servingDoneLine, servingDue, SNOOZE_DAYS, useLine,
  type RitualKey, type RitualSettings, type Verdict,
} from "./shared/rituals";

export class RitualError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const SETTING_KEYS = ["timezone", "ritual_morning", "ritual_evening", "evening_push", "transition_push", "ritual_skill", "serving_snooze_until"];

async function settings(env: Env): Promise<Map<string, string>> {
  const { results } = await env.DB.prepare(`SELECT key, value FROM app_settings WHERE key IN (${SETTING_KEYS.map(() => "?").join(",")})`).bind(...SETTING_KEYS).all<{ key: string; value: string }>();
  return new Map((results ?? []).map((r) => [r.key, r.value]));
}

/** True when he dropped the ritual (used by Home and the weekly review). */
export async function ritualOff(env: Env, key: "morning" | "skill"): Promise<boolean> {
  const r = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = ?`).bind(`ritual_${key}`).first<{ value: string }>().catch(() => null);
  return r?.value === "off";
}

export async function ritualState(env: Env, now: Date) {
  const m = await settings(env);
  const tz = m.get("timezone") && validTimeZone(m.get("timezone")!) ? m.get("timezone")! : "America/New_York";
  const today = localNow(now, tz).date;
  const since = shift(today, -27);
  const sinceIso = new Date(now.getTime() - 28 * 86400000).toISOString();
  const cur = await env.DB.prepare(`SELECT skill_key FROM skill_weeks WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`).first<{ skill_key: string }>().catch(() => null);
  const s: RitualSettings = {
    morning_off: m.get("ritual_morning") === "off",
    evening_off: m.get("ritual_evening") === "off",
    evening_push_off: m.get("evening_push") === "off",
    transition_push_off: m.get("transition_push") === "off",
    skill_off: m.get("ritual_skill") === "off",
    skill_current: !!cur && isSkill(cur.skill_key),
  };
  const { active, dropped } = ritualSplit(s);
  const one = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).first<R>().catch(() => null);
  const [last, first, mornings, evenings, pings, switches] = await Promise.all([
    one<{ t: string | null }>(`SELECT MAX(created_at) AS t FROM ritual_checks`),
    one<{ d: string | null }>(`SELECT MIN(d) AS d FROM (SELECT MIN(date) AS d FROM checkins UNION ALL SELECT MIN(date) FROM evening_reviews)`),
    one<{ n: number }>(`SELECT COUNT(*) AS n FROM checkins WHERE type = 'morning' AND completion_seconds IS NOT NULL AND date >= ?`, since),
    one<{ n: number; s: number }>(`SELECT SUM(skipped = 0) AS n, SUM(skipped = 1) AS s FROM evening_reviews WHERE date >= ?`, since),
    one<{ n: number }>(`SELECT COUNT(*) AS n FROM push_log WHERE kind = 'evening' AND status = 'sent' AND local_date >= ?`, since),
    one<{ n: number }>(`SELECT COUNT(*) AS n FROM transitions WHERE planned_at >= ?`, sinceIso),
  ]);
  let skillUses = 0;
  if (cur && isSkill(cur.skill_key)) {
    const table = skillOf(cur.skill_key).table; // a fixed name from SKILLS, never user input
    skillUses = (await one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE created_at >= ?`, sinceIso))?.n ?? 0;
  }
  const lastCheck = last?.t ? localNow(new Date(last.t), tz).date : null;
  const uses: Record<RitualKey, { used: number; skipped?: number }> = {
    morning: { used: mornings?.n ?? 0 },
    evening: { used: evenings?.n ?? 0, skipped: evenings?.s ?? 0 },
    evening_ping: { used: pings?.n ?? 0 },
    transitions: { used: switches?.n ?? 0 },
    skill: { used: skillUses },
  };
  return {
    today,
    due: active.length + dropped.length > 0 && servingDue(today, lastCheck, first?.d ?? null, m.get("serving_snooze_until") ?? null),
    last_check: lastCheck,
    active: active.map((k) => ({ ...ritualOf(k), line: useLine(k, uses[k]) })),
    dropped: dropped.map((k) => ({ key: k, label: ritualOf(k).label })),
  };
}

const setting = (env: Env, key: string, value: string | null) => value == null
  ? env.DB.prepare(`DELETE FROM app_settings WHERE key = ?`).bind(key)
  : env.DB.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(key, value);

function effects(env: Env, k: RitualKey, v: Verdict | "back", now: Date): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  if (v === "drop") {
    if (k === "morning") out.push(setting(env, "ritual_morning", "off"));
    if (k === "evening") out.push(setting(env, "ritual_evening", "off"), setting(env, "evening_push", "off"));
    if (k === "evening_ping") out.push(setting(env, "evening_push", "off"));
    if (k === "transitions") out.push(setting(env, "transition_push", "off"));
    if (k === "skill") out.push(setting(env, "ritual_skill", "off"), env.DB.prepare(`UPDATE skill_weeks SET ended_at = ?, updated_at = ? WHERE ended_at IS NULL`).bind(now.toISOString(), now.toISOString()));
  } else if (v === "back") {
    if (k === "morning") out.push(setting(env, "ritual_morning", null));
    if (k === "evening") out.push(setting(env, "ritual_evening", null), setting(env, "evening_push", "on"));
    if (k === "evening_ping") out.push(setting(env, "evening_push", "on"));
    if (k === "transitions") out.push(setting(env, "transition_push", null));
    if (k === "skill") out.push(setting(env, "ritual_skill", null));
  }
  return out;
}

export async function applyRitualAnswers(env: Env, body: Record<string, unknown>, now: Date) {
  const st = await ritualState(env, now);
  if (body.snooze === true) {
    await setting(env, "serving_snooze_until", shift(st.today, SNOOZE_DAYS)).run();
    return { snoozed: true, line: `Fine. I will ask again in ${SNOOZE_DAYS} days.` };
  }
  const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? (body.answers as Record<string, unknown>) : {};
  const back = Array.isArray(body.back) ? body.back : [];
  const activeKeys = new Set(st.active.map((a) => a.key as RitualKey));
  const droppedKeys = new Set(st.dropped.map((d) => d.key));
  const clean: Partial<Record<RitualKey, Verdict>> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (!isRitual(k) || !isVerdict(v)) throw new RitualError("answers must be keep, change or drop for a known ritual");
    if (!activeKeys.has(k)) throw new RitualError(`${k} is not active`);
    clean[k] = v;
  }
  const backs: RitualKey[] = [];
  for (const k of back) {
    if (!isRitual(k) || !droppedKeys.has(k)) throw new RitualError("only a dropped ritual can come back");
    backs.push(k);
  }
  if (!Object.keys(clean).length && !backs.length) throw new RitualError("answer at least one ritual");
  // Dropping the evening review also turns its ping off, so a "keep" on the ping in the same check does nothing.
  const stmts: D1PreparedStatement[] = [];
  // The check time comes from the caller's clock, not the database clock, so "next check in 4 weeks" follows `now`.
  const at = now.toISOString();
  for (const [k, v] of Object.entries(clean) as Array<[RitualKey, Verdict]>) {
    stmts.push(env.DB.prepare(`INSERT INTO ritual_checks (ritual, verdict, created_at, updated_at) VALUES (?, ?, ?, ?)`).bind(k, v, at, at), ...effects(env, k, v, now));
  }
  for (const k of backs) stmts.push(env.DB.prepare(`INSERT INTO ritual_checks (ritual, verdict, created_at, updated_at) VALUES (?, 'back', ?, ?)`).bind(k, at, at), ...effects(env, k, "back", now));
  stmts.push(setting(env, "serving_snooze_until", null));
  await env.DB.batch(stmts);
  const backLine = backs.length ? ` Back on: ${backs.map((k) => ritualOf(k).label).join(", ")}.` : "";
  return { ok: true, line: servingDoneLine(clean) + backLine };
}

/** Coach context: rituals he wants changed at the last check (within 4 weeks), and the ones he dropped. */
export async function ritualContextLine(env: Env, now: Date): Promise<string> {
  const since = new Date(now.getTime() - 28 * 86400000).toISOString();
  const { results } = await env.DB.prepare(`SELECT ritual, verdict FROM ritual_checks WHERE created_at >= ? AND verdict IN ('change','drop') ORDER BY id`).bind(since)
    .all<{ ritual: string; verdict: string }>().catch(() => ({ results: [] as Array<{ ritual: string; verdict: string }> }));
  const label = (k: string) => (isRitual(k) ? ritualOf(k).label : k);
  const change = [...new Set((results ?? []).filter((r) => r.verdict === "change").map((r) => label(r.ritual)))];
  const drop = [...new Set((results ?? []).filter((r) => r.verdict === "drop").map((r) => label(r.ritual)))];
  const lines: string[] = [];
  if (change.length) lines.push(`- He wants to change: ${change.join(", ")}. Ask once what would make it fit. Do not nag.`);
  if (drop.length) lines.push(`- He dropped: ${drop.join(", ")}. That is a win. Do not prompt for them.`);
  return lines.join("\n");
}

export async function handleRituals(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (!/^\/api\/rituals\/?$/.test(url.pathname)) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET") return json(await ritualState(env, now));
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request" }, 400);
  try {
    return json(await applyRitualAnswers(env, body, now));
  } catch (e) {
    if (e instanceof RitualError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
