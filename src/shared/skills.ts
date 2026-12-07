// Skill of the week (M4 item 9). One CBT or DBT skill at a time from the M4 library, chosen in the weekly review.
// A skill graduates when the evidence says it is automatic (for the Snap kit, the catch log); Evan decides. No badges,
// no score: a graduated skill is simply not prompted again. Pure rules shared by the Worker, the web bundle and the tests.
import type { CatchCounts } from "./snap";

export const SKILLS = [
  { key: "snap", label: "Stop before you snap", what: "The Snap kit: stop, step back, observe, proceed. Use it the moment you feel the heat.", hash: "#snap/skill", table: "snap_events" },
  { key: "facts", label: "Check the facts", what: "Name the feeling, split facts from story, act opposite when it does not fit.", hash: "#facts/skill", table: "facts_checks" },
  { key: "chain", label: "Look at the chain", what: "After a snap, find the one link to cut next time.", hash: "#chain/skill", table: "chain_analyses" },
  { key: "repair", label: "Repair fast", what: "After a snap, one plain line that owns it, within the hour.", hash: "#repair/skill", table: "repair_events" },
  { key: "thought", label: "Catch the thinking trap", what: "Write the hot thought down, name the trap, find a balanced thought.", hash: "#thought/skill", table: "thought_records" },
  { key: "rsd", label: "Fact, story, kinder read", what: "When it stings: what was said, what it seems to mean, the most generous reading.", hash: "#rsd/skill", table: "rsd_reframes" },
] as const;
export type SkillKey = (typeof SKILLS)[number]["key"];
export const isSkill = (v: unknown): v is SkillKey => typeof v === "string" && SKILLS.some((s) => s.key === v);
export const skillOf = (k: SkillKey) => SKILLS.find((s) => s.key === k)!;

export const SKILL_ACTIONS = ["keep", "graduate", "switch", "start"] as const;
export type SkillAction = (typeof SKILL_ACTIONS)[number];
export const isSkillAction = (v: unknown): v is SkillAction => typeof v === "string" && (SKILL_ACTIONS as readonly string[]).includes(v);

export interface SkillUse { this_week: number; last_week: number }

/**
 * The skill to suggest: anger first while snaps or Snap kit uses show up this week, then the next skill in library order
 * that is not graduated and not the current one. null when every skill has graduated.
 */
export function suggestSkill(c: CatchCounts, graduated: ReadonlySet<string>, current: string | null): SkillKey | null {
  const open = SKILLS.filter((s) => !graduated.has(s.key) && s.key !== current);
  if ((c.snapped > 0 || c.kit_catches > 0) && open.some((s) => s.key === "snap")) return "snap";
  return open[0]?.key ?? null;
}

/**
 * Is it automatic now? Each skill needs use in both of the last two weeks (2 or more each). The Snap kit also needs the
 * catch log to show it: 4 or more caught days in two weeks and at most 1 day he snapped. Returns the evidence line with
 * "I think", or null. It only suggests; Evan graduates it or not.
 */
export function graduationReady(key: SkillKey, use: SkillUse, catches2w?: CatchCounts): string | null {
  if (use.this_week < 2 || use.last_week < 2) return null;
  if (key === "snap") {
    if (!catches2w) return null;
    const caught = catches2w.caught + catches2w.caught_early;
    if (caught < 4 || catches2w.snapped > 1) return null;
    return `I think it is automatic now: ${caught} days you caught it in two weeks, ${catches2w.snapped === 0 ? "no days" : "1 day"} you snapped.`;
  }
  return `I think it is automatic now: you used it ${use.this_week + use.last_week} times in two weeks.`;
}

/** Use in plain words. No score, no streak. */
export function useLine(use: SkillUse): string {
  const t = (n: number) => (n === 1 ? "1 time" : `${n} times`);
  if (!use.this_week && !use.last_week) return "Not used yet. One use this week is a good start.";
  return `Used ${t(use.this_week)} this week, ${t(use.last_week)} last week.`;
}
