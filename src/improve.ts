// Self-improvement job, signal reader (M5 item 6, BUILD_LOOP.md section 6.1). Reads the last 7 and 14 days of real
// usage from D1: friction per flow, calm lift per protocol, switch lateness, plateau state, open feedback and push
// subscriptions. Counts and averages only; calm moods are decrypted in memory to average the lift. Used by
// scripts/improve.ts (local or preview D1) and by tests. It writes nothing.
import type { Env } from "./env";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { plateauState } from "./plateau";
import { shift } from "./shared/plateau";
import { FRICTION_TAGS } from "./shared/transition";
import type { FlowSignal, ImproveSignals } from "./shared/improve";

export async function gatherImproveSignals(env: Env, now: Date): Promise<ImproveSignals> {
  const tzRow = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = tzRow?.value && validTimeZone(tzRow.value) ? tzRow.value : "America/New_York";
  const to = localNow(now, tz).date;
  const from = shift(to, -6);
  const prevFrom = shift(to, -13);
  const since7 = new Date(now.getTime() - 7 * 86400000).toISOString();
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results ?? []).catch(() => [] as R[]);
  const [friction, calm, transitions, feedback, subs, push, plateau] = await Promise.all([
    q<{ flow: string; date: string; skipped: number; completion_seconds: number | null }>(`SELECT flow, date, skipped, completion_seconds FROM friction_metrics WHERE date >= ? AND date <= ?`, prevFrom, to),
    q<{ protocol: string; b: string | null; a: string | null }>(`SELECT protocol, mood_before_enc AS b, mood_after_enc AS a FROM calm_sessions WHERE created_at >= ?`, since7),
    q<{ delta: number | null; tags: string }>(`SELECT delta_minutes AS delta, friction_tags AS tags FROM transitions WHERE planned_at >= ?`, since7),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM app_feedback WHERE status IS NULL OR status IN ('open','planned')`).first<{ n: number }>().catch(() => null),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE active = 1`).first<{ n: number }>().catch(() => null),
    env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'evening_push'`).first<{ value: string }>().catch(() => null),
    plateauState(env, now).catch(() => null),
  ]);
  const flows = new Map<string, FlowSignal & { secs: number[] }>();
  for (const r of friction) {
    const f = flows.get(r.flow) ?? { flow: r.flow, runs_7: 0, skips_7: 0, runs_prev_7: 0, skips_prev_7: 0, median_seconds: null, secs: [] };
    if (r.date >= from) { f.runs_7++; if (r.skipped) f.skips_7++; else if (r.completion_seconds != null) f.secs.push(r.completion_seconds); }
    else { f.runs_prev_7++; if (r.skipped) f.skips_prev_7++; }
    flows.set(r.flow, f);
  }
  const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
  const key = env.ENCRYPTION_KEY ? await importKey(env.ENCRYPTION_KEY).catch(() => null) : null;
  const byProtocol = new Map<string, { sessions: number; lifts: number[] }>();
  for (const c of calm) {
    const p = byProtocol.get(c.protocol) ?? { sessions: 0, lifts: [] };
    p.sessions++;
    if (key && c.b && c.a) {
      const b = Number(await decryptField(key, c.b).catch(() => "NaN"));
      const a = Number(await decryptField(key, c.a).catch(() => "NaN"));
      if (b >= 1 && b <= 5 && a >= 1 && a <= 5) p.lifts.push(a - b);
    }
    byProtocol.set(c.protocol, p);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const tagCounts: Record<string, number> = {};
  for (const t of transitions) { try { for (const k of JSON.parse(t.tags || "[]") as string[]) if (k !== "none") tagCounts[k] = (tagCounts[k] ?? 0) + 1; } catch { /* skip */ } }
  const topTag = Object.entries(tagCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    from, to,
    flows: [...flows.values()].map(({ secs, ...f }) => ({ ...f, median_seconds: median(secs) })),
    calm: [...byProtocol.entries()].map(([protocol, p]) => ({ protocol, sessions: p.sessions, lift: avg(p.lifts) })),
    transitions: { count: transitions.length, avg_late: avg(transitions.map((t) => t.delta).filter((d): d is number => d != null)), top_tag: topTag ? FRICTION_TAGS.find((t) => t.key === topTag)?.label ?? topTag : null },
    plateau: plateau?.state ?? null,
    open_feedback: feedback?.n ?? 0,
    active_push_subscriptions: subs?.n ?? 0,
    evening_push_on: (push?.value ?? "on") === "on",
  };
}
