// Home v1 rules (MASTER_PROMPT.md sections 1A, 1B, 8.2). Pure logic, no I/O, shared by the Worker and tests.

export interface HomeThread {
  id: number;
  name: string;
  status: string;
  sweep_rating: string | null;
  rank_position: number | null;
  next_step: string | null;
  /** Focus v1: 1 to 3 when Evan picked this thread as a focus thread. Focus threads come first. */
  focus_slot?: number | null;
}

export interface TopItem {
  text: string;
  done: boolean;
}

export const IDEA_COOLING_HOURS = 72;
export const MAX_CAPTURE_CHARS = 2000;
export const FROZEN_OPTIONS = 4;
export const FOCUS_SECONDS = 120;
export const FROZEN_BREATH_SECONDS = 90;

const OPEN = new Set(["active", "stalled"]);
const CLOSED = new Set(["killed", "done", "parked"]);

/**
 * Evan's real active threads, best first: rank from First Uncover, then active before stalled.
 * Before the sweep sets a status, alive and stuck ratings count as active.
 */
export function activeThreads<T extends HomeThread>(threads: T[]): T[] {
  let list = threads.filter((t) => OPEN.has(t.status));
  if (!list.length) list = threads.filter((t) => !CLOSED.has(t.status) && (t.sweep_rating === "alive" || t.sweep_rating === "stuck"));
  // Focus threads always count, in slot order, even when their status is parked or unknown.
  const focus = threads.filter((t) => t.focus_slot != null && t.status !== "killed" && t.status !== "done");
  list = [...focus, ...list.filter((t) => t.focus_slot == null)];
  const weight = (t: HomeThread) => (t.status === "active" || t.sweep_rating === "alive" ? 0 : 1);
  return [...list].sort(
    (a, b) =>
      (a.focus_slot ?? 1e9) - (b.focus_slot ?? 1e9) ||
      (a.rank_position ?? 1e9) - (b.rank_position ?? 1e9) || weight(a) - weight(b) || a.id - b.id,
  );
}

/** Top three when Evan has not set them today: the next step of each of his top three threads. */
export function deriveTopThree(active: HomeThread[]): string[] {
  return active.slice(0, 3).map((t) => (t.next_step ? `${t.name}: ${t.next_step}` : t.name));
}

/** Parse checkins.top_three and checkins.done (JSON). Accepts strings or {text} objects. Bad JSON gives []. */
export function parseTopThree(topJson: string | null, doneJson: string | null): TopItem[] {
  const safe = (s: string | null): unknown => {
    try {
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  };
  const top = safe(topJson);
  const done = safe(doneJson);
  if (!Array.isArray(top)) return [];
  return top
    .map((x, i) => ({
      text: typeof x === "string" ? x : x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? (x as { text: string }).text : "",
      done: Array.isArray(done) ? done[i] === true : false,
    }))
    .filter((x) => x.text.trim() !== "")
    .slice(0, 3);
}

export interface OutcomeCounts {
  on_time_exits: number;
  threads_closed: number;
  wins: number;
  first_steps: number;
  /** Full focus sessions that ended done or moved (E13). Optional so older callers still type-check. */
  focus_sessions?: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * One line of real outcomes for the week. Only counts above zero, so a quiet week shows nothing,
 * never a zero to feel bad about. No streaks, points or badges (section 1A).
 */
export function outcomeLine(c: OutcomeCounts): string | null {
  const parts = [
    c.on_time_exits > 0 ? plural(c.on_time_exits, "on-time exit", "on-time exits") : null,
    c.threads_closed > 0 ? plural(c.threads_closed, "thread closed", "threads closed") : null,
    c.first_steps > 0 ? plural(c.first_steps, "first step taken", "first steps taken") : null,
    (c.focus_sessions ?? 0) > 0 ? plural(c.focus_sessions ?? 0, "focus session", "focus sessions") : null,
    c.wins > 0 ? plural(c.wins, "win", "wins") : null,
  ].filter(Boolean);
  return parts.length ? `This week: ${parts.join(". ")}.` : null;
}

/** Confirmation after a capture. Short, thanks him, sends him back to his current thread. */
export function captureMessage(backTo: string | null): string {
  return backTo
    ? `Captured. It waits in your idea inbox for ${IDEA_COOLING_HOURS} hours. Back to ${backTo}.`
    : `Captured. It waits in your idea inbox for ${IDEA_COOLING_HOURS} hours. Back to what you were doing.`;
}

export function coolingUntil(now: Date): string {
  return new Date(now.getTime() + IDEA_COOLING_HOURS * 3_600_000).toISOString();
}

/**
 * Clean the coach's reply into one short step: first real line, no list marks, quotes or labels,
 * no em or en dashes (house style), at most 200 characters. Empty when nothing usable is left.
 */
export function cleanStep(raw: string): string {
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l !== "") ?? "";
  let s = line
    .replace(/^([-*•]|\d+[.)])\s+/, "")
    .replace(/^(\*\*)?(first\s+)?step\s*:\s*(\*\*)?\s*/i, "")
    .replace(/\*\*/g, "")
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .replace(/\s*[—–]\s*/g, ", ")
    .trim();
  if (s.length > 200) s = `${s.slice(0, 197).replace(/\s+\S*$/, "")}...`;
  return s;
}

/** A 2-minute first step without the coach (no API key, budget stop or an error). Never empty. */
export function fallbackStep(t: { name: string; next_step: string | null } | null): string {
  if (t?.next_step) return `Do only the first small part of this: ${t.next_step}`;
  if (t) return `Open your notes for ${t.name} and write one line: what is the very next thing to do?`;
  return "Write one line on paper: the very next thing to do. Nothing more.";
}

/** Focus timer state from a monotonic clock. Counts down to 0, then stays at 0 (Evan may keep going). */
export function focusState(elapsedMs: number, totalSeconds = FOCUS_SECONDS): { remaining: number; label: string; progress: number; over: boolean } {
  const elapsed = Math.max(0, elapsedMs) / 1000;
  const remaining = Math.max(0, Math.ceil(totalSeconds - elapsed));
  const m = Math.floor(remaining / 60);
  const s = remaining % 60;
  return { remaining, label: `${m}:${String(s).padStart(2, "0")}`, progress: Math.min(1, elapsed / totalSeconds), over: elapsed >= totalSeconds };
}

/** "Good morning" by local hour. */
export function partOfDay(hour: number): "morning" | "afternoon" | "evening" {
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

// ---- Energy and time on Home (M6 item 7; uploaded master prompt v1 phase B) ----------------------
export const ENERGY = ["low", "medium", "high"] as const;
export type Energy = (typeof ENERGY)[number];
export const MINUTES = [15, 30, 60, 120] as const;
export interface NowState { energy: Energy | null; minutes: number | null }
export const isEnergy = (v: unknown): v is Energy => typeof v === "string" && (ENERGY as readonly string[]).includes(v);
export const isMinutes = (v: unknown): v is number => typeof v === "number" && (MINUTES as readonly number[]).includes(v);

/**
 * The one thing for right now, from the top 3 active threads (focus first).
 *  - Nothing tapped, medium energy, or high energy with 30 minutes or more: the top thread.
 *  - Low energy: the thread he moved most recently (easiest to pick up again).
 *  - 15 minutes: a thread that already has a next step (no time to find one), else the top thread.
 * Returns the thread and a plain "why" line when the pick moved off the top thread.
 */
export function pickOneThing<T extends HomeThread & { last_activity_at?: string | null; domain?: string }>(active: T[], s: NowState | null, split: SplitState | null = null): { thread: T | null; why: string | null } {
  const top = active.slice(0, 3);
  const first = top[0] ?? null;
  if (!first) return { thread: first, why: null };
  if (!s) return splitPick(top, first, split);
  if (s.energy === "low") {
    const recent = [...top].sort((a, b) => (b.last_activity_at ?? "").localeCompare(a.last_activity_at ?? ""))[0]!;
    if (recent.last_activity_at && recent.id !== first.id) return { thread: recent, why: "Low energy: this is the thread you moved last, so it is the easiest to pick up." };
  }
  if (s.minutes === 15) {
    const ready = top.find((t) => t.next_step);
    if (ready && ready.id !== first.id) return { thread: ready, why: "15 minutes: this one already has a next step, so you can start now." };
  }
  return splitPick(top, first, split);
}

// ---- The 60 / 25 / 15 time split in the pick (Evan, 2026-12-11) ----------------------------------
/** Focus minutes in the last 7 days, as percent per target area (shared/review.ts `allocation`). */
export interface SplitState { total: number; rows: Array<{ domain: string; pct: number; target: number }> }
/** The split counts only after this many focus minutes in the last 7 days. Less is noise. */
export const SPLIT_MIN_MINUTES = 60;
/** An area must be this many points under its target before the pick moves for it. */
export const SPLIT_GAP = 15;

/**
 * After the energy and time rules: if one area is well under its share this week (LCS 60, Cafecito 25,
 * Joy+Revenue 15), and one of the top 3 threads is in that area, that thread comes first. Never outside the top 3.
 */
function splitPick<T extends HomeThread & { domain?: string }>(top: T[], first: T, split: SplitState | null): { thread: T; why: string | null } {
  if (!split || split.total < SPLIT_MIN_MINUTES) return { thread: first, why: null };
  const behind = split.rows.map((r) => ({ ...r, gap: r.target - r.pct })).filter((r) => r.gap >= SPLIT_GAP).sort((a, b) => b.gap - a.gap);
  for (const r of behind) {
    if (first.domain === r.domain) return { thread: first, why: null };
    const t = top.find((x) => x.domain === r.domain);
    if (t) return { thread: t, why: `Time split: ${r.domain} has ${r.pct}% of your focus time this week. The target is ${r.target}%.` };
  }
  return { thread: first, why: null };
}
