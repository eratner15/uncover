// Pure timing and copy rules for the evening ping (M1 item 7). No I/O here.
//
// Rules (MASTER_PROMPT.md sections 1, 1A, 1C, 10.2):
// - One ping per day at most, at Evan's chosen local time.
// - No follow-up nag: a late or missed ping is dropped, never repeated.
// - No streak, points or "don't break the chain" language.

/** The cron runs every 5 minutes. A ping is sent in the first run inside this window after the chosen time. */
export const SEND_WINDOW_MINUTES = 45;

export const EVENING_URL = "/evening?mic=1";

export interface LocalNow {
  date: string; // YYYY-MM-DD in the given time zone
  minutes: number; // minutes since local midnight
  dayOfYear: number;
}

export function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "HH:MM" (24 h) to minutes since midnight, or null if the value is not a valid time. */
export function parseHhmm(v: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function localNow(now: Date, tz: string): LocalNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const start = Date.UTC(Number(parts.year), 0, 1);
  const dayOfYear = Math.floor((Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - start) / 86_400_000) + 1;
  return { date, minutes: Number(parts.hour) * 60 + Number(parts.minute), dayOfYear };
}

export interface EveningSettings {
  enabled: boolean;
  time: string; // "HH:MM"
  timezone: string;
}

export type EveningDecision =
  | { send: true; localDate: string; dayOfYear: number }
  | { send: false; reason: "off" | "bad_settings" | "not_yet" | "window_passed"; localDate?: string };

/** Decide if this cron run should send today's evening ping. "Already sent today" is checked in D1, not here. */
export function eveningDecision(now: Date, s: EveningSettings): EveningDecision {
  if (!s.enabled) return { send: false, reason: "off" };
  const target = parseHhmm(s.time);
  if (target === null || !validTimeZone(s.timezone)) return { send: false, reason: "bad_settings" };
  const local = localNow(now, s.timezone);
  if (local.minutes < target) return { send: false, reason: "not_yet", localDate: local.date };
  if (local.minutes >= target + SEND_WINDOW_MINUTES) return { send: false, reason: "window_passed", localDate: local.date };
  return { send: true, localDate: local.date, dayOfYear: local.dayOfYear };
}

/**
 * The prompt style rotates by day (section 1A.3: novelty on purpose). Every line is one ask, warm and short.
 * Simplified Technical English, no em dashes, no streak or loss language.
 */
export const EVENING_MESSAGES: ReadonlyArray<{ title: string; body: string }> = [
  { title: "Evening review", body: "Rose, thorn, bud, biggest win. One voice note. Go." },
  { title: "Evening review", body: "What was the best part of today? Tell me in one note." },
  { title: "Evening review", body: "One note: what went well, what was hard, what is next." },
  { title: "Evening review", body: "What is one win from today, big or small?" },
  { title: "Evening review", body: "Close the day in 60 seconds. Tap to talk." },
];

export interface EveningPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  kind: "evening" | "test";
}

export function eveningPayload(dayOfYear: number, kind: "evening" | "test" = "evening"): EveningPayload {
  const m = EVENING_MESSAGES[dayOfYear % EVENING_MESSAGES.length]!;
  return { ...m, url: EVENING_URL, tag: "uncover-evening", kind };
}

/** Words that must never appear in a ping (section 1A). Tests check every message against this list. */
export const FORBIDDEN_PING_WORDS = /\b(streaks?|chain|points?|badges?|missed|lose|losing|in a row|keep it up)\b|don.t miss|do not miss/i;
