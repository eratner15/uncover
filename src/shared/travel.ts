// Travel day mode (MASTER_PROMPT.md section 10.3, and 9.2.2 box breath at the gate). Pure logic, no DOM, no clock.
// "Travel days and out of routine days drop his follow-through" (section 2). On a travel day the app:
//   1. finds the flight in today's calendar (or Evan turns travel day on by hand),
//   2. gives one stage at a time (home, car, security, gate, board, arrive, hotel) with the one-pocket rule,
//   3. lowers the daily task target to one thing.
// Calendar titles are never stored: only the departure time is kept.
import type { DayEvent } from "./ics";

export const STAGES = [
  { key: "home", title: "Leave home", line: "One pocket: phone, wallet, keys, ID. Touch each one. Then walk out.", onePocket: true },
  { key: "car", title: "Car", line: "Bags in the car. ID and phone in the one pocket. Go at the leave-by time.", onePocket: true },
  { key: "security", title: "Security", line: "In the line: ID and phone in your hand. After the scan: everything back in the one pocket.", onePocket: true },
  { key: "gate", title: "Gate", line: "Find your gate first. Then food, calls or work. A short breath here resets the day.", onePocket: false },
  { key: "board", title: "Board", line: "Before you stand up: one pocket check. Phone, wallet, ID, charger.", onePocket: true },
  { key: "arrive", title: "Arrive", line: "Before you leave the seat: one pocket check. Look back at the seat once.", onePocket: true },
  { key: "hotel", title: "Hotel", line: "Put keys, wallet and phone in one spot in the room. Use the same spot every trip.", onePocket: false },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];
export const STAGE_KEYS: readonly StageKey[] = STAGES.map((s) => s.key);

export function isStageKey(v: unknown): v is StageKey {
  return typeof v === "string" && (STAGE_KEYS as readonly string[]).includes(v);
}

/** Minutes at the airport before departure (bag drop, security, walk to the gate). */
export const AIRPORT_BUFFER_MINUTES = 90;
export const DEFAULT_AIRPORT_TRAVEL = 30;
export const AIRPORT_TRAVEL_CHOICES = [15, 30, 45, 60] as const;
/** The daily task target on a travel day (section 10.3: lower it automatically). */
export const TRAVEL_TOP_TARGET = 1;

// Airline flight numbers: two-character IATA code (letters, or a letter and a digit) and 1 to 4 digits, for example
// "AA 1234", "B6 55", "UA2071". Airport pairs: "MIA to LGA", "MIA-LGA", "MIA → LGA". Words: "flight", "fly to".
const FLIGHT_NO = /\b(?:AA|AS|B6|DL|F9|G4|HA|NK|UA|WN|AC|AF|AM|AV|BA|CM|IB|KL|LA|LH|TK|WS|Y4)\s?\d{1,4}\b/;
const AIRPORT_PAIR = /\b[A-Z]{3}\s*(?:-|–|→|->|to)\s*[A-Z]{3}\b/;
const FLIGHT_WORD = /\b(flight|fly(?:ing)?\s+to|departs?|boarding)\b/i;
const AIRPORT_PLACE = /\b(airport|int'?l|international|terminal)\b/i;
// A calendar entry about an airport that is not a flight ("Pick up Ana at the airport").
const NOT_FLIGHT = /\b(pick\s*up|drop\s*off|meet)\b/i;

/** True when a calendar event looks like a flight. Conservative: a wrong guess costs one "Not today" tap. */
export function looksLikeFlight(e: Pick<DayEvent, "title" | "location" | "allDay">): boolean {
  if (e.allDay) return false;
  const title = e.title ?? "";
  if (NOT_FLIGHT.test(title)) return false;
  if (FLIGHT_NO.test(title) || AIRPORT_PAIR.test(title) || FLIGHT_WORD.test(title)) return true;
  return AIRPORT_PLACE.test(e.location ?? "") && /\b(to|trip)\b/i.test(title);
}

/** The first flight that has not left yet (or left less than 1 hour ago), or null. */
export function findFlight(events: readonly DayEvent[], now: Date): { start: string } | null {
  const soon = events
    .filter((e) => looksLikeFlight(e) && Date.parse(e.start) > now.getTime() - 3600_000)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  return soon ? { start: soon.start } : null;
}

export interface AirportTimes {
  /** Be at the airport by this time. */
  atAirportBy: Date;
  /** Leave by this time: the transition coach formula (section 10.3) with the airport arrival as the event start. */
  leaveBy: Date;
}

export function airportTimes(departure: Date, travelMinutes: number): AirportTimes {
  const atAirportBy = new Date(departure.getTime() - AIRPORT_BUFFER_MINUTES * 60_000);
  const t = Math.max(0, travelMinutes);
  // Round down to the whole minute: earlier, never later.
  const leaveBy = new Date(Math.floor((atAirportBy.getTime() - (t * 1.5 + 15) * 60_000) / 60_000) * 60_000);
  return { atAirportBy, leaveBy };
}

/** Stages done, as stored (a JSON array of keys). Unknown keys are dropped; order follows STAGES. */
export function parseStages(json: string | null | undefined): StageKey[] {
  let raw: unknown = [];
  try {
    raw = JSON.parse(json || "[]");
  } catch {
    raw = [];
  }
  const set = new Set(Array.isArray(raw) ? raw.filter(isStageKey) : []);
  return STAGE_KEYS.filter((k) => set.has(k));
}

/** The first stage not done yet, or null when every stage is done. */
export function nextStage(done: readonly StageKey[]): (typeof STAGES)[number] | null {
  return STAGES.find((s) => !done.includes(s.key)) ?? null;
}

/** "HH:MM" (24 h) or null. */
export function parseClock(v: unknown): { h: number; m: number } | null {
  if (typeof v !== "string") return null;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v.trim());
  return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
}
