// Monthly retro (M5 item 4, MASTER_PROMPT.md section 10.8; BUILD_LOOP.md section 6.6). Compare this month with the
// last three: what compounds, what plateaued, what to remove. Removing a feature counts as progress. Pure; the Worker
// gathers the counts. A plain read works without a key; Opus (job monthly_retro, max effort) gives a deeper one.
import { cleanLine, iThink } from "./map";

export const RETRO_MONTHS = 4; // this month and the three before it

/** "2026-12" for a local date. */
export const monthOf = (day: string) => day.slice(0, 7);

/** The month the retro looks at: in the first 7 days, the month that just ended; after that, this month so far. */
export function retroMonth(today: string): string {
  const day = Number(today.slice(8, 10));
  return day <= 7 ? addMonths(monthOf(today), -1) : monthOf(today);
}

export function addMonths(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** The months compared, oldest first, ending with `month`. */
export const retroMonths = (month: string) => Array.from({ length: RETRO_MONTHS }, (_, i) => addMonths(month, i - (RETRO_MONTHS - 1)));

export const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Counted outcomes and uses. Outcome counts only go into "compounds"; use counts feed "remove". */
export const RETRO_METRICS = [
  { key: "mornings", label: "Mornings launched", kind: "outcome" },
  { key: "evenings", label: "Evening reviews", kind: "outcome" },
  { key: "wins", label: "Wins", kind: "outcome" },
  { key: "closed", label: "Threads closed", kind: "outcome" },
  { key: "catches", label: "Snap kit catches", kind: "outcome" },
  { key: "focus_minutes", label: "Focus minutes", kind: "outcome" },
  { key: "on_time", label: "On-time switches", kind: "outcome" },
] as const;
export type RetroMetric = (typeof RETRO_METRICS)[number]["key"];

/** Tools that can be removed from Home when unused. */
export const RETRO_TOOLS = [
  { key: "focus", label: "Focus sessions" },
  { key: "calm", label: "Calm breaks" },
  { key: "resets", label: "Pause and reset" },
  { key: "snap", label: "Snap kit" },
  { key: "coach", label: "Coach chats" },
  { key: "switches", label: "Switch planning" },
] as const;
export type RetroTool = (typeof RETRO_TOOLS)[number]["key"];

export interface RetroMonthStats {
  month: string;
  /** False for a month before any use: it is left out of the averages. */
  had_use: boolean;
  counts: Record<RetroMetric, number>;
  tools: Record<RetroTool, number>;
  /** Calm breaks: mood after minus before, 1 to 5 scale; null without moods or the key. */
  calm_lift: number | null;
  /** Average minutes late on switches (negative = early); null without logged switches. */
  late: number | null;
  /** Per flow: runs and skips (friction_metrics). */
  flows: Array<{ flow: string; label: string; runs: number; skips: number }>;
}

export interface RetroRead {
  compounds: string[];
  plateaued: string[];
  remove: string[];
  one_change: { text: string; measure: string } | null;
  notebook: string;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Grew: at least 20% and at least 2 above the average of the earlier months that had use. */
const grew = (now: number, before: number) => now >= before * 1.2 && now - before >= 2;
const flat = (now: number, before: number) => before > 0 && Math.abs(now - before) <= Math.max(1, before * 0.2);

/** The plain read. Every line is a guess from his own data, so it starts with "I think". */
export function plainRetro(months: RetroMonthStats[], opts: { partial: boolean }): RetroRead {
  const cur = months[months.length - 1]!;
  const prior = months.slice(0, -1).filter((m) => m.had_use);
  const compounds: string[] = [];
  const plateaued: string[] = [];
  const remove: string[] = [];
  const so = opts.partial ? " so far" : "";
  if (!prior.length) {
    const top = RETRO_METRICS.filter((m) => m.key !== "focus_minutes" && cur.counts[m.key] > 0).sort((a, b) => cur.counts[b.key] - cur.counts[a.key])[0];
    return {
      compounds: top ? [`I think ${top.label.toLowerCase()} are the base to build on: ${cur.counts[top.key]} this month${so}.`] : [],
      plateaued: [],
      remove: [],
      one_change: { text: "I think one month is too soon to compare. Keep the rituals that feel light and drop the rest.", measure: "Rituals you keep next month" },
      notebook: "",
    };
  }
  for (const m of RETRO_METRICS) {
    const before = avg(prior.map((p) => p.counts[m.key]))!;
    const now = cur.counts[m.key];
    if (grew(now, before)) compounds.push(`I think ${m.label.toLowerCase()} compound: ${now} this month${so}, against about ${Math.round(before)} a month before.`);
    else if (flat(now, before) && m.kind === "outcome" && before >= 3) plateaued.push(`I think ${m.label.toLowerCase()} have leveled off: about ${Math.round(before)} a month, ${now} this month${so}.`);
  }
  const lifts = prior.map((p) => p.calm_lift).filter((x): x is number => x != null);
  if (cur.calm_lift != null && lifts.length) {
    const b = avg(lifts)!;
    if (cur.calm_lift - b >= 0.3) compounds.push(`I think calm breaks help more now: mood goes up ${round1(cur.calm_lift)} on the 1 to 5 scale, against ${round1(b)} before.`);
    else if (Math.abs(cur.calm_lift - b) < 0.3) plateaued.push(`I think calm breaks have leveled off: mood goes up about ${round1(cur.calm_lift)} on the 1 to 5 scale, the same as before.`);
  }
  const lates = prior.map((p) => p.late).filter((x): x is number => x != null);
  if (cur.late != null && lates.length) {
    const b = avg(lates)!;
    if (b - cur.late >= 3) compounds.push(`I think switches compound: about ${Math.round(b - cur.late)} minutes more on time than before.`);
    else if (Math.abs(b - cur.late) < 3 && cur.late > 0) plateaued.push(`I think switches have leveled off at about ${Math.round(cur.late)} minutes late.`);
  }
  // Remove: a flow skipped more than 40% this month, or a tool unused this month after use before.
  for (const f of cur.flows) if (f.runs >= 4 && f.skips / f.runs > 0.4) remove.push(`I think ${f.label.toLowerCase()} costs more than it gives: skipped ${f.skips} of ${f.runs} times. Change it or cut it.`);
  for (const t of RETRO_TOOLS) {
    const before = prior.reduce((s, p) => s + p.tools[t.key], 0);
    if (!opts.partial && cur.tools[t.key] === 0 && before > 0) remove.push(`I think you can let ${t.label.toLowerCase()} go: no use this month, ${before} in the months before. Less app is success.`);
  }
  const one_change = remove.length
    ? { text: `I think the best change is to cut one thing: ${remove[0]!.replace(/^I think /, "").split(":")[0]}.`, measure: "Daily flows left after the cut, and how the month feels" }
    : plateaued.length
      ? { text: "I think a leveled-off ritual needs novelty: change its form for 2 weeks, not its goal.", measure: `${plateaued[0]!.replace(/^I think /, "").split(" have")[0]} next month` }
      : { text: "I think what works now is worth protecting: keep the same rituals next month.", measure: "Outcomes on the Compounding Curve next month" };
  return { compounds: compounds.slice(0, 3), plateaued: plateaued.slice(0, 3), remove: remove.slice(0, 3), one_change, notebook: "" };
}

export const RETRO_JOB = `Job: Monthly retro (MASTER_PROMPT.md section 10.8).
Read Evan's month against the three months before it (below) and the context pack. Reply with JSON only, no prose, in this shape:
{"crisis": false,
 "compounds": ["I think ..."],
 "plateaued": ["I think ..."],
 "remove": ["I think ..."],
 "one_change": {"text": "I think ...", "measure": "..."},
 "notebook": "..."}
Rules:
- compounds: up to 3. What grows month over month. Cite his numbers.
- plateaued: up to 3. What stayed flat while he kept doing it (section 1A.4). Name it plainly. Never shame.
- remove: up to 3. A flow, ritual or tool that costs more than it gives (high skip rate, no use, flat benefit). Removing a feature counts as progress.
- one_change: one change for next month with one measure he can count. Prefer removing to adding.
- notebook: 60 words or fewer for your own coach notebook.
- Every line starts with "I think". Simplified Technical English. No em dashes. Each line 40 words or fewer.
- Outcomes only. Never praise app use. No streaks, points or badges. Honest and warm. No flattery. Never diagnose.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

/** Parses the model reply. Null when not usable; "crisis" for the crisis flag. */
export function parseRetro(text: string): RetroRead | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  if (j.crisis === true) return "crisis";
  const list = (x: unknown) => (Array.isArray(x) ? x : []).map((s) => iThink(cleanLine(s))).filter(Boolean).slice(0, 3);
  const r: RetroRead = {
    compounds: list(j.compounds),
    plateaued: list(j.plateaued),
    remove: list(j.remove),
    one_change: j.one_change && typeof j.one_change === "object" && cleanLine(j.one_change.text) ? { text: iThink(j.one_change.text), measure: cleanLine(j.one_change.measure, 120) } : null,
    notebook: cleanLine(j.notebook, 500),
  };
  if (!r.compounds.length && !r.plateaued.length && !r.remove.length) return null;
  return r;
}
