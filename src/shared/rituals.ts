// "Is this still serving you?" (M5 item 3, MASTER_PROMPT.md section 1A.5). Every 4 weeks, one question per active
// ritual: keep, change or drop. Dropping a ritual is a valid, celebrated outcome ("Less app is success"). Pure.

export const SERVING_DAYS = 28;
export const SNOOZE_DAYS = 7;

export const RITUALS = [
  { key: "morning", label: "Morning launch", what: "The \"Launch your day\" card on Home each morning.", drop: "Home stops showing \"Launch your day\". You can still open it from the coach." },
  { key: "evening", label: "Evening review", what: "Rose, thorn, bud and the win, each night.", drop: "No evening ping. The Evening button on Home still works when you want it." },
  { key: "evening_ping", label: "Evening ping", what: "One push at your evening time that opens the review.", drop: "No evening ping. The review is still there when you open it." },
  { key: "transitions", label: "Switch pings", what: "\"Wrap up\" and \"Walk out\" pings before a switch.", drop: "No switch pings. \"Plan my next switch\" still works by hand." },
  { key: "skill", label: "Skill of the week", what: "One CBT or DBT skill to practice, picked in the weekly review.", drop: "The weekly review stops asking for a skill. Every skill still works." },
] as const;
export type RitualKey = (typeof RITUALS)[number]["key"];
export const RITUAL_KEYS = RITUALS.map((r) => r.key) as RitualKey[];
export const VERDICTS = ["keep", "change", "drop"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const isRitual = (k: unknown): k is RitualKey => typeof k === "string" && (RITUAL_KEYS as string[]).includes(k);
export const isVerdict = (v: unknown): v is Verdict => typeof v === "string" && (VERDICTS as readonly string[]).includes(v);
export const ritualOf = (k: RitualKey) => RITUALS.find((r) => r.key === k)!;

/** Settings that hold a ritual's on or off state. */
export interface RitualSettings {
  morning_off: boolean;
  evening_off: boolean;
  evening_push_off: boolean;
  transition_push_off: boolean;
  skill_off: boolean;
  /** A skill of the week runs now. */
  skill_current: boolean;
}

/** Active rituals (asked about) and dropped ones (offered back). */
export function ritualSplit(s: RitualSettings): { active: RitualKey[]; dropped: RitualKey[] } {
  const on: Record<RitualKey, boolean | null> = {
    morning: !s.morning_off,
    evening: !s.evening_off,
    // The ping only matters while the review is on. With the review dropped, it is neither asked nor offered back.
    evening_ping: s.evening_off ? null : !s.evening_push_off,
    transitions: !s.transition_push_off,
    // Asked only while a skill runs; offered back only when he dropped it.
    skill: s.skill_off ? false : s.skill_current ? true : null,
  };
  return {
    active: RITUAL_KEYS.filter((k) => on[k] === true),
    dropped: RITUAL_KEYS.filter((k) => on[k] === false),
  };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/**
 * Due every 28 days: since the last check, or (before the first) since the first day of use. A "Not now" waits 7 days.
 * Never due without any use, so the app does not ask about rituals he never had.
 */
export function servingDue(today: string, lastCheck: string | null, firstUse: string | null, snoozeUntil: string | null): boolean {
  if (snoozeUntil && today < snoozeUntil) return false;
  const from = lastCheck ?? firstUse;
  if (!from) return false;
  return daysBetween(from, today) >= SERVING_DAYS;
}

/** Plain use line for the last 4 weeks. Counts, never a score. */
export function useLine(k: RitualKey, n: { used: number; skipped?: number }): string {
  const t = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
  switch (k) {
    case "morning": return n.used ? `Launched ${t(n.used, "morning", "mornings")} in 4 weeks.` : "Not launched in 4 weeks.";
    case "evening": return `${t(n.used, "review", "reviews")} in 4 weeks${n.skipped ? `, ${t(n.skipped, "skip", "skips")}` : ""}.`;
    case "evening_ping": return n.used ? `${t(n.used, "ping", "pings")} sent in 4 weeks.` : "No pings sent in 4 weeks.";
    case "transitions": return n.used ? `${t(n.used, "switch", "switches")} logged in 4 weeks.` : "No switches logged in 4 weeks.";
    case "skill": return n.used ? `Used ${t(n.used, "time", "times")} in 4 weeks.` : "Not used in 4 weeks.";
  }
}

/** The last screen. Dropping comes first and is framed as a win. */
export function servingDoneLine(answers: Partial<Record<RitualKey, Verdict>>): string {
  const dropped = RITUAL_KEYS.filter((k) => answers[k] === "drop").map((k) => ritualOf(k).label);
  const changed = RITUAL_KEYS.filter((k) => answers[k] === "change").map((k) => ritualOf(k).label);
  const list = (xs: string[]) => (xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  if (dropped.length) return `You dropped ${list(dropped)}. Less app is success.${changed.length ? ` The coach will help you change ${list(changed)}.` : ""}`;
  if (changed.length) return `The coach will help you change ${list(changed)}.`;
  return "Everything stays. Next check in 4 weeks.";
}
