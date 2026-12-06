// Transition coach (MASTER_PROMPT.md section 10.3, M2 item 2). Pure logic shared by the Worker, cron and tests.
//   leave_by = event_start - (travel x 1.5) - 15 minutes   (in person)
//   leave_by = event_start - 5 minutes                     (online or at the desk: wrap up and join)
//   "Wrap up" push at leave_by - 20. "Walk out" push at leave_by - 5, with a sigh offer.

export const DEFAULT_TRAVEL_MINUTES = 20;
export const TRAVEL_CHOICES = [0, 10, 20, 30, 45, 60] as const;
export const WRAP_BEFORE = 20;
export const WALK_BEFORE = 5;
export const ONLINE_LEAD = 5;
export const PUSH_LATE_MINUTES = 10; // a reminder later than this is skipped, not sent late
export const LOOKAHEAD_HOURS = 12;

export const FRICTION_TAGS = [
  { key: "lost_time", label: "Lost track of time" },
  { key: "one_more", label: "One more thing" },
  { key: "hard_stop", label: "Hard to stop" },
  { key: "looking", label: "Looking for things" },
  { key: "late_start", label: "Started getting ready late" },
  { key: "none", label: "Nothing slowed me" },
] as const;
export type FrictionKey = (typeof FRICTION_TAGS)[number]["key"];

const ONLINE = /(https?:\/\/|zoom\.us|meet\.google|teams\.microsoft|teams\.live|webex|whereby|gotomeeting|facetime|\bzoom\b|\bteams\b|\bonline\b|\bvirtual\b|\bcall\b|\bphone\b)/i;

/** Online or at the desk: no travel. Only a physical location means travel. */
export function isOnline(location: string | null, title = ""): boolean {
  if (!location || !location.trim()) return true;
  return ONLINE.test(location) || (ONLINE.test(title) && !/\d/.test(location));
}

export interface Times { leaveBy: Date; wrapAt: Date; walkAt: Date }

export function transitionTimes(start: Date, online: boolean, travel: number): Times {
  const leaveBy = new Date(start.getTime() - (online || travel <= 0 ? ONLINE_LEAD : travel * 1.5 + 15) * 60000);
  return { leaveBy, wrapAt: new Date(leaveBy.getTime() - WRAP_BEFORE * 60000), walkAt: new Date(leaveBy.getTime() - WALK_BEFORE * 60000) };
}

/** Which push is due now, if any. Each kind is sent once, and never more than PUSH_LATE_MINUTES late. */
export function duePush(now: Date, t: Times, sent: { wrap: boolean; walk: boolean }): "wrap" | "walk" | null {
  const late = PUSH_LATE_MINUTES * 60000;
  const n = now.getTime();
  if (!sent.walk && n >= t.walkAt.getTime() && n < t.walkAt.getTime() + late) return "walk";
  if (!sent.wrap && !sent.walk && n >= t.wrapAt.getTime() && n < t.wrapAt.getTime() + late && n < t.walkAt.getTime()) return "wrap";
  return null;
}

/** Minutes late (positive) or early (negative) against the plan. */
export function deltaMinutes(planned: Date, actual: Date): number {
  return Math.round((actual.getTime() - planned.getTime()) / 6000) / 10;
}

/** One plain line, no judgment. */
export function deltaLine(delta: number): string {
  const m = Math.round(Math.abs(delta));
  if (m <= 1) return "You left on time.";
  return delta > 0 ? `You left ${m} minutes after the plan.` : `You left ${m} minutes early.`;
}

/** A stable, URL-safe key for a calendar event (no title in the URL). */
export async function eventKey(source: string, start: string, title: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${source}|${start}|${title}`));
  return "e" + [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function cleanTags(v: unknown): FrictionKey[] {
  if (!Array.isArray(v)) return [];
  const keys = new Set(FRICTION_TAGS.map((t) => t.key as string));
  return [...new Set(v.filter((x): x is FrictionKey => typeof x === "string" && keys.has(x)))];
}
