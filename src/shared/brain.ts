// First Uncover chapter 5 "Your days and your brain" (M9 items 2 and 3; MASTER_PROMPT.md section 7.3).
// Pure logic, shared by the Worker and the phone: the Day Ring (48 half-hour slots), the energy curve (one value
// per hour from 6 AM to midnight), the transition cards, the behavior cards and the tools sweep.

export const SLOTS = 48;
export const RING_KINDS = [
  { key: "sleep", label: "Sleep" },
  { key: "deep", label: "Deep work" },
  { key: "meetings", label: "Meetings" },
  { key: "family", label: "Family" },
  { key: "exercise", label: "Exercise" },
] as const;
export type RingKind = (typeof RING_KINDS)[number]["key"];
export type Ring = Array<RingKind | null>;
const KIND_KEYS = new Set<string>(RING_KINDS.map((k) => k.key));
export const kindLabel = (k: RingKind): string => RING_KINDS.find((x) => x.key === k)!.label;

/** Energy curve: hours 6 AM (6) to midnight (24), one value 0 to 100 per hour. */
export const ENERGY_FROM = 6;
export const ENERGY_TO = 24;
export const ENERGY_POINTS = ENERGY_TO - ENERGY_FROM + 1;

export const TRANSITIONS = [
  { key: "leave_house", label: "Leaving the house" },
  { key: "airport", label: "The airport" },
  { key: "start_deep", label: "Starting deep work" },
  { key: "end_meeting", label: "Ending a meeting" },
  { key: "bedtime", label: "Bedtime" },
  { key: "lcs_to_cafecito", label: "Switching from LCS to Cafecito" },
] as const;

export const BEHAVIORS = [
  { key: "time_blindness", label: "Time blindness", hint: "Time slips. A task takes 3 times longer than you thought." },
  { key: "hyperfocus", label: "Hyperfocus", hint: "You lock on to one thing and lose hours." },
  { key: "memory_leaks", label: "Working memory leaks", hint: "A step falls out of your head between two rooms." },
  { key: "task_paralysis", label: "Task paralysis", hint: "You know what to do and you cannot start." },
  { key: "novelty_chase", label: "Novelty chase", hint: "A new idea pulls you off the current one." },
  { key: "emotional_surge", label: "Emotional surge", hint: "A feeling hits hard and fast, then takes over." },
  { key: "one_more_thing", label: "\"Just one more thing\"", hint: "You add one more task before you stop or leave." },
] as const;
export const BEHAVIOR_SCALE = ["Rarely", "Sometimes", "Often", "Very often", "All the time"] as const;

export const PARTS = ["weekday_ring", "travel_ring", "energy", "transitions", "behaviors"] as const;
export type Part = (typeof PARTS)[number];
export interface BrainProfile {
  weekday_ring: Ring | null;
  travel_ring: Ring | null;
  energy: number[] | null;
  transitions: string[] | null;
  behaviors: Record<string, number> | null;
}
export const emptyProfile = (): BrainProfile => ({ weekday_ring: null, travel_ring: null, energy: null, transitions: null, behaviors: null });

export const emptyRing = (): Ring => Array.from({ length: SLOTS }, () => null);

/** Paint slots from `from` to `to` (both included), forward around the clock. */
export function paintForward(ring: Ring, kind: RingKind | null, from: number, to: number): Ring {
  const out = ring.slice();
  const n = ((to - from) % SLOTS + SLOTS) % SLOTS;
  for (let i = 0; i <= n; i++) out[(from + i) % SLOTS] = kind;
  return out;
}

/** Paint along the shorter way from slot a to slot b (a finger drag between two samples). */
export function paintBetween(ring: Ring, kind: RingKind | null, a: number, b: number): Ring {
  const fwd = ((b - a) % SLOTS + SLOTS) % SLOTS;
  return fwd <= SLOTS / 2 ? paintForward(ring, kind, a, b) : paintForward(ring, kind, b, a);
}

/** The slot under an angle in radians, 0 at the top (midnight), clockwise. */
export function slotAtAngle(rad: number): number {
  const turn = ((rad / (2 * Math.PI)) % 1 + 1) % 1;
  return Math.min(SLOTS - 1, Math.floor(turn * SLOTS));
}

/** "7 AM", "11:30 PM", "noon", "midnight". Slot 48 is midnight at the end of the day. */
export function slotTime(slot: number): string {
  const s = ((slot % SLOTS) + SLOTS) % SLOTS;
  const h = Math.floor(s / 2), half = s % 2 === 1;
  if (!half && h === 0) return "midnight";
  if (!half && h === 12) return "noon";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${half ? ":30" : ""} ${h < 12 ? "AM" : "PM"}`;
}
export const hourTime = (hour: number): string => slotTime(hour * 2);

export interface Arc { kind: RingKind; from: number; to: number; slots: number }

/** Runs of the same kind. `to` is the slot where the arc ends (exclusive). A run across midnight is one arc. */
export function ringArcs(ring: Ring): Arc[] {
  if (ring.every((k) => k === ring[0])) return ring[0] ? [{ kind: ring[0], from: 0, to: 0, slots: SLOTS }] : [];
  let start = 0;
  while (ring[start] === ring[(start + SLOTS - 1) % SLOTS]) start++;
  const arcs: Arc[] = [];
  let i = 0;
  while (i < SLOTS) {
    const s = (start + i) % SLOTS, k = ring[s];
    let n = 1;
    while (i + n < SLOTS && ring[(start + i + n) % SLOTS] === k) n++;
    if (k) arcs.push({ kind: k, from: s, to: (s + n) % SLOTS, slots: n });
    i += n;
  }
  return arcs.sort((a, b) => a.from - b.from);
}

const hours = (slots: number) => `${slots / 2} h`;
export const arcLine = (a: Arc): string =>
  a.slots === SLOTS ? `${kindLabel(a.kind)}: all day` : `${kindLabel(a.kind)}: ${slotTime(a.from)} to ${slotTime(a.to)} (${hours(a.slots)})`;

/** Total hours per kind, in RING_KINDS order, only kinds that appear. */
export function ringTotals(ring: Ring): Array<{ kind: RingKind; label: string; hours: number }> {
  return RING_KINDS.map((k) => ({ kind: k.key, label: k.label, hours: ring.filter((x) => x === k.key).length / 2 })).filter((t) => t.hours > 0);
}

/** Energy from finger samples (hour as a decimal, level 0 to 100): one value per hour, filled in between and at the ends. */
export function energyFromSamples(samples: Array<{ hour: number; level: number }>): number[] | null {
  const pts = samples.filter((p) => Number.isFinite(p.hour) && Number.isFinite(p.level))
    .map((p) => ({ hour: Math.min(ENERGY_TO, Math.max(ENERGY_FROM, p.hour)), level: Math.min(100, Math.max(0, p.level)) }))
    .sort((a, b) => a.hour - b.hour);
  if (pts.length < 2 || pts[pts.length - 1]!.hour - pts[0]!.hour < 1) return null;
  const out: number[] = [];
  for (let hr = ENERGY_FROM; hr <= ENERGY_TO; hr++) {
    let v: number;
    if (hr <= pts[0]!.hour) v = pts[0]!.level;
    else if (hr >= pts[pts.length - 1]!.hour) v = pts[pts.length - 1]!.level;
    else {
      const j = pts.findIndex((p) => p.hour >= hr);
      const a = pts[j - 1]!, b = pts[j]!;
      v = b.hour === a.hour ? b.level : a.level + (b.level - a.level) * ((hr - a.hour) / (b.hour - a.hour));
    }
    out.push(Math.round(v));
  }
  return out;
}

/** Energy from 3-hour blocks (the no-drawing way): 6 levels for 6-9, 9-12, 12-15, 15-18, 18-21, 21-24. */
export function energyFromBlocks(levels: number[]): number[] {
  return Array.from({ length: ENERGY_POINTS }, (_, i) => {
    const b = Math.min(5, Math.floor(i / 3));
    return Math.round(levels[b] ?? 50);
  });
}

/** "Highest around 9 AM to 11 AM. Lowest around 2 PM to 4 PM." Two-hour windows. Null if the curve is flat. */
export function energyLine(e: number[]): string | null {
  if (e.length !== ENERGY_POINTS) return null;
  const win = e.slice(0, -2).map((_, i) => ({ i, avg: (e[i]! + e[i + 1]! + e[i + 2]!) / 3 }));
  const hi = win.reduce((a, b) => (b.avg > a.avg ? b : a));
  const lo = win.reduce((a, b) => (b.avg < a.avg ? b : a));
  if (hi.avg - lo.avg < 10) return "About the same all day.";
  const span = (i: number) => `${hourTime(ENERGY_FROM + i)} to ${hourTime(ENERGY_FROM + i + 2)}`;
  return `Highest around ${span(hi.i)}. Lowest around ${span(lo.i)}.`;
}

// Validation (the server trusts nothing from the phone).
export function validRing(x: unknown): Ring | null {
  if (!Array.isArray(x) || x.length !== SLOTS) return null;
  if (!x.every((k) => k === null || (typeof k === "string" && KIND_KEYS.has(k)))) return null;
  if (x.every((k) => k === null)) return null;
  return x as Ring;
}
export function validEnergy(x: unknown): number[] | null {
  if (!Array.isArray(x) || x.length !== ENERGY_POINTS) return null;
  return x.every((v) => Number.isInteger(v) && v >= 0 && v <= 100) ? (x as number[]) : null;
}
const TRANSITION_KEYS = new Set<string>(TRANSITIONS.map((t) => t.key));
export function validTransitions(x: unknown): string[] | null {
  if (!Array.isArray(x) || !x.every((k) => typeof k === "string" && TRANSITION_KEYS.has(k))) return null;
  return TRANSITIONS.map((t) => t.key).filter((k) => (x as string[]).includes(k));
}
const BEHAVIOR_KEYS = new Set<string>(BEHAVIORS.map((b) => b.key));
export function validBehaviors(x: unknown): Record<string, number> | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const e = Object.entries(x as Record<string, unknown>);
  if (!e.length || !e.every(([k, v]) => BEHAVIOR_KEYS.has(k) && Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5)) return null;
  return Object.fromEntries(BEHAVIORS.filter((b) => b.key in (x as object)).map((b) => [b.key, (x as Record<string, number>)[b.key]!]));
}
export function validPart(part: Part, data: unknown): unknown | null {
  switch (part) {
    case "weekday_ring": case "travel_ring": return validRing(data);
    case "energy": return validEnergy(data);
    case "transitions": return validTransitions(data);
    case "behaviors": return validBehaviors(data);
  }
}

/** Tools sweep: one per line or comma. 2 to 60 characters, no repeats, at most 10. */
export function cleanTools(x: unknown): string[] {
  const raw = Array.isArray(x) ? x.filter((s): s is string => typeof s === "string").join("\n") : typeof x === "string" ? x : "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\n,]/)) {
    const t = part.replace(/\s+/g, " ").trim();
    if (t.length < 2 || t.length > 60 || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
    if (out.length === 10) break;
  }
  return out;
}
export const TOOL_PURPOSE = "He started this. Named in Your days and your brain.";

/** Short lines for the coach context and the summary. Only parts he saved. */
export function brainLines(p: BrainProfile): string[] {
  const lines: string[] = [];
  if (p.transitions?.length) lines.push(`Transitions that hurt (he picked): ${p.transitions.map((k) => TRANSITIONS.find((t) => t.key === k)!.label.toLowerCase()).join(", ")}.`);
  if (p.behaviors) {
    const strong = BEHAVIORS.filter((b) => (p.behaviors![b.key] ?? 0) >= 4).map((b) => `${b.label.replace(/"/g, "").toLowerCase()} ${p.behaviors![b.key]}/5`);
    if (strong.length) lines.push(`ADHD patterns he rates 4 or 5 of 5: ${strong.join(", ")}.`);
  }
  if (p.energy) { const e = energyLine(p.energy); if (e) lines.push(`Energy across the day (he drew it): ${e}`); }
  if (p.weekday_ring) lines.push(`Typical weekday: ${ringArcs(p.weekday_ring).map(arcLine).join("; ")}.`);
  if (p.travel_ring) lines.push(`Travel day: ${ringArcs(p.travel_ring).map(arcLine).join("; ")}.`);
  return lines;
}
