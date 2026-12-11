// Travel day mode API (M8, MASTER_PROMPT.md section 10.3).
//   GET  /api/travel  today's travel day: on or off, departure, leave-by, stages. A flight found in today's calendar
//                     turns the day on by itself (once; "Not a travel day" turns it off for good for that date).
//   POST /api/travel  { action: "on", depart?: "HH:MM", travel_minutes? } | { action: "off" }
//                     | { action: "stage", key, done } | { action: "trip", depart?, travel_minutes? }
// Calendar titles are never stored or returned: only the departure time.
import type { Env } from "./env";
import { calendarDay, type Fetcher } from "./morning";
import { localNow, validTimeZone } from "./push/schedule";
import { zonedToUtc } from "./shared/ics";
import {
  AIRPORT_TRAVEL_CHOICES, DEFAULT_AIRPORT_TRAVEL, STAGES, TRAVEL_TOP_TARGET, airportTimes, findFlight, isStageKey,
  nextStage, parseClock, parseStages, type StageKey,
} from "./shared/travel";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

class Bad extends Error {}

type Row = { id: number; date: string; source: "calendar" | "manual"; depart_at: string | null; travel_minutes: number; stages: string; status: "on" | "off" };

async function timezone(env: Env): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  return row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
}

const rowFor = (env: Env, date: string) =>
  env.DB.prepare(`SELECT id, date, source, depart_at, travel_minutes, stages, status FROM travel_days WHERE date = ?`).bind(date).first<Row>().catch(() => null);

/** Is today a travel day? DB only (no calendar read), for Home and the morning launch. */
export async function travelOn(env: Env, date: string): Promise<boolean> {
  return (await rowFor(env, date))?.status === "on";
}

function view(row: Row | null, date: string, tz: string, calendarConnected: boolean) {
  const on = row?.status === "on";
  const done = parseStages(row?.stages);
  const depart = row?.depart_at ? new Date(row.depart_at) : null;
  const times = depart ? airportTimes(depart, row!.travel_minutes) : null;
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
  const next = nextStage(done);
  return {
    date,
    timezone: tz,
    on,
    source: row?.source ?? null,
    turned_off: row?.status === "off",
    calendar_connected: calendarConnected,
    depart_at: row?.depart_at ?? null,
    travel_minutes: row?.travel_minutes ?? DEFAULT_AIRPORT_TRAVEL,
    leave_by: times?.leaveBy.toISOString() ?? null,
    at_airport_by: times?.atAirportBy.toISOString() ?? null,
    line: times ? `Leave by ${fmt(times.leaveBy)}. Be at the airport by ${fmt(times.atAirportBy)}. Flight at ${fmt(depart!)}.` : null,
    stages: STAGES.map((s) => ({ key: s.key, title: s.title, line: s.line, one_pocket: s.onePocket, done: done.includes(s.key) })),
    next: next ? { key: next.key, title: next.title, line: next.line } : null,
    top_target: TRAVEL_TOP_TARGET,
  };
}

export async function getTravel(env: Env, now: Date, calFetch?: Fetcher) {
  const tz = await timezone(env);
  const date = localNow(now, tz).date;
  let row = await rowFor(env, date);
  let connected = false;
  if (!row) {
    // Only read the calendar while no decision exists for today.
    const cal = await calendarDay(env, date, tz, calFetch).catch(() => ({ connected: false, events: [] }));
    connected = cal.connected;
    const flight = findFlight(cal.events, now);
    if (flight) {
      await env.DB.prepare(`INSERT OR IGNORE INTO travel_days (date, source, depart_at, travel_minutes, created_at, updated_at) VALUES (?, 'calendar', ?, ?, ?, ?)`)
        .bind(date, new Date(flight.start).toISOString(), DEFAULT_AIRPORT_TRAVEL, now.toISOString(), now.toISOString()).run();
      row = await rowFor(env, date);
    }
  }
  return view(row, date, tz, connected);
}

function departAt(date: string, tz: string, v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  const c = parseClock(v);
  if (!c) throw new Bad("depart must be HH:MM");
  return zonedToUtc(date, `${String(c.h).padStart(2, "0")}:${String(c.m).padStart(2, "0")}`, tz).toISOString();
}

function travelMinutes(v: unknown, fallback: number): number {
  if (v === undefined || v === null) return fallback;
  if (typeof v !== "number" || !(AIRPORT_TRAVEL_CHOICES as readonly number[]).includes(v)) throw new Bad(`travel_minutes must be one of ${AIRPORT_TRAVEL_CHOICES.join(", ")}`);
  return v;
}

export async function postTravel(env: Env, now: Date, body: Record<string, unknown>) {
  const tz = await timezone(env);
  const date = localNow(now, tz).date;
  const at = now.toISOString();
  const row = await rowFor(env, date);
  switch (body.action) {
    case "on": {
      const depart = departAt(date, tz, body.depart) ?? row?.depart_at ?? null;
      const minutes = travelMinutes(body.travel_minutes, row?.travel_minutes ?? DEFAULT_AIRPORT_TRAVEL);
      // A trip with every stage done is over: turning travel on again starts a new trip (a same-day return flight).
      const finished = parseStages(row?.stages).length === STAGES.length;
      if (row) await env.DB.prepare(`UPDATE travel_days SET status = 'on', depart_at = ?, travel_minutes = ?, stages = ?, updated_at = ? WHERE id = ?`).bind(finished ? departAt(date, tz, body.depart) : depart, minutes, finished ? "[]" : row.stages, at, row.id).run();
      else await env.DB.prepare(`INSERT INTO travel_days (date, source, depart_at, travel_minutes, created_at, updated_at) VALUES (?, 'manual', ?, ?, ?, ?)`).bind(date, depart, minutes, at, at).run();
      break;
    }
    case "trip": {
      if (!row) throw new Bad("no travel day today");
      const depart = body.depart === undefined ? row.depart_at : departAt(date, tz, body.depart);
      const minutes = travelMinutes(body.travel_minutes, row.travel_minutes);
      await env.DB.prepare(`UPDATE travel_days SET depart_at = ?, travel_minutes = ?, updated_at = ? WHERE id = ?`).bind(depart, minutes, at, row.id).run();
      break;
    }
    case "off": {
      // Also for a flight found in the calendar: the row stays as "off", so the detector does not turn it on again today.
      if (row) await env.DB.prepare(`UPDATE travel_days SET status = 'off', updated_at = ? WHERE id = ?`).bind(at, row.id).run();
      else await env.DB.prepare(`INSERT INTO travel_days (date, source, status, created_at, updated_at) VALUES (?, 'manual', 'off', ?, ?)`).bind(date, at, at).run();
      break;
    }
    case "stage": {
      if (!row || row.status !== "on") throw new Bad("travel day is off");
      if (!isStageKey(body.key)) throw new Bad("unknown stage");
      if (typeof body.done !== "boolean") throw new Bad("done must be true or false");
      const set = new Set<StageKey>(parseStages(row.stages));
      if (body.done) set.add(body.key);
      else set.delete(body.key);
      await env.DB.prepare(`UPDATE travel_days SET stages = ?, updated_at = ? WHERE id = ?`).bind(JSON.stringify([...set]), at, row.id).run();
      break;
    }
    default:
      throw new Bad("action must be on, off, trip or stage");
  }
  return view(await rowFor(env, date), date, tz, false);
}

export async function handleTravel(request: Request, env: Env, url: URL, deps: { now?: Date; calFetch?: Fetcher } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/travel") return null;
  const now = deps.now ?? new Date();
  if (request.method === "GET") return json(await getTravel(env, now, deps.calFetch));
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: Record<string, unknown>;
  try {
    const b = await request.json();
    if (!b || typeof b !== "object") throw new Error();
    body = b as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  try {
    return json(await postTravel(env, now, body));
  } catch (e) {
    if (e instanceof Bad) return json({ error: "invalid", reason: e.message }, 400);
    throw e;
  }
}
