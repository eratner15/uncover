// Compounding Curve (M5 item 1, MASTER_PROMPT.md section 8.3): the cumulative count of real outcomes (morning
// check-ins, evening reviews, wins, closed threads, Snap kit catches). It only goes up with use. A skipped day costs
// nothing: the curve stays flat, it never drops. Pure; the Worker gathers the dates.

export const CURVE_KINDS = [
  { key: "checkins", label: "Morning check-ins" },
  { key: "evenings", label: "Evening reviews" },
  { key: "wins", label: "Wins" },
  { key: "closed", label: "Threads closed" },
  { key: "catches", label: "Snap kit catches" },
] as const;
export type CurveKind = (typeof CURVE_KINDS)[number]["key"];
export const CURVE_WEEKS = 26;

/** Monday of the week that holds the date (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export interface CurvePoint { week: string; total: number }

/**
 * Weekly cumulative totals from the first week with an outcome (at most CURVE_WEEKS shown; older ones are in the first
 * point). A running maximum makes sure no point is lower than the one before it, and `floor` (the highest total ever
 * shown) keeps the last point from dropping when a row is later removed.
 */
export function buildCurve(dates: string[], today: string, floor = 0): { points: CurvePoint[]; total: number; this_week: number } {
  const end = weekStart(today);
  const byWeek = new Map<string, number>();
  for (const d of dates) if (d <= today) { const w = weekStart(d); byWeek.set(w, (byWeek.get(w) ?? 0) + 1); }
  const first = [...byWeek.keys()].sort()[0] ?? end;
  const weeks: string[] = [];
  for (let w = first; w <= end; w = shift(w, 7)) weeks.push(w);
  const shown = weeks.slice(-CURVE_WEEKS);
  let run = weeks.slice(0, weeks.length - shown.length).reduce((a, w) => a + (byWeek.get(w) ?? 0), 0);
  let high = 0;
  const points = shown.map((w) => { run += byWeek.get(w) ?? 0; high = Math.max(high, run); return { week: w, total: high }; });
  const last = points[points.length - 1]!;
  if (last.total < floor) last.total = floor;
  for (let i = points.length - 2; i >= 0; i--) points[i]!.total = Math.min(points[i]!.total, points[i + 1]!.total);
  return { points, total: last.total, this_week: byWeek.get(end) ?? 0 };
}

function shift(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** One plain line. Outcomes, not app use. Nothing about missed days. */
export function curveLine(total: number, thisWeek: number): string {
  const t = total === 1 ? "1 outcome" : `${total} outcomes`;
  return thisWeek ? `${t} so far, ${thisWeek} added this week.` : `${t} so far.`;
}
