// Coach prompt assembly (MASTER_PROMPT.md section 13). Source of truth: prompts/coach_system.md.
import { COACH_SYSTEM_TEMPLATE } from "./generated/prompts";

const MARKER = "Context pack:";

export const CONTEXT_PACK_KEYS = [
  "today_calendar",
  "active_threads",
  "stalled_threads",
  "confirmed_beliefs_top",
  "open_inferences",
  "top_playbook_rules",
  "active_experiment",
  "last_7_checkins_and_evening_reviews",
  "coach_notebook_latest",
  "time_allocation_this_week",
] as const;
export type ContextPackKey = (typeof CONTEXT_PACK_KEYS)[number];
export type ContextPack = Partial<Record<ContextPackKey, string>>;

/** The static rules part of the coach prompt. Cached, and sent first on every coaching call. */
export const COACH_RULES: string = COACH_SYSTEM_TEMPLATE.split(MARKER)[0]!.trimEnd();

/** Fill the context pack. Missing sections render as "(none yet)". */
export function renderContextPack(pack: ContextPack): string {
  const lines = CONTEXT_PACK_KEYS.map((k) => `## ${k}\n${pack[k]?.trim() || "(none yet)"}`);
  return `${MARKER}\n${lines.join("\n\n")}`;
}
