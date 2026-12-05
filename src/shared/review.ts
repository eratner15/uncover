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
