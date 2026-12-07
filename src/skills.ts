// Skill of the week (M4 item 9).
//   GET /api/skill   -> { current: the skill he practices now (label, what, where to open it, use, graduation hint) | null }
// The weekly review reads skillState() for step 4 and calls applySkillChoice() when the week closes.
// Uses are counts of rows in each skill's own table (no content is read). The Snap kit's graduation also reads the catch log.
import type { Env } from "./env";
import { catchCounts } from "./catchlog";
import { localNow, validTimeZone } from "./push/schedule";
import { shiftDay } from "./shared/activation";
import { graduationReady, isSkill, isSkillAction, SKILLS, skillOf, suggestSkill, useLine, type SkillKey, type SkillUse } from "./shared/skills";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type Row = { id: number; skill_key: string; started_at: string };

async function useOf(env: Env, key: SkillKey, now: Date): Promise<SkillUse> {
  const table = skillOf(key).table; // a fixed name from SKILLS, never user input
  const w1 = new Date(now.getTime() - 7 * 86400000).toISOString();
  const w2 = new Date(now.getTime() - 14 * 86400000).toISOString();
  const r = await env.DB.prepare(`SELECT SUM(created_at >= ?) AS a, SUM(created_at >= ? AND created_at < ?) AS b FROM ${table} WHERE created_at >= ?`)
    .bind(w1, w2, w1, w2).first<{ a: number | null; b: number | null }>().catch(() => null);
  return { this_week: r?.a ?? 0, last_week: r?.b ?? 0 };
}

async function twoWeekCatches(env: Env, now: Date) {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  const today = localNow(now, tz).date;
  const days = Array.from({ length: 14 }, (_, i) => shiftDay(today, i - 13));
  return catchCounts(env, days, new Date(now.getTime() - 14 * 86400000).toISOString());
}

export async function skillState(env: Env, now: Date, weekCatches?: Parameters<typeof suggestSkill>[0]) {
  const [cur, grads] = await Promise.all([
    env.DB.prepare(`SELECT id, skill_key, started_at FROM skill_weeks WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`).first<Row>(),
    env.DB.prepare(`SELECT DISTINCT skill_key FROM skill_weeks WHERE graduated_at IS NOT NULL`).all<{ skill_key: string }>(),
  ]);
  const graduated = new Set((grads.results ?? []).map((g) => g.skill_key));
  let current = null;
  if (cur && isSkill(cur.skill_key)) {
    const s = skillOf(cur.skill_key);
    const use = await useOf(env, s.key, now);
    const ready = graduationReady(s.key, use, s.key === "snap" ? await twoWeekCatches(env, now) : undefined);
    current = { key: s.key, label: s.label, what: s.what, hash: s.hash, started_at: cur.started_at, use, line: useLine(use), ready };
  }
  const c = weekCatches ?? { caught: 0, caught_early: 0, snapped: 0, calm: 0, kit_catches: 0 };
  return {
    current,
    suggested: suggestSkill(c, graduated, current?.key ?? null),
    options: SKILLS.filter((s) => !graduated.has(s.key)).map((s) => ({ key: s.key, label: s.label, what: s.what })),
    graduated: SKILLS.filter((s) => graduated.has(s.key)).map((s) => s.label),
  };
}

export class SkillError extends Error {}

/** Throws SkillError on a bad choice. The review calls it before it writes anything. */
export function checkSkillChoice(choice: unknown): void {
  if (choice == null) return;
  const c = choice as Record<string, unknown>;
  if (typeof c !== "object" || Array.isArray(c) || !isSkillAction(c.action)) throw new SkillError("skill action must be keep, graduate, switch or start");
  if (c.key != null && !isSkill(c.key)) throw new SkillError("unknown skill");
  if ((c.action === "switch" || c.action === "start") && c.key == null) throw new SkillError("pick a skill");
}

/** keep: nothing changes. graduate: the current skill graduates; a key starts the next one. switch or start: a key starts it. */
export async function applySkillChoice(env: Env, choice: unknown, week: string, now: Date): Promise<{ started: SkillKey | null; graduated: SkillKey | null }> {
  if (choice == null) return { started: null, graduated: null };
  checkSkillChoice(choice);
  const c = choice as Record<string, unknown>;
  if (c.action === "keep") return { started: null, graduated: null };
  const stamp = now.toISOString();
  const cur = await env.DB.prepare(`SELECT id, skill_key FROM skill_weeks WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`).first<{ id: number; skill_key: string }>();
  const key = (c.key as SkillKey | undefined) ?? null;
  if (cur && key === cur.skill_key && c.action !== "graduate") return { started: null, graduated: null };
  const stmts = [];
  let graduated: SkillKey | null = null;
  if (cur) {
    const grad = c.action === "graduate";
    stmts.push(env.DB.prepare(`UPDATE skill_weeks SET ended_at = ?, graduated_at = ?, updated_at = ? WHERE id = ?`).bind(stamp, grad ? stamp : null, stamp, cur.id));
    if (grad && isSkill(cur.skill_key)) graduated = cur.skill_key;
  }
  if (key && key !== graduated) stmts.push(env.DB.prepare(`INSERT INTO skill_weeks (week, skill_key, started_at) VALUES (?, ?, ?)`).bind(week, key, stamp));
  if (stmts.length) await env.DB.batch(stmts);
  return { started: key && key !== graduated ? key : null, graduated };
}

/** One line for the coach's context pack. */
export async function skillContextLine(env: Env, now: Date): Promise<string> {
  const s = await skillState(env, now).catch(() => null);
  if (!s) return "";
  const lines = [];
  if (s.current) lines.push(`- Skill of the week: ${s.current.label} (${s.current.what}) Offer it when it fits. Do not nag.`);
  if (s.graduated.length) lines.push(`- Graduated skills (automatic now, do not prompt for them): ${s.graduated.join(", ")}`);
  return lines.join("\n");
}

export async function handleSkill(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (!/^\/api\/skill\/?$/.test(url.pathname)) return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const s = await skillState(env, (deps.now ?? (() => new Date()))());
  return json({ current: s.current });
}
