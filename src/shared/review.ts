// Weekly review (MASTER_PROMPT.md section 10.6, M2 item 3). Pure logic shared by the Worker and tests.
import { cleanLine, iThink } from "./map";

export const TARGETS = { LCS: 60, Cafecito: 25, "Joy+Revenue": 15 } as const;
export type TargetDomain = keyof typeof TARGETS;
export const STALE_DAYS = 14;
export const DECISIONS = ["finish", "shrink", "park", "kill"] as const;
export type Decision = (typeof DECISIONS)[number];

/** ISO week label, e.g. "2026-W49", for a local date "YYYY-MM-DD". */
export function isoWeek(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow + 3); // Thursday of this week
  const year = d.getUTCFullYear();
  const week = 1 + Math.floor((d.getTime() - Date.UTC(year, 0, 1, 12)) / 86400000 / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The week a review on `day` closes. A Monday review closes the week that just ended. */
export function reviewWeek(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (d.getUTCDay() === 1) d.setUTCDate(d.getUTCDate() - 1);
  return isoWeek(d.toISOString().slice(0, 10));
}

/** The 7 local days ending on `day` (inclusive), oldest first. */
export function lastSevenDays(day: string): string[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (6 - i));
    return d.toISOString().slice(0, 10);
  });
}

/** Percent of focus minutes per target domain. Other domains (Personal) are left out of the split. */
export function allocation(minutes: Partial<Record<string, number>>): { total: number; rows: Array<{ domain: TargetDomain; minutes: number; pct: number; target: number }> } {
  const doms = Object.keys(TARGETS) as TargetDomain[];
  const total = doms.reduce((s, d) => s + (minutes[d] ?? 0), 0);
  return { total, rows: doms.map((d) => ({ domain: d, minutes: minutes[d] ?? 0, pct: total ? Math.round(((minutes[d] ?? 0) / total) * 100) : 0, target: TARGETS[d] })) };
}

/** One plain line about the split. */
export function allocationLine(a: ReturnType<typeof allocation>): string {
  if (a.total < 30) return "Not enough focus time logged this week to compare with 60 / 25 / 15.";
  const off = a.rows.map((r) => ({ ...r, gap: r.pct - r.target })).sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap))[0]!;
  if (Math.abs(off.gap) < 10) return "Close to your 60 / 25 / 15 target.";
  return `${off.domain} got ${off.pct}% against a target of ${off.target}%.`;
}

export interface TriageThread { id: number; status: string; last_activity_at: string | null; domain: string }

/** Threads that need a decision: open, and no activity in 14 days (or never). */
export function needsTriage(t: TriageThread, now: Date): boolean {
  if (t.domain === "Self" || !["unknown", "active", "stalled"].includes(t.status)) return false;
  if (!t.last_activity_at) return true;
  return now.getTime() - Date.parse(t.last_activity_at) >= STALE_DAYS * 86400000;
}

export interface ReviewRead { observations: string[]; experiment: { text: string; measure: string } | null; notebook: string }

export const REVIEW_JOB = `Job: Weekly review (MASTER_PROMPT.md section 10.6).
Read Evan's week (below) and the context pack. Reply with JSON only, no prose, in this shape:
{"crisis": false,
 "observations": ["I think ...", "I think ...", "I think ..."],
 "experiment": {"text": "I think ...", "measure": "..."},
 "notebook": "..."}
Rules:
- observations: exactly 3. What helped, what slowed him, and one pattern across the week. Cite his own data (counts, thread names, friction tags, wins).
- experiment: one small behavior for the next 7 days, with one measure he can count. If last week's experiment exists, say keep, change or drop first.
- notebook: 60 words or fewer for your own coach notebook: what to watch next week.
- plateau (section 1A.4): if plateau.state is "plateau" and plateau.choice is null, one observation says plainly that use is steady but the benefit is flat (cite plateau.signals) and proposes a change or a rest. Never shame. A rest is a valid outcome.
- friction lists each flow's skip rate. If a flow is "flagged" (skipped more than 40% for 2 weeks), one observation names it and says what to change or cut. Never shame a skip.
- Observations and the experiment text start with "I think". Simplified Technical English. No em dashes. Each 40 words or fewer.
- Honest and warm. No flattery. Never diagnose. Nothing is sent to anyone.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

/** Parses the model reply. Returns null when it is not usable, "crisis" for the crisis flag. */
export function parseReviewRead(text: string): ReviewRead | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: any;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return null;
  }
  if (j?.crisis === true) return "crisis";
  const obs = Array.isArray(j?.observations) ? j.observations.map((o: unknown) => cleanLine(o)).filter(Boolean).slice(0, 3).map(iThink) : [];
  if (obs.length < 2) return null;
  const exp = j?.experiment && cleanLine(j.experiment.text) ? { text: iThink(cleanLine(j.experiment.text)), measure: cleanLine(j.experiment.measure) } : null;
  return { observations: obs, experiment: exp, notebook: cleanLine(j?.notebook, 400) };
}

// ---- Friction review (M3 item 4, sections 1.8 and 10.6.4) ------------------------------------------
export const FRICTION_SKIP_LIMIT = 0.4;
export const FRICTION_MIN_RUNS = 3; // fewer runs in a week is not enough to judge
export const FRICTION_VERDICTS = ["keep", "change", "cut"] as const;
export type FrictionVerdict = (typeof FRICTION_VERDICTS)[number];
export const FLOW_LABEL: Record<string, string> = {
  evening_review: "Evening review",
  morning_launch: "Morning launch",
  frozen: "I'm frozen",
  focus: "Start on the next step",
};
export const flowLabel = (flow: string): string => FLOW_LABEL[flow] ?? flow.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export interface FrictionRow { flow: string; skipped: number; date: string; completion_seconds: number | null }
export interface FlowFriction {
  flow: string; label: string;
  this_week: { runs: number; skips: number; rate: number };
  last_week: { runs: number; skips: number; rate: number };
  median_seconds: number | null;
  flagged: boolean;
}

/**
 * Skip rate per flow for the 7 days ending `today` and the 7 days before. A flow is flagged when both weeks
 * have at least FRICTION_MIN_RUNS runs and a skip rate above 40%: the review must keep, change or cut it.
 */
export function frictionReview(rows: FrictionRow[], today: string): FlowFriction[] {
  const days = lastSevenDays(today);
  // The week before: the 7 days ending the day before days[0].
  const before = (() => { const d = new Date(`${days[0]}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return lastSevenDays(d.toISOString().slice(0, 10)); })();
  const thisSet = new Set(days);
  const lastSet = new Set(before);
  const flows = new Map<string, FlowFriction & { secs: number[] }>();
  for (const r of rows) {
    const which = thisSet.has(r.date) ? "this_week" : lastSet.has(r.date) ? "last_week" : null;
    if (!which) continue;
    let f = flows.get(r.flow);
    if (!f) {
      f = { flow: r.flow, label: flowLabel(r.flow), this_week: { runs: 0, skips: 0, rate: 0 }, last_week: { runs: 0, skips: 0, rate: 0 }, median_seconds: null, flagged: false, secs: [] };
      flows.set(r.flow, f);
    }
    f[which].runs++;
    if (r.skipped) f[which].skips++;
    else if (which === "this_week" && r.completion_seconds != null) f.secs.push(r.completion_seconds);
  }
  const out: FlowFriction[] = [];
  for (const { secs, ...f } of flows.values()) {
    for (const w of [f.this_week, f.last_week]) w.rate = w.runs ? Math.round((w.skips / w.runs) * 100) / 100 : 0;
    const sorted = secs.sort((a, b) => a - b);
    f.median_seconds = sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
    f.flagged = [f.this_week, f.last_week].every((w) => w.runs >= FRICTION_MIN_RUNS && w.rate > FRICTION_SKIP_LIMIT);
    out.push(f);
  }
  return out.sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.this_week.rate - a.this_week.rate || a.label.localeCompare(b.label));
}

/** One plain line for a flow. */
export function frictionLine(f: FlowFriction): string {
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  if (!f.this_week.runs) return `${f.label}: not used this week.`;
  const skip = f.this_week.skips ? `skipped ${f.this_week.skips} of ${f.this_week.runs} (${pct(f.this_week.rate)})` : `${f.this_week.runs} of ${f.this_week.runs} done`;
  const time = f.median_seconds != null ? `, about ${f.median_seconds < 90 ? `${f.median_seconds} s` : `${Math.round(f.median_seconds / 60)} min`}` : "";
  return `${f.label}: ${skip}${time}.${f.flagged ? ` Last week ${pct(f.last_week.rate)} too.` : ""}`;
}
