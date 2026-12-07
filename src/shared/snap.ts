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
