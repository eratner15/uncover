// Stall detection (M3 item 1). Pure rules shared by the Worker, the web bundle and tests.
import { STALE_DAYS } from "./review";

export const STALL_DAYS = STALE_DAYS; // same line as weekly review triage: 14 days with no activity
export const STAGES = ["start", "middle", "finish", "ship", "sell"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { start: "Start", middle: "Middle", finish: "Finish", ship: "Ship", sell: "Sell" };
/** "I think it stalls ___." */
export const STAGE_LINE: Record<Stage, string> = {
  start: "before the first real step",
  middle: "in the middle, before the shape is clear",
  finish: "near the end, before it is finished",
  ship: "when it is time to ship it to people",
  sell: "when it is time to sell it",
};

export interface StallThread {
  status: string;
  domain: string;
  merged_into: number | null;
  last_activity_at: string | null;
  created_at: string;
  stalled_by: string | null;
  stalled_at: string | null;
}

const DAY = 86400000;

/** Whole days since the last activity (or since the thread was made, if it never moved). */
export function idleDays(t: Pick<StallThread, "last_activity_at" | "created_at">, now: Date): number {
  const from = Date.parse(t.last_activity_at ?? t.created_at);
  return Number.isFinite(from) ? Math.max(0, Math.floor((now.getTime() - from) / DAY)) : 0;
}

/**
 * What the detector does with one thread:
 * - "stall": active, and no activity for STALL_DAYS or more.
 * - "revive": the detector stalled it, and activity came after that.
 * - null: leave it. A stall Evan named himself never auto-revives; Self threads and merged threads are left out.
 */
export function decideStall(t: StallThread, now: Date): "stall" | "revive" | null {
  if (t.domain === "Self" || t.merged_into != null) return null;
  if (t.status === "active" && idleDays(t, now) >= STALL_DAYS) return "stall";
  if (t.status === "stalled" && t.stalled_by === "detector" && t.last_activity_at && t.stalled_at
    && Date.parse(t.last_activity_at) > Date.parse(t.stalled_at)) return "revive";
  return null;
}

export interface StageEvidence {
  /** His "What does done look like?" answer (definition_of_done). */
  goal: string | null;
  /** His "What is in the way?" answer (stall_reason). */
  blocker: string | null;
  /** Real work on the thread: focus sessions, commits, restarts, wrap-up steps. First Uncover answers do not count. */
  work: number;
}

/** A guess at where the thread stalls. Shown to Evan as "I think", never as fact. */
export function inferStage(e: StageEvidence): Stage {
  const goal = (e.goal ?? "").toLowerCase();
  const blocker = (e.blocker ?? "").toLowerCase();
  if (e.work <= 0) return "start";
  if (blocker.includes("not good enough")) return "ship";
  if (blocker.includes("next step is unclear") || blocker.includes("too big")) return "middle";
  if (e.work < 5) return "middle";
  if (goal.includes("paying customer")) return "sell";
  if (goal.includes("people actually use") || goal.includes("v1")) return "ship";
  return "finish";
}

export const stallEventText = (days: number): string => `Stalled: no activity for ${days} ${days === 1 ? "day" : "days"}.`;
export const REVIVE_TEXT = "Moving again after a stall.";

export interface HeatThread { id: number; name: string; domain: string; stall_stage: string | null; stalled_by: string | null; idle_days: number }
export interface HeatCell { stage: Stage; domain: string; threads: Array<{ id: number; name: string; idle_days: number; by: string | null }> }

/** Stall Heatmap (section 8.3): stalled threads by stage and domain. Every stage is a column, even when empty. */
export function heatmap(threads: HeatThread[], domains: readonly string[]): { cells: HeatCell[]; byStage: Record<Stage, number>; max: number; total: number } {
  const cells: HeatCell[] = [];
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const domain of domains) for (const stage of STAGES) cells.push({ stage, domain, threads: [] });
  let total = 0;
  for (const t of threads) {
    const stage = (STAGES as readonly string[]).includes(t.stall_stage ?? "") ? (t.stall_stage as Stage) : "start";
    const cell = cells.find((c) => c.stage === stage && c.domain === t.domain);
    if (!cell) continue;
    cell.threads.push({ id: t.id, name: t.name, idle_days: t.idle_days, by: t.stalled_by });
    byStage[stage]++;
    total++;
  }
  for (const c of cells) c.threads.sort((a, b) => b.idle_days - a.idle_days || a.id - b.id);
  return { cells, byStage, max: Math.max(0, ...cells.map((c) => c.threads.length)), total };
}

/** One plain line under the heatmap: where most stalls sit. */
export function heatLine(byStage: Record<Stage, number>, total: number): string {
  if (!total) return "Nothing is stalled right now.";
  const top = STAGES.slice().sort((a, b) => byStage[b] - byStage[a])[0]!;
  if (byStage[top] * 2 < total) return `${total} stalled ${total === 1 ? "thread" : "threads"}, spread across stages.`;
  return `I think most of your stalls happen ${STAGE_LINE[top]}: ${byStage[top]} of ${total}.`;
}
