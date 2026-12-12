// M11 item 2: planned versus actual Day Ring (M9 "Not in v1"). Pure, shared by the Worker and the phone.
// Planned: the deep work he painted on his typical weekday (or travel day) ring. Actual: today's focus sessions.
// Outcome counts only, never a score or a streak (section 1A). A day with nothing logged gets a kind line.
import { SLOTS, emptyRing, slotTime, type Ring } from "./brain";

/** A stretch of today in local minutes since midnight, 0 to 1440, `from` < `to`. */
export interface Span { from: number; to: number }

const SLOT_MIN = 1440 / SLOTS; // 30

export const DAY_MIN = 1440;

/** Clean spans: inside the day, at least 1 minute, sorted. */
export function cleanSpans(spans: Span[]): Span[] {
  return spans
    .map((s) => ({ from: Math.max(0, Math.min(DAY_MIN, Math.round(s.from))), to: Math.max(0, Math.min(DAY_MIN, Math.round(s.to))) }))
    .filter((s) => s.to - s.from >= 1)
    .sort((a, b) => a.from - b.from);
}

/** Minutes covered by the spans, overlaps counted once. */
export function coveredMinutes(spans: Span[], limit = DAY_MIN): number {
  let total = 0, end = 0;
  for (const s of cleanSpans(spans)) {
    const from = Math.max(s.from, end), to = Math.min(s.to, limit);
    if (to > from) total += to - from;
    end = Math.max(end, s.to);
  }
  return total;
}

/** Today's actual ring: a slot is deep work when focus sessions cover 15 minutes or more of it. */
export function actualRing(spans: Span[]): Ring {
  const ring = emptyRing();
  const clean = cleanSpans(spans);
  for (let i = 0; i < SLOTS; i++) {
    const a = i * SLOT_MIN, b = a + SLOT_MIN;
    const cov = coveredMinutes(clean.map((s) => ({ from: Math.max(s.from, a), to: Math.min(s.to, b) })).filter((s) => s.to > s.from));
    if (cov >= SLOT_MIN / 2) ring[i] = "deep";
  }
  return ring;
}

/** Planned deep work as spans (one per deep slot). */
export function plannedSpans(planned: Ring): Span[] {
  const out: Span[] = [];
  planned.forEach((k, i) => { if (k === "deep") out.push({ from: i * SLOT_MIN, to: (i + 1) * SLOT_MIN }); });
  return out;
}

/** Minutes of `spans` that fall inside `windows`. */
function overlap(spans: Span[], windows: Span[], limit: number): number {
  const parts: Span[] = [];
  for (const s of cleanSpans(spans)) for (const w of windows) {
    const from = Math.max(s.from, w.from), to = Math.min(s.to, w.to, limit);
    if (to > from) parts.push({ from, to });
  }
  return coveredMinutes(parts, limit);
}

/** "45 min", "1 h", "1.5 h", "1 h 20 min". */
export function minutesText(m: number): string {
  const n = Math.max(0, Math.round(m));
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60), r = n % 60;
  if (r === 0) return `${h} h`;
  if (r === 30) return `${h}.5 h`;
  return `${h} h ${r} min`;
}

export interface DayCompare {
  planned_min: number; // planned deep work up to now
  planned_total_min: number; // planned deep work for the whole day
  actual_min: number; // focus minutes so far today
  in_window_min: number; // actual minutes inside the planned deep work
  line: string;
}

/**
 * Compare today with the plan, up to `nowMin`. `planned` is null when no ring is saved. On a weekend (not a travel
 * day) the typical weekday ring does not apply.
 */
export function compareDay(planned: Ring | null, spans: Span[], nowMin: number, opts: { weekend?: boolean; travel?: boolean } = {}): DayCompare {
  const now = Math.max(0, Math.min(DAY_MIN, Math.round(nowMin)));
  const actual = coveredMinutes(spans, now);
  const base = { planned_min: 0, planned_total_min: 0, actual_min: actual, in_window_min: 0 };
  const so = actual ? ` Deep work so far: ${minutesText(actual)}.` : "";
  if (!planned) return { ...base, line: `Paint your typical ${opts.travel ? "travel day" : "weekday"} to compare today with it.${so}` };
  if (opts.weekend && !opts.travel) return { ...base, line: `Weekend. Your weekday ring does not apply. Rest counts.${so}` };
  const windows = plannedSpans(planned);
  const total = windows.length * SLOT_MIN;
  if (!total) return { ...base, line: `Your ring has no deep work painted, so there is nothing to compare yet.${so}` };
  const plannedSoFar = coveredMinutes(windows, now);
  const inWin = overlap(spans, windows, now);
  const next = planned.findIndex((k, i) => k === "deep" && i * SLOT_MIN >= now);
  const nextText = next >= 0 ? `Your deep work block starts at ${slotTime(next)}.` : "";
  const out = { planned_min: plannedSoFar, planned_total_min: total, actual_min: actual, in_window_min: inWin };
  if (!plannedSoFar && !actual) return { ...out, line: nextText || "No deep work planned for the rest of today." };
  if (!actual) return { ...out, line: `You planned ${minutesText(plannedSoFar)} of deep work by now. None logged yet. One focus session counts.` };
  if (!plannedSoFar) return { ...out, line: `Deep work so far: ${minutesText(actual)}, before your planned block. ${nextText}`.trim() };
  return { ...out, line: `Deep work so far: ${minutesText(actual)} of ${minutesText(plannedSoFar)} planned by now. ${minutesText(inWin)} of it in your planned window.` };
}
