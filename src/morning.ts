// Morning launch API (M2 item 1).
//   GET  /api/morning   today's draft: calendar day, free blocks, pre-filled top three, saved check-in
//   POST /api/morning   save the three taps and the top three (mood only encrypted)
// Calendar: private iCal feed URLs in the Worker secret CALENDAR_ICS_URLS (one per line, Google and
// Outlook). Read only. Events are fetched per request and never stored (MASTER_PROMPT.md rule:
// calendar metadata for workload context only). The URLs are never logged or returned.
import { ritualOff } from "./rituals";
import type { Env } from "./env";
import { travelOn } from "./travel";
import { TRAVEL_TOP_TARGET } from "./shared/travel";
import { encryptField, importKey } from "./crypto";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { localNow, validTimeZone } from "./push/schedule";
import { eventsForDay, zonedToUtc, type DayEvent } from "./shared/ics";
import { markConnector } from "./repos";
import { acceptedSevenIds } from "./mapSeven";
import { dayLine, firstPhysicalStep, freeBlocks, meetingMinutes, prefillTopThree, sleepHours, sleepKey, WORKDAY } from "./shared/morning";

export class MorningError extends Error {}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function timezone(env: Env): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  return row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
}

function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** A friendly name for a feed, from its host only. */
export function feedName(url: string, i: number): string {
  try {
    const host = new URL(url).hostname;
    if (/google/.test(host)) return "Google";
    if (/outlook|office|live\.com|microsoft/.test(host)) return "Outlook";
  } catch {
    /* fall through */
  }
  return `Calendar ${i + 1}`;
}

export type Fetcher = (url: string) => Promise<string>;
const defaultFetch: Fetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: "text/calendar" } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.text();
};

/**
 * Connector health for the calendar feeds (section 11). At most one write per feed per 15 minutes on success,
 * so the 5-minute transition cron does not write on every run. A failure always counts.
 */
export async function recordCalendarHealth(env: Env, sources: Array<{ name: string; ok: boolean }>, now = new Date()): Promise<void> {
  const key = (name: string) => (name === "Google" ? "google_calendar" : name === "Outlook" ? "outlook_calendar" : null);
  const stamp = now.toISOString();
  const fresh = new Date(now.getTime() - 15 * 60000).toISOString();
  for (const s of sources) {
    const c = key(s.name);
    if (!c) continue;
    if (s.ok) {
      await env.DB.prepare(`UPDATE connector_health SET status = 'ok', consecutive_failures = 0, last_success_at = ?, last_error = NULL, updated_at = ?
                            WHERE connector = ? AND (status != 'ok' OR last_success_at IS NULL OR last_success_at < ?)`).bind(stamp, stamp, c, fresh).run();
    } else {
      await markConnector(env.DB, false, stamp, "feed read failed", c);
    }
  }
}

export async function calendarDay(env: Env, day: string, tz: string, get: Fetcher = defaultFetch) {
  const urls = (env.CALENDAR_ICS_URLS ?? "").split(/\s+/).map((u) => u.trim().replace(/^webcal:/i, "https:")).filter((u) => /^https:\/\//.test(u));
  const sources: Array<{ name: string; ok: boolean }> = [];
  const events: DayEvent[] = [];
  await Promise.all(urls.map(async (url, i) => {
    const name = feedName(url, i);
    try {
      events.push(...eventsForDay(await get(url), day, tz, name));
      sources.push({ name, ok: true });
    } catch {
      sources.push({ name, ok: false }); // never echo the URL or the raw error
    }
  }));
  events.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  await recordCalendarHealth(env, sources).catch(() => undefined);
  return { connected: urls.length > 0, sources, events };
}

async function focusThreads(env: Env): Promise<Array<{ id: number; name: string; next_step: string | null }>> {
  // Needs Evan N (2026-12-15): "one order everywhere". An accepted Map 7 leads the morning plan too.
  const seven = await acceptedSevenIds(env).catch(() => null);
  if (seven?.length) {
    const { results: open } = await env.DB.prepare(
      `SELECT id, name, next_step FROM threads WHERE status NOT IN ('done','killed','parked') AND merged_into IS NULL`,
    ).all<{ id: number; name: string; next_step: string | null }>().catch(() => ({ results: [] as Array<{ id: number; name: string; next_step: string | null }> }));
    const byId = new Map(open.map((t) => [t.id, t]));
    const picked = seven.map((id) => byId.get(id)).filter((t): t is { id: number; name: string; next_step: string | null } => !!t).slice(0, 3);
    if (picked.length) return picked;
  }
  const { results } = await env.DB.prepare(
    `SELECT id, name, next_step FROM threads WHERE focus_slot IS NOT NULL ORDER BY focus_slot LIMIT 3`,
  ).all<{ id: number; name: string; next_step: string | null }>();
  if (results.length) return results;
  const ranked = await env.DB.prepare(
    `SELECT id, name, next_step FROM threads WHERE status NOT IN ('done','killed','parked') AND rank_position IS NOT NULL ORDER BY rank_position LIMIT 3`,
  ).all<{ id: number; name: string; next_step: string | null }>().catch(() => ({ results: [] as Array<{ id: number; name: string; next_step: string | null }> }));
  return ranked.results;
}

type CheckinRow = { id: number; energy: number | null; sleep_hours: number | null; mood_enc: string | null; top_three: string | null; done: string | null; completion_seconds: number | null };
const checkin = (env: Env, date: string) =>
  env.DB.prepare(`SELECT id, energy, sleep_hours, mood_enc, top_three, done, completion_seconds FROM checkins WHERE type = 'morning' AND date = ? ORDER BY id DESC LIMIT 1`)
    .bind(date).first<CheckinRow>();

export async function getMorning(env: Env, now: Date, get?: Fetcher) {
  const tz = await timezone(env);
  const local = localNow(now, tz);
  const day = local.date;
  const [row, focus, yesterday, cal] = await Promise.all([
    checkin(env, day),
    focusThreads(env),
    env.DB.prepare(`SELECT tomorrow_first_step FROM evening_reviews WHERE date = ? AND skipped = 0 ORDER BY id DESC LIMIT 1`).bind(shiftDay(day, -1)).first<{ tomorrow_first_step: string | null }>(),
    calendarDay(env, day, tz, get),
  ]);
  const dayStart = zonedToUtc(day, WORKDAY.start, tz);
  const dayEnd = zonedToUtc(day, WORKDAY.end, tz);
  const free = freeBlocks(cal.events, new Date(Math.max(dayStart.getTime(), now.getTime())), dayEnd);
  const timed = cal.events.filter((e) => !e.allDay && e.busy);
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const longest = free.reduce<(typeof free)[number] | null>((b, x) => (!b || x.minutes > b.minutes ? x : b), null);
  const saved = row?.top_three ? (JSON.parse(row.top_three) as string[]) : [];
  // M8 (section 10.3): on a travel day the morning pre-fills one thing, not three.
  const travel = await travelOn(env, day);
  const prefill = prefillTopThree(yesterday?.tomorrow_first_step ?? null, focus);
  const suggested = travel ? prefill.slice(0, TRAVEL_TOP_TARGET) : prefill;
  const top = saved.length ? saved : suggested;
  return {
    date: day,
    timezone: tz,
    hour: Math.floor(local.minutes / 60),
    launched: row?.completion_seconds != null,
    ritual_off: await ritualOff(env, "morning"),
    travel,
    checkin: row ? { energy: row.energy, sleep: sleepKey(row.sleep_hours), mood_saved: !!row.mood_enc, top_three: saved } : null,
    suggested,
    focus,
    first_step: top[0] ? firstPhysicalStep(top[0]) : null,
    calendar: {
      connected: cal.connected,
      sources: cal.sources,
      events: cal.events.map(({ title, start, end, allDay, location, source }) => ({ title, start, end, allDay, location, source })),
      free,
      line: cal.connected ? dayLine(timed.length, meetingMinutes(cal.events), longest, fmt) : null,
    },
  };
}

const int15 = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? (v as number) : null);

export async function saveMorning(env: Env, now: Date, body: Record<string, unknown>) {
  const energy = int15(body.energy);
  const mood = int15(body.mood);
  const sleep = body.sleep == null ? null : sleepHours(body.sleep);
  if (body.energy != null && energy == null) throw new MorningError("energy must be 1 to 5");
  if (body.mood != null && mood == null) throw new MorningError("mood must be 1 to 5");
  if (body.sleep != null && sleep == null) throw new MorningError("bad sleep choice");
  if (!Array.isArray(body.top_three) || body.top_three.length > 3 || body.top_three.some((t) => typeof t !== "string")) throw new MorningError("top_three must be up to 3 strings");
  const top = (body.top_three as string[]).map((t) => t.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean);
  const seconds = Number.isInteger(body.seconds) && (body.seconds as number) >= 0 ? Math.min(body.seconds as number, 3600) : null;

  const day = localNow(now, await timezone(env)).date;
  const row = await checkin(env, day);
  // Keep a done mark only where the same task stays in the same place.
  const oldTop = row?.top_three ? (JSON.parse(row.top_three) as string[]) : [];
  const oldDone = row?.done ? (JSON.parse(row.done) as boolean[]) : [];
  const done = top.map((t, i) => oldTop[i] === t && !!oldDone[i]);
  let moodEnc: string | null = null;
  if (mood != null && env.ENCRYPTION_KEY) moodEnc = await encryptField(await importKey(env.ENCRYPTION_KEY), String(mood));
  const stamp = now.toISOString();
  // Friction (section 1.8): log the first launch of the day with its time. Edits later that day do not count again.
  if (seconds != null && row?.completion_seconds == null) {
    await env.DB.prepare(`INSERT INTO friction_metrics (flow, completion_seconds, skipped, date) VALUES ('morning_launch', ?, 0, ?)`).bind(seconds, day).run();
  }
  if (row) {
    await env.DB.prepare(`UPDATE checkins SET energy = ?, sleep_hours = ?, mood_enc = COALESCE(?, mood_enc), top_three = ?, done = ?, completion_seconds = ?, updated_at = ? WHERE id = ?`)
      .bind(energy, sleep, moodEnc, JSON.stringify(top), JSON.stringify(done), seconds, stamp, row.id).run();
  } else {
    await env.DB.prepare(`INSERT INTO checkins (type, date, energy, sleep_hours, mood_enc, top_three, done, completion_seconds) VALUES ('morning', ?, ?, ?, ?, ?, ?, ?)`)
      .bind(day, energy, sleep, moodEnc, JSON.stringify(top), JSON.stringify(done), seconds).run();
  }
  return { ok: true, mood_saved: mood == null ? null : !!moodEnc, first_step: top[0] ? firstPhysicalStep(top[0]) : null };
}

export async function handleMorning(request: Request, env: Env, url: URL, deps: { now?: Date; fetch?: Fetcher } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/morning") return null;
  const now = deps.now ?? new Date();
  if (request.method === "GET") return json(await getMorning(env, now, deps.fetch));
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  if (Array.isArray(body.top_three) && suggestsCrisis(body.top_three.filter((t) => typeof t === "string").join(" "))) {
    await logCrisis(env);
    return json({ crisis: CRISIS_MESSAGE });
  }
  try {
    return json(await saveMorning(env, now, body), 201);
  } catch (e) {
    if (e instanceof MorningError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
