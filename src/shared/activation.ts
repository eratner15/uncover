// Behavioral activation (M4 item 8). When the morning mood is 1 or 2 (of 5) two days in a row, Home offers one small
// valued action: not a work task, 10 minutes or less. One offer a day at most; "Not today" ends it with no follow-up.
// Pure rules shared by the Worker, the web bundle and the tests.

export const ACTIVITIES = [
  { key: "walk", area: "Body", label: "Walk outside for 10 minutes. No phone." },
  { key: "stretch", area: "Body", label: "Stretch for 5 minutes on the floor." },
  { key: "shower", area: "Care", label: "Shower and put on clothes you like." },
  { key: "meal", area: "Care", label: "Make one real meal and eat it at a table." },
  { key: "tidy", area: "Care", label: "Clear one surface. Only one." },
  { key: "friend", area: "People", label: "Send a friend a message, just to say hi. You write it, you send it." },
  { key: "call", area: "People", label: "Call someone you like for 5 minutes." },
  { key: "song", area: "Joy", label: "Play one song you love, loud." },
  { key: "make", area: "Joy", label: "10 minutes of something you make for fun, not for work." },
  { key: "sun", area: "Outside", label: "Stand in daylight for 5 minutes." },
] as const;
export type ActivityKey = (typeof ACTIVITIES)[number]["key"] | "own";
export const isActivity = (v: unknown): v is ActivityKey => v === "own" || (typeof v === "string" && ACTIVITIES.some((a) => a.key === v));

export const ACTIVATION_STATUSES = ["picked", "done", "skipped"] as const;
export type ActivationStatus = (typeof ACTIVATION_STATUSES)[number];
export const isActivationStatus = (v: unknown): v is ActivationStatus => typeof v === "string" && (ACTIVATION_STATUSES as readonly string[]).includes(v);

/** A low mood is 1 or 2 on the 1 to 5 scale. */
export const isLow = (mood: number | null | undefined): boolean => mood === 1 || mood === 2;

export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/**
 * Two low days in a row: today and yesterday both low, or (before today's mood is logged) yesterday and the day
 * before both low. A missing day breaks the run, so one low day never triggers it.
 */
export function lowTwoDays(moods: Map<string, number>, today: string): boolean {
  const y = shiftDay(today, -1);
  if (moods.has(today)) return isLow(moods.get(today)) && isLow(moods.get(y));
  return isLow(moods.get(y)) && isLow(moods.get(shiftDay(y, -1)));
}

/**
 * Three options for the day, from three different areas, rotated by date so the list is not always the same.
 * Activities he finished in the last 7 days go last, so he sees something new; one he skipped is fine to show again.
 */
export function optionsFor(today: string, recentDone: ReadonlySet<string> = new Set()): Array<{ key: ActivityKey; area: string; label: string }> {
  const n = Math.floor(Date.parse(`${today}T12:00:00Z`) / 86400000);
  const order = ACTIVITIES.map((a, i) => ({ a, r: (i * 7 + n * 3) % ACTIVITIES.length }))
    .sort((x, y) => Number(recentDone.has(x.a.key)) - Number(recentDone.has(y.a.key)) || x.r - y.r)
    .map((x) => x.a);
  const out: Array<{ key: ActivityKey; area: string; label: string }> = [];
  const areas = new Set<string>();
  for (const a of order) {
    if (out.length === 3) break;
    if (areas.has(a.area)) continue;
    areas.add(a.area);
    out.push({ key: a.key, area: a.area, label: a.label });
  }
  return out;
}
