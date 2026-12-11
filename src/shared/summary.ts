// Clinician summary (M4 item 10). One page of patterns for Evan to bring to a clinician if he chooses.
// Patterns only: counts, most common labels and plain links (for example snaps after short sleep). Never a thought record,
// a note, a chain link's words or any other text he wrote. Not a diagnosis. Pure: the Worker gathers the counts.
import { CHAIN_LINKS } from "./chain";
import { EMOTIONS } from "./facts";
import { SNAP_SIGNALS } from "./snap";
import { DISTORTIONS } from "./thought";
import { RSD_ACTIONS } from "./rsd";

export const SUMMARY_PERIODS = [30, 90] as const;
export type SummaryPeriod = (typeof SUMMARY_PERIODS)[number];
export const isSummaryPeriod = (v: unknown): v is SummaryPeriod => SUMMARY_PERIODS.includes(Number(v) as SummaryPeriod);

export const SUMMARY_NOTE = "Patterns from Evan's own self-tracking app (Uncover). Not a diagnosis. It holds no thought records, notes or other words he wrote: counts and labels only.";
export const SHORT_SLEEP_HOURS = 6;

export type Counts = Record<string, number>;

export interface SummaryInput {
  days: number;
  catches: { caught: number; caught_early: number; snapped: number; calm: number; logged: boolean };
  snapKit: { about_to: number; after: number; signals: Counts };
  chains: { count: number; cuts: Counts };
  repairs: number;
  facts: { count: number; emotions: Counts; fits: Counts; avg_drop: number | null };
  thoughts: { count: number; traps: Counts };
  rsd: { count: number; actions: Counts };
  sleep: { nights: number; avg: number | null; short: number };
  mood: { days: number; avg: number | null; low: number; logged: boolean };
  /** Days he snapped, and how many of them came after a night under SHORT_SLEEP_HOURS (from that morning's check-in). */
  snapSleep: { snapped_days: number; with_sleep: number; after_short: number };
  load: { focus_sessions: number; focus_minutes: number; switches: number; open_threads: number };
  activation: { offered: number; done: number };
  skills: { current: string | null; graduated: string[] };
}

export interface SummarySection { title: string; lines: string[] }

const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;

/** The labels with the highest counts, most first, as "Label (n)". */
export function top(counts: Counts, labels: ReadonlyArray<{ key: string; label: string }>, k = 3): string[] {
  return Object.entries(counts).filter(([key, c]) => c > 0 && labels.some((l) => l.key === key))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, k)
    .map(([key, c]) => `${labels.find((l) => l.key === key)!.label} (${c})`);
}

export function buildSummary(s: SummaryInput): SummarySection[] {
  const out: SummarySection[] = [];

  const anger: string[] = [];
  const caught = s.catches.caught + s.catches.caught_early;
  if (s.catches.logged) {
    anger.push(`Evening catch log: ${n(caught, "day")} he caught it${s.catches.caught_early ? ` (${s.catches.caught_early} early)` : ""}, ${n(s.catches.snapped, "day")} he snapped, ${n(s.catches.calm, "calm day")}.`);
  }
  if (s.snapKit.about_to + s.snapKit.after) {
    anger.push(`Snap kit: used ${n(s.snapKit.about_to, "time")} before a snap and ${n(s.snapKit.after, "time")} after one.`);
    const sig = top(s.snapKit.signals, SNAP_SIGNALS);
    if (sig.length) anger.push(`Most common body signals: ${sig.join(", ")}.`);
  }
  if (s.chains.count) {
    const cut = top(s.chains.cuts, CHAIN_LINKS, 2);
    anger.push(`Chain analyses: ${s.chains.count}.${cut.length ? ` The link he most often chose to cut: ${cut.join(", ")}.` : ""}`);
  }
  if (s.repairs) anger.push(`Repairs drafted after a snap: ${s.repairs}.`);
  if (!anger.length) anger.push("No anger data in this period.");
  out.push({ title: "Anger: snaps and catches", lines: anger });

  const sleep: string[] = [];
  if (s.sleep.nights) sleep.push(`Sleep (morning check-in, ${n(s.sleep.nights, "night")}): average ${s.sleep.avg} hours; ${n(s.sleep.short, "night")} under ${SHORT_SLEEP_HOURS} hours.`);
  if (s.snapSleep.with_sleep) sleep.push(`Of ${n(s.snapSleep.with_sleep, "day")} he snapped and logged sleep, ${s.snapSleep.after_short} came after a night under ${SHORT_SLEEP_HOURS} hours.`);
  if (s.mood.logged && s.mood.days) sleep.push(`Morning mood (1 to 5, ${n(s.mood.days, "day")}): average ${s.mood.avg}; ${n(s.mood.low, "day")} at 1 or 2.`);
  if (s.activation.offered) sleep.push(`After two low mornings, he answered the offer of one small valued action ${n(s.activation.offered, "time")} and did it ${n(s.activation.done, "time")}.`);
  sleep.push(`Load: ${n(s.load.focus_sessions, "focus session")} (${s.load.focus_minutes} minutes), ${n(s.load.switches, "logged switch", "logged switches")}, ${n(s.load.open_threads, "open project")}.`);
  out.push({ title: "Sleep, mood and load", lines: sleep });

  const skills: string[] = [];
  if (s.facts.count) {
    const em = top(s.facts.emotions, EMOTIONS);
    const fits = top(s.facts.fits, [{ key: "yes", label: "fits the facts" }, { key: "partly", label: "too big for the facts" }, { key: "no", label: "story drives it" }]);
    skills.push(`Check the facts: ${s.facts.count}. Feelings: ${em.join(", ")}. His call: ${fits.join(", ")}.${s.facts.avg_drop != null ? ` Average change in intensity: ${s.facts.avg_drop > 0 ? `down ${s.facts.avg_drop}` : s.facts.avg_drop < 0 ? `up ${-s.facts.avg_drop}` : "none"} (of 10).` : ""}`);
  }
  if (s.thoughts.count) {
    const traps = top(s.thoughts.traps, DISTORTIONS);
    skills.push(`Thought records: ${s.thoughts.count}.${traps.length ? ` Thinking traps he named most: ${traps.join(", ")}.` : ""} (Contents not included.)`);
  }
  if (s.rsd.count) {
    const acts = top(s.rsd.actions, [...RSD_ACTIONS.map((a) => ({ key: a.key, label: a.key === "none" ? "let it pass" : a.label.replace(/\.$/, "").toLowerCase() })), { key: "own", label: "his own action" }]);
    skills.push(`Rejection or criticism that stung (RSD reframe): ${s.rsd.count}. What he chose: ${acts.join(", ")}.`);
  }
  if (s.skills.current) skills.push(`Skill he practices now: ${s.skills.current}.`);
  if (s.skills.graduated.length) skills.push(`Skills that are automatic now: ${s.skills.graduated.join(", ")}.`);
  if (!skills.length) skills.push("No CBT or DBT skill use in this period.");
  out.push({ title: "CBT and DBT skills", lines: skills });

  return out;
}

/** The page as a plain text file (M5 item 5): same sections, the screener if one exists, and the note. */
export function summaryText(s: { from: string; to: string; sections: SummarySection[]; note: string; complete: boolean; screener: string | null }): string {
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const out = ["Patterns for a clinician", `${fmt(s.from)} to ${fmt(s.to)}`, ""];
  for (const sec of s.sections) out.push(sec.title, ...sec.lines.map((l) => `- ${l}`), "");
  if (s.screener) out.push("Screener", `- ${s.screener}`, "");
  if (!s.complete) out.push("Some patterns are missing: the app had no encryption key, so it could not read the catch log, mood or feelings.", "");
  out.push(s.note, "");
  return out.join("\n");
}
