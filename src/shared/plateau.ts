// Plateau detector (M5 item 2, MASTER_PROMPT.md section 1A.4). Track the benefit, not the usage. If use stays steady
// but the benefit is flat for 3 weeks, the coach says so plainly and proposes a change or a rest. Pure; the Worker
// gathers the weekly numbers (counts and averages only, no text).

export const PLATEAU_WEEKS = 3;
/** A week counts as "used" with at least this many uses (check-ins, evening reviews, focus, calm, resets, Snap kit). */
export const MIN_USE = 4;
/** Steady: the lowest week is at least half of the highest. */
export const STEADY_RATIO = 0.5;
/** A calm lift (mood after minus before, 1 to 5 scale) that rose this much from week 1 to week 3 is a real change. */
export const CALM_RISE = 0.5;
/** Calm breaks that lift mood by this much on average still work, even when the lift is flat. */
export const CALM_WORKS = 1;
/** Switches that got this many minutes more on time from week 1 to week 3 are a real change. */
export const LATE_DROP = 3;

export const PLATEAU_CHOICES = ["change", "rest", "keep"] as const;
export type PlateauChoice = (typeof PLATEAU_CHOICES)[number];
export const REST_DAYS = 7;

export interface PlateauWeek {
  /** First local date of the 7-day window. */
  from: string;
  use: number;
  /** What he used most this week, for the change proposal. */
  uses: Record<UseKey, number>;
  /** Average mood after minus before in calm breaks; null without moods (or without the key). */
  calm_lift: number | null;
  /** Average minutes late on switches (negative = early); null without logged switches. */
  late: number | null;
  closed: number;
  catches: number;
}

export const USE_KEYS = ["mornings", "evenings", "focus", "calm", "resets", "snap"] as const;
export type UseKey = (typeof USE_KEYS)[number];

export type PlateauState = "plateau" | "moving" | "unsteady" | "too_new";

export interface PlateauResult {
  state: PlateauState;
  weeks: PlateauWeek[];
  /** One plain line for the review and the coach. */
  line: string;
  /** What moved (when moving), or what stayed flat (when a plateau). Plain words, no score. */
  signals: string[];
  /** Only on a plateau: one change to try and what a rest means. */
  proposal: { change: string; rest: string } | null;
}

/** The three 7-day windows that end on `today` (inclusive), oldest first: their first dates. */
export function plateauWindows(today: string): string[] {
  return [20, 13, 6].map((back) => shift(today, -back));
}

export function shift(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** The window (0, 1 or 2) that holds a local date, or -1. */
export function windowOf(day: string, today: string): number {
  const w = plateauWindows(today);
  if (day > today || day < w[0]!) return -1;
  return day >= w[2]! ? 2 : day >= w[1]! ? 1 : 0;
}

const avg = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
export { avg as plateauAvg };

const CHANGE_FOR: Record<UseKey, string> = {
  mornings: "I think the morning launch has gone flat. Try a different first question for 2 weeks, or launch from one line only.",
  evenings: "I think the evening review has gone flat. Try a new prompt style for 2 weeks: one word for the day, then the win.",
  focus: "I think focus sessions run on habit now. Try one longer block on the hardest thread, not three short ones.",
  calm: "I think the same calm break every time has gone flat. Rotate the protocol: grounding or the 4-7-8 instead of the usual one.",
  resets: "I think resets have become a routine stop. Try a walk outside in place of the next two resets.",
  snap: "I think the Snap kit runs on habit now. Try the chain analysis once, to cut the link before the snap.",
};

/**
 * The rule (section 1A.4): use steady and benefit flat for 3 weeks is a plateau. Benefit moved if calm breaks lift mood
 * more (or still lift it by 1 or more), switches got more on time, a thread closed, or Snap kit catches went up.
 */
export function detectPlateau(weeks: PlateauWeek[]): PlateauResult {
  if (weeks.length !== PLATEAU_WEEKS) throw new Error("need 3 weeks");
  const uses = weeks.map((w) => w.use);
  const none = (state: PlateauState, line: string): PlateauResult => ({ state, weeks, line, signals: [], proposal: null });
  if (uses.some((u) => u < MIN_USE)) {
    return uses.every((u) => u === 0) || uses[0]! < MIN_USE
      ? none("too_new", "Not enough weeks of use yet to tell if the app still helps.")
      : none("unsteady", "Use went up and down these 3 weeks, so there is no plateau to report.");
  }
  if (Math.min(...uses) < STEADY_RATIO * Math.max(...uses)) return none("unsteady", "Use went up and down these 3 weeks, so there is no plateau to report.");

  const [a, , c] = weeks as [PlateauWeek, PlateauWeek, PlateauWeek];
  const moved: string[] = [];
  const flat: string[] = [];
  const lifts = weeks.map((w) => w.calm_lift).filter((x): x is number => x != null);
  if (a.calm_lift != null && c.calm_lift != null && c.calm_lift - a.calm_lift >= CALM_RISE) moved.push("Calm breaks lift your mood more than 3 weeks ago.");
  else if (lifts.length && avg(lifts)! >= CALM_WORKS) moved.push(`Calm breaks still lift your mood by about ${avg(lifts)} on the 1 to 5 scale.`);
  else if (lifts.length) flat.push("Calm breaks did not lift your mood more.");
  if (a.late != null && c.late != null && a.late - c.late >= LATE_DROP) moved.push(`Switches got about ${Math.round(a.late - c.late)} minutes more on time.`);
  else if (weeks.some((w) => w.late != null)) flat.push("Switches did not get more on time.");
  const closed = weeks.reduce((s, w) => s + w.closed, 0);
  if (closed) moved.push(closed === 1 ? "You closed a thread." : `You closed ${closed} threads.`);
  else flat.push("No thread closed.");
  if (c.catches > a.catches) moved.push("Snap kit catches went up.");
  else if (weeks.some((w) => w.catches)) flat.push("Snap kit catches did not go up.");

  if (moved.length) return { state: "moving", weeks, line: "Use is steady and the benefit is still moving.", signals: moved, proposal: null };
  const totals = Object.fromEntries(USE_KEYS.map((k) => [k, weeks.reduce((s, w) => s + (w.uses[k] ?? 0), 0)])) as Record<UseKey, number>;
  const top = USE_KEYS.reduce((best, k) => (totals[k] > totals[best] ? k : best), USE_KEYS[0]);
  return {
    state: "plateau",
    weeks,
    line: "You used the app steadily for 3 weeks, but the benefit is flat.",
    signals: flat,
    proposal: {
      change: CHANGE_FOR[top],
      rest: `Take a rest week: no evening ping and no switch pings for ${REST_DAYS} days. Nothing is lost. Everything still works when you open it.`,
    },
  };
}

/** One line for the coach's context pack. Empty when there is nothing to say. */
export function plateauContextLine(p: PlateauResult | null, choice: { choice: PlateauChoice; week: string } | null, restUntil: string | null): string {
  const lines: string[] = [];
  if (restUntil) lines.push(`- Rest week until ${restUntil}: he chose a rest after a plateau. Do not push rituals. Offer only what he asks for.`);
  if (p?.state === "plateau" && !choice) {
    lines.push(`- Plateau: ${p.line} ${p.signals.join(" ")} Say it plainly once, with warmth, and propose a change or a rest. Do not nag.`);
  } else if (p?.state === "plateau" && choice?.choice === "change") {
    lines.push(`- Plateau (${choice.week}): he chose a change. Support it: ${p.proposal?.change ?? ""}`);
  }
  return lines.join("\n");
}
