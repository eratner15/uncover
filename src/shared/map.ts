// Your Map v1 rules (MASTER_PROMPT.md sections 7 Chapter 7 and 8.3, BUILD_LOOP.md M1 item 3).
// Pure logic, no I/O: constellation layout, the synthesis contract, and a plain synthesis from his answers
// for when the model is off. Every inferred line starts with "I think".

export const DOMAINS = ["LCS", "Cafecito", "Joy+Revenue", "Personal"] as const;
export const ACTIVE_SEVEN = 7;
export const SKY = 342;
export const MAX_LINE = 280;

export interface MapThread {
  id: number;
  name: string;
  domain: string;
  status: string;
  sweep_rating: string | null;
  rescued: number;
  rank_position: number | null;
  next_step: string | null;
  why_it_matters: string | null;
  definition_of_done: string | null;
  stall_reason: string | null;
  last_heard: string | null;
}

export type StarState = "active" | "stalled" | "parked" | "closed" | "unsure" | "unswept";

export interface Star {
  id: number;
  name: string;
  domain: string;
  state: StarState;
  rank: number | null;
  x: number;
  y: number;
  size: number;
  label: boolean;
}

/** Status for the map: closed threads fade, rescued dead threads count as stalled. */
export function starState(t: MapThread): StarState {
  if (t.status === "killed" || t.status === "done") return "closed";
  if (t.status === "active") return "active";
  if (t.status === "stalled") return "stalled";
  if (t.status === "parked") return "parked";
  if (!t.sweep_rating) return "unswept";
  if (t.sweep_rating === "alive") return "active";
  if (t.sweep_rating === "stuck" || (t.sweep_rating === "dead" && t.rescued)) return "stalled";
  if (t.sweep_rating === "parked") return "parked";
  if (t.sweep_rating === "dead") return "closed";
  return "unsure";
}

/** Size stands in for energy until energy is measured: the ranked top 7 are biggest, closed threads smallest. */
export function starSize(state: StarState, rank: number | null): number {
  if (state === "closed") return 5;
  if (state === "unswept") return 7;
  if (state === "parked") return 9;
  if ((state === "active" || state === "stalled") && rank !== null && rank <= ACTIVE_SEVEN) return 19 - Math.floor((rank - 1) / 3) * 2;
  if (state === "active" || state === "stalled") return 12;
  return 10;
}

/**
 * Cluster = domain. Each domain gets a quarter of the sky; stars sit on a small golden-angle spiral
 * around the quarter's center, best rank in the middle. Deterministic, so the map does not jump.
 */
export function layout(threads: MapThread[]): Star[] {
  const c = SKY / 2;
  const byDomain = new Map<string, MapThread[]>();
  for (const t of threads) {
    const d = (DOMAINS as readonly string[]).includes(t.domain) ? t.domain : "Personal";
    byDomain.set(d, [...(byDomain.get(d) ?? []), t]);
  }
  const stars: Star[] = [];
  DOMAINS.forEach((d, di) => {
    const list = (byDomain.get(d) ?? []).slice().sort((a, b) => (a.rank_position ?? 1e9) - (b.rank_position ?? 1e9) || a.id - b.id);
    const angle = -Math.PI / 4 + (di * Math.PI) / 2; // NE, SE, SW, NW
    const cx = c + 92 * Math.cos(angle - Math.PI / 2);
    const cy = c + 92 * Math.sin(angle - Math.PI / 2);
    const n = list.length;
    list.forEach((t, i) => {
      const a = i * 2.39996 + di;
      const r = n <= 1 ? 0 : 8 + 52 * Math.sqrt(i / n);
      const state = starState(t);
      const size = starSize(state, t.rank_position);
      const x = Math.max(size, Math.min(SKY - size, cx + r * Math.cos(a)));
      const y = Math.max(size, Math.min(SKY - size, cy + r * Math.sin(a)));
      stars.push({ id: t.id, name: t.name, domain: d, state, rank: t.rank_position, x: Math.round(x), y: Math.round(y), size, label: false });
    });
  });
  // Label the active 7 only, so the sky stays readable on a phone.
  const top = new Set(activeSeven(threads).map((t) => t.id));
  for (const s of stars) s.label = top.has(s.id);
  return stars;
}

/** The ranked active 7: open threads (active or stalled) in rank order. */
export function activeSeven<T extends MapThread>(threads: T[]): T[] {
  const open = threads.filter((t) => {
    const s = starState(t);
    return s === "active" || s === "stalled";
  });
  return open
    .sort((a, b) => (a.rank_position ?? 1e9) - (b.rank_position ?? 1e9) || (starState(a) === "active" ? 0 : 1) - (starState(b) === "active" ? 0 : 1) || a.id - b.id)
    .slice(0, ACTIVE_SEVEN);
}

export function counts(threads: MapThread[]): Record<StarState, number> {
  const c: Record<StarState, number> = { active: 0, stalled: 0, parked: 0, closed: 0, unsure: 0, unswept: 0 };
  for (const t of threads) c[starState(t)]++;
  return c;
}

// ---------------------------------------------------------------- synthesis contract

export interface Pattern { text: string; evidence: string }
export interface Stall { thread_id: number | null; thread: string; reason: string }
export interface Synthesis {
  patterns: Pattern[];
  stalls: Stall[];
  experiment: { text: string; measure: string };
}

/** One line, no em or en dashes, no list marks, capped. */
export function cleanLine(s: unknown, max = MAX_LINE): string {
  if (typeof s !== "string") return "";
  let t = s.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").replace(/^[-*\d.)\s]+/, "").trim();
  if (t.length > max) t = `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}.`;
  return t;
}

/** Inferred lines are guesses: they always start with "I think". */
export function iThink(s: string): string {
  const t = cleanLine(s);
  if (!t) return "";
  if (/^i think\b/i.test(t)) return `I think${t.slice(7)}`;
  return `I think ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export type Parsed = { crisis: true } | { crisis: false; synthesis: Synthesis } | null;

/**
 * Parse and clean the model reply. Needs at least one pattern and the experiment; caps 3 patterns and
 * 3 stalls; maps stall names to thread ids. Returns null when the reply does not fit the contract.
 */
export function parseSynthesis(text: string, threads: Array<{ id: number; name: string }>): Parsed {
  const j = extractJson(text) as Record<string, any> | null;
  if (!j || typeof j !== "object") return null;
  if (j.crisis === true) return { crisis: true };
  const byName = new Map(threads.map((t) => [t.name.toLowerCase(), t]));
  const patterns = (Array.isArray(j.patterns) ? j.patterns : [])
    .map((p: any) => ({ text: iThink(p?.text), evidence: cleanLine(p?.evidence) }))
    .filter((p: Pattern) => p.text)
    .slice(0, 3);
  const stalls = (Array.isArray(j.stalls) ? j.stalls : [])
    .map((s: any) => {
      const name = cleanLine(s?.thread, 80);
      const t = byName.get(name.toLowerCase());
      return { thread_id: t?.id ?? null, thread: t?.name ?? name, reason: iThink(s?.reason) };
    })
    .filter((s: Stall) => s.thread && s.reason)
    .slice(0, 3);
  const experiment = { text: iThink(j.experiment?.text), measure: cleanLine(j.experiment?.measure) };
  if (!patterns.length || !experiment.text) return null;
  return { crisis: false, synthesis: { patterns, stalls, experiment } };
}

// ---------------------------------------------------------------- plain synthesis (no model)

const BLOCKER_PATTERN: Record<string, string> = {
  "The next step is unclear": "threads stall when the next step is fuzzy, not when the work is hard",
  "I am waiting on someone": "you park momentum while you wait on other people",
  "It got boring after it stopped being new": "your energy drops once a thread stops being new",
  "I fear it is not good enough": "fear that it is not good enough keeps finished work from shipping",
  "It is too big": "threads stall when they are too big to start in one sitting",
  "No time this month": "too many open threads compete for the same hours",
};

/** His blocker, said back to him in the second person. */
const BLOCKER_CLAUSE: Record<string, string> = {
  "The next step is unclear": "the next step is unclear",
  "I am waiting on someone": "you are waiting on someone",
  "It got boring after it stopped being new": "it got boring after it stopped being new",
  "I fear it is not good enough": "you fear it is not good enough",
  "It is too big": "it is too big",
  "No time this month": "there is no time for it this month",
};

const BLOCKER_EXPERIMENT: Record<string, (t: string) => string> = {
  "The next step is unclear": (t) => `before you stop work on ${t}, write the next step as one 2-minute action. Do this for 7 days`,
  "I am waiting on someone": (t) => `each morning for 7 days, draft one follow-up for ${t}. You decide if you send it`,
  "It got boring after it stopped being new": (t) => `for 7 days, start nothing new until you finish one small piece of ${t}`,
  "I fear it is not good enough": (t) => `for 7 days, call the work on ${t} version zero and spend 25 minutes on it each day`,
  "It is too big": (t) => `cut ${t} to a version you can finish in 7 days, then do only that`,
  "No time this month": (t) => `book three 25-minute focus sessions on ${t} this week and protect them`,
};

const MEASURE: Record<string, string> = {
  "The next step is unclear": "Days you ended with a written next step.",
  "I am waiting on someone": "Drafts written.",
  "It got boring after it stopped being new": "New things started (target zero).",
  "I fear it is not good enough": "Days with 25 minutes on it.",
  "It is too big": "The small version done or not done.",
  "No time this month": "Focus sessions done out of 3.",
};

function tally<T>(xs: T[]): Array<[T, number]> {
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/**
 * A plain map from his own answers, with no model call. It is shown until the deeper read exists,
 * and whenever the model is off or over budget. Returns null before the sweep.
 */
export function simpleSynthesis(threads: MapThread[]): Synthesis | null {
  const c = counts(threads);
  const swept = threads.length - c.unswept;
  if (!swept) return null;
  const open = threads.filter((t) => ["active", "stalled"].includes(starState(t)));
  const patterns: Pattern[] = [];

  const blockers = tally(threads.map((t) => t.stall_reason).filter((b): b is string => !!b && b in BLOCKER_PATTERN));
  for (const [b, n] of blockers.slice(0, 2)) {
    const names = threads.filter((t) => t.stall_reason === b).slice(0, 3).map((t) => t.name).join(", ");
    patterns.push({ text: iThink(BLOCKER_PATTERN[b]!), evidence: `You named "${b}" on ${n} thread${n === 1 ? "" : "s"}: ${names}.` });
  }
  if (c.stalled >= c.active && c.stalled > 0) {
    patterns.push({ text: iThink("you start more than you finish. Stuck threads outnumber the ones that move"), evidence: `${c.stalled} stuck and ${c.active} alive after the sweep.` });
  } else if (open.length > ACTIVE_SEVEN) {
    patterns.push({ text: iThink(`you carry more open threads than you can move at once`), evidence: `${open.length} threads are still open. Your top 7 are below.` });
  }
  const whys = tally(threads.map((t) => t.why_it_matters).filter((w): w is string => !!w));
  if (patterns.length < 3 && whys.length) {
    const [w, n] = whys[0]!;
    patterns.push({ text: iThink(`"${w}" is what pulls you to a thread`), evidence: `You picked it on ${n} thread${n === 1 ? "" : "s"}.` });
  }
  if (patterns.length < 3 && c.closed) {
    patterns.push({ text: iThink("letting go clears room. You closed threads without losing their history"), evidence: `${c.closed} closed in the cull.` });
  }
  if (!patterns.length) {
    patterns.push({ text: iThink("the map gets sharper after you go deep on your top threads"), evidence: `${swept} of ${threads.length} threads swept so far.` });
  }

  const stalled = open.filter((t) => starState(t) === "stalled").sort((a, b) => (a.rank_position ?? 1e9) - (b.rank_position ?? 1e9) || a.id - b.id);
  const stalls: Stall[] = stalled.slice(0, 3).map((t) => ({
    thread_id: t.id,
    thread: t.name,
    reason: iThink(
      t.stall_reason
        ? `it stalls because ${BLOCKER_CLAUSE[t.stall_reason] ?? t.stall_reason.toLowerCase()}${t.rank_position ? `, and it ranks number ${t.rank_position}` : ""}`
        : t.rank_position
          ? `it costs the most because it ranks number ${t.rank_position} and still does not move`
          : "it is stuck and still takes up space in your head",
    ),
  }));

  const first = stalled[0] ?? open[0];
  const top = blockers[0]?.[0];
  const name = first?.name ?? "your number 1 thread";
  const experiment = top && BLOCKER_EXPERIMENT[top]
    ? { text: iThink(`one change will help most: ${BLOCKER_EXPERIMENT[top]!(name)}`), measure: MEASURE[top]! }
    : { text: iThink(`one change will help most: for 7 days, start each day with a 2-minute first step on ${name}`), measure: "Days you took the first step." };

  return { patterns: patterns.slice(0, 3), stalls, experiment };
}

// ---------------------------------------------------------------- living map (M10 item 3)

/** Hours a star stays bright after activity, and a closed star keeps its fade-out. */
export const LIT_HOURS = 24;
export const FADE_HOURS = 24;

/** True when a thread can sit in the active 7: alive or stuck, not merged away. */
export const canBeInSeven = (t: MapThread & { merged_into?: number | null }): boolean => {
  const s = starState(t);
  return (s === "active" || s === "stalled") && !t.merged_into;
};

/**
 * The current active 7. With no saved set, the recommendation (rank order). With a saved set, his set in his
 * order, minus threads that closed, parked or merged since. Never more than 7.
 */
export function chosenSeven<T extends MapThread & { merged_into?: number | null }>(threads: T[], saved: number[] | null): T[] {
  if (!saved) return activeSeven(threads.filter((t) => !t.merged_into));
  const byId = new Map(threads.map((t) => [t.id, t]));
  return saved.map((id) => byId.get(id)).filter((t): t is T => !!t && canBeInSeven(t)).slice(0, ACTIVE_SEVEN);
}

/**
 * Needs Evan N (2026-12-15): "one order everywhere". With an accepted 7, the threads in it come first, in his Map
 * order; every other thread keeps its place after them. With no accepted 7 (null), the list is unchanged.
 */
export function sevenFirst<T extends { id: number }>(list: T[], seven: number[] | null): T[] {
  if (!seven?.length) return list;
  const pos = new Map(seven.map((id, i) => [id, i]));
  const inSeven = list.filter((t) => pos.has(t.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
  return [...inSeven, ...list.filter((t) => !pos.has(t.id))];
}

/** Every other thread that still needs a call: not in the 7, not closed, not merged. */
export function otherThreads<T extends MapThread & { merged_into?: number | null }>(threads: T[], sevenIds: number[]): T[] {
  const inSeven = new Set(sevenIds);
  const order: Record<StarState, number> = { active: 0, stalled: 1, unsure: 2, unswept: 3, parked: 4, closed: 5 };
  return threads
    .filter((t) => !inSeven.has(t.id) && !t.merged_into && starState(t) !== "closed")
    .sort((a, b) => order[starState(a)] - order[starState(b)] || (a.rank_position ?? 1e9) - (b.rank_position ?? 1e9) || a.id - b.id);
}

export type SevenChange =
  | { action: "accept" }
  | { action: "swap"; out_id: number; in_id: number }
  | { action: "remove"; thread_id: number }
  | { action: "add"; thread_id: number };

/** Validate a change to the 7 and return the new list, or an error reason for Evan. Pure. */
export function applySevenChange(current: number[], change: SevenChange, candidate: (id: number) => boolean): { ids: number[] } | { error: string } {
  if (change.action === "accept") return current.length ? { ids: current } : { error: "There is no thread to accept yet." };
  if (change.action === "remove") {
    if (!current.includes(change.thread_id)) return { error: "That thread is not in your active 7." };
    return { ids: current.filter((id) => id !== change.thread_id) };
  }
  if (change.action === "add") {
    if (current.includes(change.thread_id)) return { error: "That thread is already in your active 7." };
    if (current.length >= ACTIVE_SEVEN) return { error: "Your active 7 is full. Swap a thread out." };
    if (!candidate(change.thread_id)) return { error: "That thread cannot join the active 7." };
    return { ids: [...current, change.thread_id] };
  }
  if (!current.includes(change.out_id)) return { error: "That thread is not in your active 7." };
  if (current.includes(change.in_id)) return { error: "That thread is already in your active 7." };
  if (!candidate(change.in_id)) return { error: "That thread cannot join the active 7." };
  return { ids: current.map((id) => (id === change.out_id ? change.in_id : id)) };
}

/** Parse a change body from the phone. Null when it does not fit. */
export function parseSevenChange(b: Record<string, unknown>): SevenChange | null {
  const id = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);
  if (b.action === "accept") return { action: "accept" };
  if (b.action === "remove" || b.action === "add") {
    const t = id(b.thread_id);
    return t ? { action: b.action, thread_id: t } : null;
  }
  if (b.action === "swap") {
    const o = id(b.out_id), i = id(b.in_id);
    return o && i && o !== i ? { action: "swap", out_id: o, in_id: i } : null;
  }
  return null;
}

const hoursAgo = (iso: string | null | undefined, now: Date): number => {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Infinity : (now.getTime() - t) / 3600000;
};

/** Constellation life (spec 8.3): bright after recent activity, a short fade-out after a recent close. */
export function starLife(t: MapThread & { last_activity_at?: string | null; updated_at?: string | null }, now: Date): { lit: boolean; fading: boolean } {
  const closed = starState(t) === "closed" && (t.status === "killed" || t.status === "done");
  const a = hoursAgo(t.last_activity_at, now);
  const u = hoursAgo(t.updated_at, now);
  return { lit: !closed && a >= 0 && a <= LIT_HOURS, fading: closed && u >= 0 && u <= FADE_HOURS };
}

/** The brain profile lines are written for the coach ("he"). On the Map they speak to Evan ("you"). */
export function toYou(line: string): string {
  return line
    .replace(/\(he picked\)/g, "(you picked)")
    .replace(/\(he drew it\)/g, "(you drew it)")
    .replace(/\bhe rates\b/g, "you rate");
}
