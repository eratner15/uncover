// Morning launch (MASTER_PROMPT.md section 10.1, M2 item 1). Pure logic, shared by the Worker and tests.
// 60 seconds: three taps (energy, sleep, mood), a pre-filled top three he confirms or edits,
// the first physical step for task one, then start the first focus session.

export const MORNING_SECONDS_GOAL = 60;
export const WORKDAY = { start: "08:00:00", end: "19:00:00" } as const;
export const MIN_FREE_MINUTES = 30;

/** Sleep is one tap. Each choice stores a representative number of hours. */
export const SLEEP = [
  { key: "lt5", label: "Under 5 h", hours: 4.5 },
  { key: "5to6", label: "5 to 6 h", hours: 5.5 },
  { key: "6to7", label: "6 to 7 h", hours: 6.5 },
  { key: "7to8", label: "7 to 8 h", hours: 7.5 },
  { key: "8plus", label: "8 h or more", hours: 8.5 },
] as const;

export const ENERGY = ["Empty", "Low", "Okay", "Good", "Full"] as const; // 1..5
export const MOOD = ["Very low", "Low", "Okay", "Good", "Very good"] as const; // 1..5

export interface Busy { start: string; end: string; allDay: boolean; busy: boolean }
export interface Block { start: string; end: string; minutes: number }

const ms = (iso: string) => Date.parse(iso);

/** Free blocks of at least `min` minutes between `from` and `to`, around busy timed events. */
export function freeBlocks(events: Busy[], from: Date, to: Date, min = MIN_FREE_MINUTES): Block[] {
  const busy = events
    .filter((e) => e.busy && !e.allDay)
    .map((e) => [Math.max(ms(e.start), from.getTime()), Math.min(ms(e.end), to.getTime())] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const out: Block[] = [];
  let cursor = from.getTime();
  for (const [s, e] of [...busy, [to.getTime(), to.getTime()] as const]) {
    if (s - cursor >= min * 60000) out.push({ start: new Date(cursor).toISOString(), end: new Date(s).toISOString(), minutes: Math.round((s - cursor) / 60000) });
    cursor = Math.max(cursor, e);
  }
  return out;
}

/** Minutes of busy timed events (overlaps counted once). */
export function meetingMinutes(events: Busy[]): number {
  const spans = events.filter((e) => e.busy && !e.allDay).map((e) => [ms(e.start), ms(e.end)] as const).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let end = -Infinity;
  for (const [s, e] of spans) {
    if (e <= end) continue;
    total += e - Math.max(s, end);
    end = e;
  }
  return Math.round(total / 60000);
}

export function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

/** One plain line about the day. No judgment, just the shape. */
export function dayLine(meetings: number, busyMinutes: number, longest: Block | null, fmt: (iso: string) => string): string {
  const parts = [meetings === 0 ? "No meetings today." : `${meetings} meeting${meetings > 1 ? "s" : ""}, ${hm(busyMinutes)}.`];
  if (longest) parts.push(`Longest free block: ${fmt(longest.start)} to ${fmt(longest.end)}.`);
  else if (meetings > 0) parts.push("No free block of 30 minutes. Keep the top three small.");
  return parts.join(" ");
}

export interface FocusLike { name: string; next_step: string | null }

/**
 * Pre-filled top three: yesterday's "tomorrow first step" first, then the next step of each focus
 * thread in slot order. Duplicates and empties are dropped. Never more than 3.
 */
export function prefillTopThree(yesterdayFirstStep: string | null, focus: FocusLike[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (t: string | null | undefined) => {
    const v = (t ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
    const k = v.toLowerCase();
    if (v && !seen.has(k) && out.length < 3) {
      seen.add(k);
      out.push(v);
    }
  };
  add(yesterdayFirstStep);
  for (const f of focus) add(f.next_step ? `${f.name}: ${f.next_step}` : null);
  for (const f of focus) add(f.next_step ? null : `${f.name}: pick the next step`);
  return out;
}

/** First physical step for task one: the smallest visible action, in 2 minutes or less. */
/** The focus thread that task one names, so "Start focus" opens the same work the first step is for.
 *  A task names a thread when it starts with the thread name or holds it as a whole phrase. The longest name wins.
 *  No match gives the first focus thread (the default plan). */
export function threadForTask<T extends { name: string }>(task: string, focus: T[]): T | null {
  const norm = (x: string) => ` ${x.toLowerCase().replace(/[:,.;!?()"]/g, " ").replace(/\s+/g, " ").trim()} `;
  const t = norm(task);
  let best: T | null = null;
  for (const f of focus) {
    const n = norm(f.name);
    if (n.trim().length < 2) continue;
    if (t.includes(n) && (!best || f.name.length > best.name.length)) best = f;
  }
  return best ?? focus[0] ?? null;
}

export function firstPhysicalStep(task: string): string {
  const t = task.replace(/^[^:]{1,60}:\s*/, "").trim();
  if (!t) return "Open the file or note for it. Read the last line you wrote.";
  if (/^(email|send|reply|write to|message|text|call)\b/i.test(t)) return `Open a blank draft and type one line: ${t}.`;
  if (/^(read|review|check|look)\b/i.test(t)) return `Open it and read the first paragraph only.`;
  if (/^(write|draft|outline|list)\b/i.test(t)) return `Open a blank page and write the first sentence, badly.`;
  return `Open what you need for "${t}" and do the first 2 minutes. Set the timer.`;
}

export function sleepHours(key: unknown): number | null {
  return SLEEP.find((s) => s.key === key)?.hours ?? null;
}

export function sleepKey(hours: number | null): string | null {
  if (hours == null) return null;
  return SLEEP.reduce((best, s) => (Math.abs(s.hours - hours) < Math.abs(best.hours - hours) ? s : best)).key;
}
