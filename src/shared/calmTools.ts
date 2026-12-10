// Calm layer v2 (MASTER_PROMPT.md section 9.1): grounding 5-4-3-2-1, guided meditations, protocol cards and 5 Whys.
// Pure data and logic, no DOM, no clock. The meditation cue format is Stillpoint's content/meditations.json
// ({ totalSec, cues: [{ atSec, text }] }) with new, non-golf copy in Simplified Technical English.
import { PROTOCOLS, TRIGGERS, isProtocolId, type ProtocolId } from "./breath";

// ---------------------------------------------------------------- kinds stored in calm_sessions.protocol

export type CalmKind = ProtocolId | "grounding_54321" | "meditation" | "card";
export const CALM_KINDS: readonly CalmKind[] = ["box", "4-7-8", "physiological_sigh", "coherent", "grounding_54321", "meditation", "card"];

export function isCalmKind(v: unknown): v is CalmKind {
  return typeof v === "string" && (CALM_KINDS as readonly string[]).includes(v);
}

/** Triggers match the calm_sessions.trigger CHECK constraint (migration 0038). */
export const CALM_TRIGGERS = TRIGGERS;
export type CalmTriggerV2 = (typeof CALM_TRIGGERS)[number];

export function isCalmTrigger(v: unknown): v is CalmTriggerV2 {
  return typeof v === "string" && (CALM_TRIGGERS as readonly string[]).includes(v);
}

// ---------------------------------------------------------------- guided meditations

export type MeditationId = "reset_90" | "settle_3" | "wind_down_5";

export interface MeditationCue {
  atSec: number;
  text: string;
}

export interface Meditation {
  id: MeditationId;
  name: string;
  lengthLabel: string;
  intro: string;
  totalSec: number;
  /** Pace of the circle: seconds in, seconds out. A longer out breath calms. */
  inSec: number;
  outSec: number;
  cues: readonly MeditationCue[];
}

export const MEDITATIONS: Readonly<Record<MeditationId, Meditation>> = {
  reset_90: {
    id: "reset_90",
    name: "90 s reset",
    lengthLabel: "90 s",
    intro: "A short reset before you go back in. Follow the circle and the words.",
    totalSec: 90,
    inSec: 4,
    outSec: 6,
    cues: [
      { atSec: 0, text: "Sit or stand still. Let your shoulders drop." },
      { atSec: 10, text: "Breathe in as the circle grows. Breathe out as it gets small." },
      { atSec: 25, text: "Feel your feet on the floor." },
      { atSec: 40, text: "Make the out breath a little longer than the in breath." },
      { atSec: 55, text: "Notice one sound near you. Then one sound far away." },
      { atSec: 70, text: "Pick the one thing you will do next." },
      { atSec: 83, text: "One more slow breath. Then begin." },
    ],
  },
  settle_3: {
    id: "settle_3",
    name: "3 min settle",
    lengthLabel: "3 min",
    intro: "Three minutes to let your body slow down. Nothing to fix. Only notice.",
    totalSec: 180,
    inSec: 4,
    outSec: 6,
    cues: [
      { atSec: 0, text: "Find a position you can hold for three minutes." },
      { atSec: 12, text: "Close your eyes, or look at one spot." },
      { atSec: 25, text: "Breathe with the circle. In as it grows. Out as it gets small." },
      { atSec: 45, text: "Feel where your body touches the chair or the floor." },
      { atSec: 65, text: "Let your jaw go soft. Let your hands rest." },
      { atSec: 85, text: "A thought will come. That is fine. Notice it and come back to the breath." },
      { atSec: 110, text: "Feel the air go in cool and come out warm." },
      { atSec: 135, text: "Make each out breath a little slower." },
      { atSec: 155, text: "Notice how you feel now. You do not need to change it." },
      { atSec: 172, text: "Open your eyes when you are ready." },
    ],
  },
  wind_down_5: {
    id: "wind_down_5",
    name: "5 min wind-down",
    lengthLabel: "5 min",
    intro: "Five minutes to close the day. The day is done. You can put it down.",
    totalSec: 300,
    inSec: 5,
    outSec: 7,
    cues: [
      { atSec: 0, text: "Get comfortable. Lie down if you can." },
      { atSec: 15, text: "Breathe in as the circle grows. Breathe out slowly as it gets small." },
      { atSec: 35, text: "The day is over. Nothing more needs to happen tonight." },
      { atSec: 60, text: "Relax your forehead and your eyes." },
      { atSec: 85, text: "Relax your jaw, your neck and your shoulders." },
      { atSec: 110, text: "Relax your chest and your belly. Let the breath move on its own." },
      { atSec: 140, text: "Relax your hands, your legs and your feet." },
      { atSec: 170, text: "If a task comes to mind, tell it: tomorrow." },
      { atSec: 200, text: "Think of one good moment from today. Stay with it for a few breaths." },
      { atSec: 235, text: "Let each out breath be slow and long." },
      { atSec: 265, text: "You did enough today." },
      { atSec: 288, text: "Rest now." },
    ],
  },
};

export const MEDITATION_ORDER: readonly MeditationId[] = ["reset_90", "settle_3", "wind_down_5"];

export function isMeditationId(v: unknown): v is MeditationId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(MEDITATIONS, v);
}

export interface MeditationState {
  done: boolean;
  cueIndex: number;
  text: string;
  /** 0 to 1 over the whole meditation. */
  progress: number;
  /** Whole seconds left (ceil). */
  remaining: number;
  /** "in" or "out" for the circle, and the scale (0.55 to 1). */
  breath: "in" | "out";
  scale: number;
}

/** State at `elapsedMs` since the start. Monotonic, no drift: each value comes from the elapsed time only. */
export function meditationAt(m: Meditation, elapsedMs: number): MeditationState {
  const t = Math.max(0, elapsedMs) / 1000;
  const done = t >= m.totalSec;
  let cueIndex = 0;
  for (let i = 0; i < m.cues.length; i++) if (m.cues[i]!.atSec <= t) cueIndex = i;
  const cycle = m.inSec + m.outSec;
  const inCycle = t % cycle;
  const breath = inCycle < m.inSec ? "in" : "out";
  const f = breath === "in" ? inCycle / m.inSec : (inCycle - m.inSec) / m.outSec;
  const e = 0.5 - Math.cos(Math.PI * Math.min(1, f)) / 2;
  const scale = breath === "in" ? 0.55 + 0.45 * e : 1 - 0.45 * e;
  return {
    done,
    cueIndex: done ? m.cues.length - 1 : cueIndex,
    text: done ? "Finished." : m.cues[cueIndex]!.text,
    progress: Math.min(1, t / m.totalSec),
    remaining: done ? 0 : Math.max(1, Math.ceil(m.totalSec - t - 1e-9)),
    breath,
    scale: done ? 0.55 : scale,
  };
}

/** Resolve a meditation by id or a short alias used in URLs (reset, settle, winddown). */
export function resolveMeditation(name: string): Meditation | null {
  const k = name.trim().toLowerCase().replace(/[-\s]/g, "_");
  const alias: Record<string, MeditationId> = {
    reset: "reset_90", reset_90: "reset_90", "90": "reset_90",
    settle: "settle_3", settle_3: "settle_3",
    wind_down: "wind_down_5", winddown: "wind_down_5", wind_down_5: "wind_down_5",
  };
  const id = alias[k];
  return id ? MEDITATIONS[id] : null;
}

// ---------------------------------------------------------------- grounding 5-4-3-2-1

export interface GroundingStep {
  count: number;
  sense: string;
  prompt: string;
  hint: string;
}

/** Stillpoint "Sensory Reset": See 5, Touch 4, Hear 3, Smell 2, Taste 1. Evan names them in his head; nothing is typed. */
export const GROUNDING: readonly GroundingStep[] = [
  { count: 5, sense: "See", prompt: "Find 5 things you can see.", hint: "Say each one in your head. Tap once for each." },
  { count: 4, sense: "Touch", prompt: "Find 4 things you can touch.", hint: "Feel the texture. Tap once for each." },
  { count: 3, sense: "Hear", prompt: "Find 3 things you can hear.", hint: "Near or far. Tap once for each." },
  { count: 2, sense: "Smell", prompt: "Find 2 things you can smell.", hint: "If you smell nothing, name a smell you like. Tap once for each." },
  { count: 1, sense: "Taste", prompt: "Find 1 thing you can taste.", hint: "Or take a sip of water. Tap once." },
];

export const GROUNDING_TOTAL = GROUNDING.reduce((s, g) => s + g.count, 0); // 15

// ---------------------------------------------------------------- protocol cards and 5 Whys

export type CardId = "decision_pause" | "energy_audit" | "body_scan" | "five_whys";

export interface CalmCard {
  id: CardId;
  name: string;
  lengthLabel: string;
  /** One line on the card list: when to use it. */
  when: string;
}

export const CARDS: Readonly<Record<CardId, CalmCard>> = {
  decision_pause: { id: "decision_pause", name: "Decision Pause", lengthLabel: "1 min", when: "You feel pulled to act right now." },
  energy_audit: { id: "energy_audit", name: "Energy Audit", lengthLabel: "1 min", when: "You feel flat and do not know why." },
  body_scan: { id: "body_scan", name: "Body Scan", lengthLabel: "1 min", when: "Your body feels tight or wired." },
  five_whys: { id: "five_whys", name: "5 Whys", lengthLabel: "3 min", when: "The same feeling keeps coming back." },
};

export const CARD_ORDER: readonly CardId[] = ["decision_pause", "energy_audit", "body_scan", "five_whys"];

export function isCardId(v: unknown): v is CardId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(CARDS, v);
}

/** Decision Pause (Stillpoint): Notice, Name, Choose. */
export const PAUSE_FEELINGS = ["Angry", "Anxious", "Hurt", "Rushed", "Excited", "Tired"] as const;
export const PAUSE_CHOICES = [
  { key: "wait", label: "Wait 10 minutes", short: "wait 10 minutes", line: "Set a 10 minute timer. Decide when it ends." },
  { key: "ask", label: "Ask one question first", short: "ask one question first", line: "Find the one fact you are missing. Then decide." },
  { key: "small", label: "Do the smallest safe step", short: "the smallest safe step", line: "Do one small step you can undo. Leave the big call for later." },
  { key: "act", label: "Act now. It is clear.", short: "act now", line: "Good. You paused first, so it is a choice, not a reaction." },
  { key: "drop", label: "Let it go", short: "let it go", line: "Not every pull needs an answer." },
] as const;

/** Energy Audit (Stillpoint): areas rated 1 to 5. The lowest area gets one small action. Nothing is stored. */
export const ENERGY_AREAS = [
  { key: "mind", label: "Mind", low: "Write down what is on your mind in one line. Then breathe 4-7-8 for 1 minute." },
  { key: "body", label: "Body", low: "Drink a glass of water and walk for 2 minutes." },
  { key: "heart", label: "Heart", low: "Ground yourself with 5-4-3-2-1. Be kind to yourself for the next hour." },
  { key: "people", label: "People", low: "Think of one person you like. Plan when you will see or call them." },
] as const;
export type EnergyArea = (typeof ENERGY_AREAS)[number]["key"];

/** The area with the lowest level (first in order on a tie), or null when nothing is low (all 4 or more). */
export function lowestEnergy(levels: Partial<Record<EnergyArea, number>>): (typeof ENERGY_AREAS)[number] | null {
  let best: (typeof ENERGY_AREAS)[number] | null = null;
  let bestV = 6;
  for (const a of ENERGY_AREAS) {
    const v = levels[a.key];
    if (typeof v === "number" && v < bestV) {
      best = a;
      bestV = v;
    }
  }
  return best && bestV <= 3 ? best : null;
}

/** Body Scan Express (Stillpoint): 8 zones, one tap each. */
export const BODY_ZONES = [
  { zone: "Forehead and eyes", cue: "Notice your forehead and eyes. Let them go soft." },
  { zone: "Jaw", cue: "Unclench your jaw. Let your teeth part a little." },
  { zone: "Neck and shoulders", cue: "Drop your shoulders away from your ears." },
  { zone: "Chest", cue: "Let your chest move with the breath. Do not force it." },
  { zone: "Belly", cue: "Let your belly go soft. It can move out when you breathe in." },
  { zone: "Hands", cue: "Open your hands. Let your fingers rest." },
  { zone: "Back", cue: "Feel your back against the chair or the floor." },
  { zone: "Legs and feet", cue: "Feel your feet on the floor. Let your legs be heavy." },
] as const;

/** 5 Whys: the question for each round. Round 0 is the start. Nothing he types leaves the phone. */
export const WHYS_MAX = 5;
export function whyPrompt(round: number, previous: string): string {
  if (round === 0) return "What is bothering you? One line.";
  const p = previous.trim().replace(/[.!?]+$/, "");
  const short = p.length > 80 ? p.slice(0, 77).trimEnd() + "..." : p;
  return `Why does "${short}" matter to you?`;
}

// ---------------------------------------------------------------- smart triggers (section 9.2)

/** Section 9.2.6: a thread is "hard" before a work block when the detector or Evan stalled it, or he rated it Stuck. */
export function isHardThread(t: { status?: string | null; rating?: string | null }): boolean {
  return t.status === "stalled" || t.rating === "stuck";
}

// ---------------------------------------------------------------- labels and what helps most

export function calmLabel(protocol: string, variant: string | null | undefined): string {
  if (isProtocolId(protocol)) return PROTOCOLS[protocol].name === "Sigh" ? "Physiological sigh" : `${PROTOCOLS[protocol].name} breath`;
  if (protocol === "grounding_54321") return "Grounding 5-4-3-2-1";
  if (protocol === "meditation" && isMeditationId(variant)) return MEDITATIONS[variant].name;
  if (protocol === "card" && isCardId(variant)) return CARDS[variant].name;
  return protocol === "meditation" ? "Meditation" : protocol === "card" ? "Card" : protocol;
}

export interface CalmMoodRow {
  protocol: string;
  variant: string | null;
  /** Mood 1 to 5 before and after, already decrypted (null when not given). */
  before: number | null;
  after: number | null;
}

export interface CalmHelp {
  key: string;
  label: string;
  sessions: number;
  /** Sessions with both moods. */
  rated: number;
  /** Average (after minus before) over rated sessions; null when none. */
  lift: number | null;
}

/** Per protocol (and meditation or card): sessions and average mood lift. Sorted by lift, then sessions. */
export function calmHelps(rows: readonly CalmMoodRow[]): CalmHelp[] {
  const by = new Map<string, { label: string; sessions: number; rated: number; sum: number }>();
  for (const r of rows) {
    const key = r.variant ? `${r.protocol}:${r.variant}` : r.protocol;
    const g = by.get(key) ?? { label: calmLabel(r.protocol, r.variant), sessions: 0, rated: 0, sum: 0 };
    g.sessions++;
    if (typeof r.before === "number" && typeof r.after === "number" && Number.isFinite(r.before) && Number.isFinite(r.after)) {
      g.rated++;
      g.sum += r.after - r.before;
    }
    by.set(key, g);
  }
  return [...by.entries()]
    .map(([key, g]) => ({ key, label: g.label, sessions: g.sessions, rated: g.rated, lift: g.rated ? Math.round((g.sum / g.rated) * 10) / 10 : null }))
    .sort((a, b) => (b.lift ?? -99) - (a.lift ?? -99) || b.sessions - a.sessions || a.label.localeCompare(b.label));
}

/** Minimum rated sessions before a protocol can be named as the one that helps most. */
export const HELPS_MIN_RATED = 2;

/** One plain line for the weekly review, or null when there is not enough data to say. */
export function calmHelpsLine(helps: readonly CalmHelp[]): string | null {
  const rated = helps.filter((h) => h.rated >= HELPS_MIN_RATED && h.lift !== null);
  if (!rated.length) return null;
  const top = rated[0]!;
  const n = `${top.rated} rated ${top.rated === 1 ? "session" : "sessions"}`;
  if (top.lift! <= 0) return `No calm tool lifted your mood on average yet (${n} for ${top.label}). A rest or a walk may help more.`;
  const lift = top.lift!.toFixed(1).replace(/\.0$/, "");
  const second = rated[1];
  const more = second && second.lift! > 0 ? ` Next: ${second.label}.` : "";
  return `${top.label} helps you most: mood up ${lift} on average over ${n}.${more}`;
}
