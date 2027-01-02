// Idea inbox, novelty gate and shiny-object mirror (M10 item 2; MASTER_PROMPT.md sections 1B.3, 1B.4 and 10.7).
// Pure rules, no I/O. Shared by the Worker, the phone and the tests.
//   Cooling: an idea cannot become a thread until 72 hours after capture.
//   Score (Needs Evan L default): 4 taps, 1 to 5 each. Fit with his north stars, size (small is better), energy it
//   gives him, overlap with an open thread. High overlap suggests "add it to that thread" instead of a new one.
//   One in, one out: when his active 7 on Your Map is full, he parks, finishes or kills one of the 7 in the same flow.
//   Only the active 7 counts (Needs Evan M, 2026-12-15), not every open thread.
//   Mirror: the 3rd open of the same idea in one week asks if it is better or only new.
import { ACTIVE_SEVEN } from "./map";

export const IDEA_COOLING_HOURS = 72;
export const ACTIVE_CAP = ACTIVE_SEVEN;
export const PASS_SCORE = 12; // of 20: 60%
export const MERGE_OVERLAP = 4; // overlap 4 or 5 suggests "add it to that thread"
export const MIRROR_AFTER = 2; // "more than twice in a week"
export const IDEA_OUTCOMES = ["promoted", "merged", "parked", "killed"] as const;
export const OUT_DECISIONS = ["park", "finish", "kill"] as const;
export type OutDecision = (typeof OUT_DECISIONS)[number];

export const MIRROR_QUESTION = "Is this idea calling you because it is better, or because it is new?";

export type ScoreKey = "fit" | "size" | "energy" | "overlap";
export type ScoreParts = Record<ScoreKey, number>;
export const SCORE_QUESTIONS: ReadonlyArray<{ key: ScoreKey; question: string; low: string; high: string }> = [
  { key: "fit", question: "How well does it fit your north stars?", low: "No fit", high: "A strong fit" },
  { key: "size", question: "How big is it?", low: "A few hours", high: "Months" },
  { key: "energy", question: "How much energy does it give you?", low: "None", high: "A lot" },
  { key: "overlap", question: "How much does it overlap an open thread?", low: "No overlap", high: "The same thing" },
];

export type Verdict = "promote" | "merge" | "park";

const isPart = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;

/** Valid parts, or null. */
export function cleanParts(v: unknown): ScoreParts | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (!isPart(o.fit) || !isPart(o.size) || !isPart(o.energy) || !isPart(o.overlap)) return null;
  return { fit: o.fit, size: o.size, energy: o.energy, overlap: o.overlap };
}

/** Total 4 to 20. Small size and low overlap score high. */
export function scoreTotal(p: ScoreParts): number {
  return p.fit + (6 - p.size) + p.energy + (6 - p.overlap);
}

/** What the score suggests. High overlap wins over the total: add it to that thread instead. */
export function verdict(p: ScoreParts): Verdict {
  if (p.overlap >= MERGE_OVERLAP) return "merge";
  return scoreTotal(p) >= PASS_SCORE ? "promote" : "park";
}

export function verdictLine(p: ScoreParts): string {
  const v = verdict(p);
  const total = scoreTotal(p);
  if (v === "merge") return `Score ${total} of 20. It overlaps an open thread. Add it to that thread.`;
  if (v === "promote") return `Score ${total} of 20. It passes. It can become a thread.`;
  return `Score ${total} of 20. It needs ${PASS_SCORE} to pass. Park it or kill it.`;
}

export function isCooling(coolingUntil: string, now: Date): boolean {
  return new Date(coolingUntil).getTime() > now.getTime();
}

/** Hours since capture, rounded down. */
export function cooledHours(capturedAt: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(capturedAt).getTime()) / 3600000));
}

/** "Captured 5 hours ago", "Cooled 3 days". */
export function ageLine(capturedAt: string, now: Date): string {
  const hrs = cooledHours(capturedAt, now);
  if (hrs < 1) return "Captured now";
  if (hrs < 48) return `Cooled ${hrs} ${hrs === 1 ? "hour" : "hours"}`;
  const days = Math.floor(hrs / 24);
  return `Cooled ${days} days`;
}

/** The next open count state. A new week starts the count again. mirror is true after the 2nd open in a week. */
export function nextOpen(prev: { opens_week: string | null; week_opens: number }, week: string): { opens_week: string; week_opens: number; mirror: boolean } {
  const n = prev.opens_week === week ? prev.week_opens + 1 : 1;
  return { opens_week: week, week_opens: n, mirror: n > MIRROR_AFTER };
}

/** One in, one out: when the active 7 is full, a new thread needs one of the 7 out first. */
export function needsOneOut(activeThreads: number): boolean {
  return activeThreads >= ACTIVE_CAP;
}

/** Why promotion is refused, or null when it can go ahead. */
export function promoteBlock(i: { cooling_until: string; idea_lab_score: number | null; score_parts: ScoreParts | null; outcome: string | null }, now: Date): string | null {
  if (i.outcome && i.outcome !== "parked") return "this idea is closed";
  if (isCooling(i.cooling_until, now)) return "the idea is still cooling";
  if (i.idea_lab_score === null || !i.score_parts) return "score the idea first";
  if (i.idea_lab_score < PASS_SCORE) return `the score must be ${PASS_SCORE} or more`;
  return null;
}
