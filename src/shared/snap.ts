// Snap kit (M4 item 1, DBT STOP + TIPP). Pure parts shared by the Worker, the phone and tests.
// STOP: Stop. Take a step back. Observe. Proceed mindfully. Under 60 seconds.
export const STOCK_LINE = "Give me a second.";

export const SNAP_SIGNALS = [
  { key: "hot_face", label: "Hot face" },
  { key: "tight_jaw", label: "Tight jaw" },
  { key: "fast_voice", label: "Fast or loud voice" },
  { key: "fists", label: "Tight hands" },
  { key: "fast_heart", label: "Fast heart" },
  { key: "tunnel", label: "Tunnel vision" },
] as const;

/** Proceed: one choice, said out loud or done. */
export const SNAP_CHOICES = [
  { key: "pause_10", label: "Pause now, come back in 10 minutes", line: "I want to answer this well. Give me 10 minutes." },
  { key: "say_second", label: "Say the stock line and wait", line: STOCK_LINE },
  { key: "walk_away", label: "Step out for 60 seconds", line: "I need one minute. I will be right back." },
  { key: "one_sentence", label: "Answer in one calm sentence", line: "Let me say one thing, slowly." },
] as const;

/** TIPP (optional): change body chemistry fast. */
export const TIPP = [
  { key: "cold_water", label: "Cold water on your face", seconds: 30 },
  { key: "fast_walk", label: "60 seconds of fast walking", seconds: 60 },
  { key: "paced_breath", label: "Paced breathing, long out-breath", seconds: 60 },
] as const;

export type SignalKey = (typeof SNAP_SIGNALS)[number]["key"];
export type ChoiceKey = (typeof SNAP_CHOICES)[number]["key"];
export type TippKey = (typeof TIPP)[number]["key"];

export function cleanSignals(v: unknown): SignalKey[] {
  if (!Array.isArray(v)) return [];
  const ok = new Set<string>(SNAP_SIGNALS.map((s) => s.key));
  return [...new Set(v.filter((x): x is SignalKey => typeof x === "string" && ok.has(x)))];
}

/** Plain count line. Catches only; a snap is not a failure and is never shown as one. */
export function catchLine(caught: number): string {
  if (caught <= 0) return "Every pause counts.";
  return caught === 1 ? "1 catch this week." : `${caught} catches this week.`;
}

// ---- Daily catch log (M4 item 2) ----------------------------------------------
/** One evening tap. "Caught it early" and "Caught it" are catches; a snap is a fact, not a failure. */
export const CATCH_DAYS = [
  { key: "snapped", label: "Snapped" },
  { key: "caught", label: "Caught it" },
  { key: "caught_early", label: "Caught it early" },
  { key: "calm", label: "Calm day" },
] as const;
export type CatchDay = (typeof CATCH_DAYS)[number]["key"];
export const isCatchDay = (v: unknown): v is CatchDay => typeof v === "string" && CATCH_DAYS.some((d) => d.key === v);

export interface CatchCounts { caught: number; caught_early: number; snapped: number; calm: number; kit_catches: number }

/** Plain counts for the weekly review. Catches first. No score, no streak, no percent. */
export function catchSummary(c: CatchCounts): string {
  const catches = c.caught + c.caught_early;
  const parts: string[] = [];
  parts.push(catches === 1 ? "1 day you caught it" : `${catches} days you caught it`);
  if (c.caught_early) parts[0] += ` (${c.caught_early} early)`;
  if (c.kit_catches) parts.push(c.kit_catches === 1 ? "1 catch with the Snap kit" : `${c.kit_catches} catches with the Snap kit`);
  if (c.calm) parts.push(c.calm === 1 ? "1 calm day" : `${c.calm} calm days`);
  if (c.snapped) parts.push(c.snapped === 1 ? "1 day you snapped" : `${c.snapped} days you snapped`);
  return `${parts.join(", ")}.`;
}

/** M6 item 5: an evening thorn about a snap or anger. The done screen then offers the chain analysis and a repair line. */
export function isAngerThorn(thorn: string | null | undefined): boolean {
  return !!thorn && /\b(snap|snapped|snapping|yell|yelled|yelling|angry|anger|temper|blew up|raised my voice|shouted|mad at|lost it)\b/i.test(thorn);
}
