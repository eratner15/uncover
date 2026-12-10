// Breath timing for the calm layer (MASTER_PROMPT.md section 9.1). Pure logic, no DOM, no clock.
// Phase seconds come from Stillpoint content/breath.json. Cycles are set from the section 9.1 target
// duration. Callers pass elapsed milliseconds from a monotonic clock (performance.now()), so a 5.5 s
// phase lasts 5.5 s (Stillpoint's whole-second countdown ran it for 6 s).

/** Protocol ids match the calm_sessions.protocol CHECK constraint in migrations/0001_init.sql. */
export type ProtocolId = "box" | "4-7-8" | "physiological_sigh" | "coherent";

export type PhaseKind = "in" | "hold" | "out";

export interface BreathPhase {
  kind: PhaseKind;
  /** Short label inside the circle. */
  label: string;
  /** One-line cue under the circle. */
  cue: string;
  seconds: number;
  /** Circle scale at the end of this phase (SCALE_MIN to 1). Holds keep the scale they start with. */
  to: number;
}

export interface BreathProtocol {
  id: ProtocolId;
  /** Chip label. */
  name: string;
  /** Shown before the start and in the protocol list. */
  intro: string;
  /** Target length as said to Evan, for example "2 min". */
  lengthLabel: string;
  phases: readonly BreathPhase[];
  cycles: number;
}

export const SCALE_MIN = 0.55;
export const SCALE_MAX = 1;

const IN = (seconds: number, cue = "Breathe in through your nose.", to = SCALE_MAX, label = "In"): BreathPhase => ({ kind: "in", label, cue, seconds, to });
const HOLD = (seconds: number, to: number, cue = "Hold.", label = "Hold"): BreathPhase => ({ kind: "hold", label, cue, seconds, to });
const OUT = (seconds: number, cue = "Breathe out slowly.", label = "Out"): BreathPhase => ({ kind: "out", label, cue, seconds, to: SCALE_MIN });

export const PROTOCOLS: Readonly<Record<ProtocolId, BreathProtocol>> = {
  box: {
    id: "box",
    name: "Box",
    intro: "Box breath. In 4, hold 4, out 4, hold 4.",
    lengthLabel: "2 min",
    phases: [IN(4), HOLD(4, SCALE_MAX), OUT(4), HOLD(4, SCALE_MIN)],
    cycles: 8, // 128 s
  },
  "4-7-8": {
    id: "4-7-8",
    name: "4-7-8",
    intro: "In for 4. Hold for 7. Out slowly for 8.",
    lengthLabel: "1 min",
    phases: [IN(4), HOLD(7, SCALE_MAX), OUT(8, "Breathe out slowly through your mouth.")],
    cycles: 3, // 57 s
  },
  physiological_sigh: {
    id: "physiological_sigh",
    name: "Sigh",
    intro: "Two short breaths in through the nose. One long breath out.",
    lengthLabel: "2 min",
    phases: [IN(2, "Breathe in through your nose.", 0.85), IN(1, "Breathe in a little more.", SCALE_MAX, "In again"), OUT(6, "Long breath out through your mouth.", "Long out")],
    cycles: 13, // 117 s
  },
  coherent: {
    id: "coherent",
    name: "Coherent",
    intro: "In for 5.5 seconds. Out for 5.5 seconds.",
    lengthLabel: "5 min",
    phases: [IN(5.5), OUT(5.5)],
    cycles: 27, // 297 s
  },
};

/** Chip order on the breathe screen (matches the prototype). */
export const PROTOCOL_ORDER: readonly ProtocolId[] = ["box", "4-7-8", "physiological_sigh", "coherent"];

const ALIASES: Record<string, ProtocolId> = {
  box: "box",
  "4-7-8": "4-7-8",
  "478": "4-7-8",
  c478: "4-7-8",
  physiological_sigh: "physiological_sigh",
  "phys-sigh": "physiological_sigh",
  sigh: "physiological_sigh",
  coherent: "coherent",
};

/** Resolve a protocol by id or a common alias (Stillpoint and prototype names). Returns null if unknown. */
export function resolveProtocol(name: string): BreathProtocol | null {
  const id = ALIASES[name.trim().toLowerCase()];
  return id ? PROTOCOLS[id] : null;
}

export function cycleSeconds(p: BreathProtocol): number {
  return p.phases.reduce((s, ph) => s + ph.seconds, 0);
}

export function totalSeconds(p: BreathProtocol): number {
  return cycleSeconds(p) * p.cycles;
}

export interface BreathState {
  done: boolean;
  /** 1-based cycle number, capped at p.cycles. */
  cycle: number;
  cycles: number;
  phaseIndex: number;
  phase: BreathPhase;
  /** Seconds into the current phase. */
  phaseElapsed: number;
  /** Seconds left in the current phase. */
  phaseRemaining: number;
  /** Whole seconds to show in the countdown (ceil, never 0 while a phase runs). */
  countdown: number;
  /** Circle scale now, eased between phase targets. */
  scale: number;
  /** 0 to 1 over the whole protocol. */
  progress: number;
}

/** Ease in-out (sine). */
export function ease(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 0.5 - Math.cos(Math.PI * c) / 2;
}

/** Scale at the start of phase i (the end scale of the phase before it, wrapping across cycles). */
function startScale(p: BreathProtocol, i: number): number {
  const prev = p.phases[(i - 1 + p.phases.length) % p.phases.length]!;
  return prev.to;
}

/**
 * Breath state at `elapsedMs` since the start. Uses millisecond math on the whole protocol,
 * so phase boundaries do not drift over many cycles.
 */
export function stateAt(p: BreathProtocol, elapsedMs: number): BreathState {
  const cycleMs = cycleSeconds(p) * 1000;
  const totalMs = cycleMs * p.cycles;
  const t = Math.max(0, elapsedMs);
  if (t >= totalMs) {
    const last = p.phases[p.phases.length - 1]!;
    return {
      done: true, cycle: p.cycles, cycles: p.cycles, phaseIndex: p.phases.length - 1, phase: last,
      phaseElapsed: last.seconds, phaseRemaining: 0, countdown: 0, scale: last.to, progress: 1,
    };
  }
  const cycleIdx = Math.floor(t / cycleMs);
  let inCycle = t - cycleIdx * cycleMs;
  let i = 0;
  for (; i < p.phases.length - 1; i++) {
    const ms = p.phases[i]!.seconds * 1000;
    if (inCycle < ms) break;
    inCycle -= ms;
  }
  const phase = p.phases[i]!;
  const phaseMs = phase.seconds * 1000;
  const from = cycleIdx === 0 && i === 0 ? SCALE_MIN : startScale(p, i);
  const scale = from + (phase.to - from) * ease(inCycle / phaseMs);
  const remaining = (phaseMs - inCycle) / 1000;
  return {
    done: false,
    cycle: cycleIdx + 1,
    cycles: p.cycles,
    phaseIndex: i,
    phase,
    phaseElapsed: inCycle / 1000,
    phaseRemaining: remaining,
    countdown: Math.max(1, Math.ceil(remaining - 1e-9)),
    scale,
    progress: t / totalMs,
  };
}

/** Mood scale for calm_sessions (mood before and after). Stored encrypted as the number string. */
export const MOODS = [
  { value: 1, label: "Very low" },
  { value: 2, label: "Low" },
  { value: 3, label: "Okay" },
  { value: 4, label: "Good" },
  { value: 5, label: "Very good" },
] as const;

export type Mood = 1 | 2 | 3 | 4 | 5;

export function isMood(v: unknown): v is Mood {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;
}

/** Triggers match the calm_sessions.trigger CHECK constraint (migration 0038 added evening and hard_thread). */
export const TRIGGERS = ["manual", "transition", "rsd", "low_mood", "travel", "evening", "hard_thread"] as const;
export type CalmTrigger = (typeof TRIGGERS)[number];

export function isTrigger(v: unknown): v is CalmTrigger {
  return typeof v === "string" && (TRIGGERS as readonly string[]).includes(v);
}

export function isProtocolId(v: unknown): v is ProtocolId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(PROTOCOLS, v);
}
