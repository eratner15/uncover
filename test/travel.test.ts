import { describe, expect, it } from "vitest";
import { handleTravel } from "../src/travel";
import { handleMorning } from "../src/morning";
import { getHome } from "../src/home";
import { AIRPORT_BUFFER_MINUTES, STAGES, airportTimes, findFlight, looksLikeFlight, nextStage, parseClock, parseStages } from "../src/shared/travel";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";
import type { DayEvent } from "../src/shared/ics";

const NOW = new Date("2026-12-07T12:30:00Z"); // 7:30 AM in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const ICS = (summary: string, start: string, end: string, location = "") =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${summary}\r\nSUMMARY:${summary}\r\n${location ? `LOCATION:${location}\r\n` : ""}DTSTART:${start}\r\nDTEND:${end}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const CAL = { CALENDAR_ICS_URLS: "https://calendar.google.com/calendar/ical/secret/basic.ics" };
async function get(e: Env, ics?: string, now = NOW) {
  const r = (await handleTravel(new Request("https://x/api/travel"), e, new URL("https://x/api/travel"), { now, calFetch: async () => ics ?? "" }))!;
  return (await r.json()) as any;
}
async function post(e: Env, body: unknown, now = NOW) {
  const r = (await handleTravel(new Request("https://x/api/travel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/travel"), { now }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const ev = (title: string, start = "2026-12-07T19:00:00.000Z", location: string | null = null, allDay = false): DayEvent =>
  ({ title, start, end: start, allDay, location, source: "g", busy: true });

describe("flight detection", () => {
  it("finds flight numbers, airport pairs and flight words", () => {
    for (const t of ["AA 1234 to LGA", "UA2071", "B6 55 MIA-JFK", "MIA to LGA", "MIA → BOS", "Flight to Chicago", "Fly to Denver", "Boarding: DL 402"]) {
      expect(looksLikeFlight(ev(t)), t).toBe(true);
    }
  });
  it("leaves ordinary events and airport errands alone", () => {
    for (const t of ["Standup", "Lunch with Ana", "Pick up Ana at the airport", "UA review with the team", "Call the bank", "LCS research sync"]) {
      expect(looksLikeFlight(ev(t)), t).toBe(false);
    }
    expect(looksLikeFlight(ev("Flight to Chicago", undefined, null, true))).toBe(false); // all-day: not a departure
    expect(looksLikeFlight(ev("Trip to Austin", undefined, "MIA International Airport"))).toBe(true);
    expect(looksLikeFlight(ev("Coffee", undefined, "Terminal 3 Starbucks"))).toBe(false);
  });
  it("picks the first flight that has not left yet", () => {
    const f = findFlight([ev("Standup", "2026-12-07T14:00:00.000Z"), ev("AA 2 back", "2026-12-07T23:00:00.000Z"), ev("AA 1 out", "2026-12-07T15:00:00.000Z"), ev("AA 0 early", "2026-12-07T10:00:00.000Z")], NOW);
    expect(f).toEqual({ start: "2026-12-07T15:00:00.000Z" });
    expect(findFlight([ev("Standup")], NOW)).toBeNull();
  });
});

describe("travel day logic", () => {
  it("leave-by: at the airport 90 minutes before, then the transition formula", () => {
    const t = airportTimes(new Date("2026-12-07T19:00:00Z"), 30);
    expect(AIRPORT_BUFFER_MINUTES).toBe(90);
    expect(t.atAirportBy.toISOString()).toBe("2026-12-07T17:30:00.000Z");
    expect(t.leaveBy.toISOString()).toBe("2026-12-07T16:30:00.000Z"); // 30 x 1.5 + 15 = 60 minutes earlier
  });
  it("seven stages in order, one-pocket reminders, plain copy", () => {
    expect(STAGES.map((s) => s.key)).toEqual(["home", "car", "security", "gate", "board", "arrive", "hotel"]);
    expect(STAGES.filter((s) => s.onePocket).map((s) => s.key)).toEqual(["home", "car", "security", "board", "arrive"]);
    for (const s of STAGES) {
      expect(s.line).not.toMatch(/[—–!]/);
      for (const sentence of s.line.split(/(?<=[.?])\s+/)) expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20);
    }
  });
  it("stages parse safely and the next stage is the first one not done", () => {
    expect(parseStages('["gate","home","bogus"]')).toEqual(["home", "gate"]);
    expect(parseStages("not json")).toEqual([]);
    expect(nextStage(["home", "car"])?.key).toBe("security");
    expect(nextStage(STAGES.map((s) => s.key))).toBeNull();
    expect(parseClock("14:05")).toEqual({ h: 14, m: 5 });
    expect(parseClock("25:00")).toBeNull();
  });
});

describe("travel API", () => {
  it("a flight in today's calendar turns the day on, with leave-by, and never returns the title", async () => {
    const e = env(CAL);
    const t = await get(e, ICS("AA 1234 MIA-LGA", "20261207T190000Z", "20261207T220000Z"));
    expect(t).toMatchObject({ date: "2026-12-07", on: true, source: "calendar", depart_at: "2026-12-07T19:00:00.000Z", leave_by: "2026-12-07T16:30:00.000Z" });
    expect(t.line).toBe("Leave by 11:30 AM. Be at the airport by 12:30 PM. Flight at 2:00 PM.");
    expect(t.next.key).toBe("home");
    expect(JSON.stringify(t)).not.toMatch(/AA 1234|MIA-LGA/);
    const row = await e.DB.prepare(`SELECT * FROM travel_days`).first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toMatch(/AA 1234|MIA-LGA/);
  });

  it("'Not a travel day' sticks for the date, even with the flight still in the calendar", async () => {
    const e = env(CAL);
    const ics = ICS("Flight to Chicago", "20261207T190000Z", "20261207T220000Z");
    expect((await get(e, ics)).on).toBe(true);
    expect((await post(e, { action: "off" })).body).toMatchObject({ on: false, turned_off: true });
    expect((await get(e, ics)).on).toBe(false);
    // Tomorrow is a new day.
    expect((await get(e, ICS("Flight home", "20261208T190000Z", "20261208T220000Z"), new Date("2026-12-08T12:30:00Z"))).on).toBe(true);
  });

  it("no calendar: Evan turns it on by hand with a departure time, then ticks stages", async () => {
    const e = env();
    expect((await get(e)).on).toBe(false);
    const on = await post(e, { action: "on", depart: "14:05", travel_minutes: 45 });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ on: true, source: "manual", depart_at: "2026-12-07T19:05:00.000Z", travel_minutes: 45 });
    expect(on.body.leave_by).toBe("2026-12-07T16:12:00.000Z"); // 19:05 - 90 - (45 x 1.5 + 15) = 16:12:30, rounded down
    let s = await post(e, { action: "stage", key: "home", done: true });
    s = await post(e, { action: "stage", key: "car", done: true });
    expect(s.body.next.key).toBe("security");
    s = await post(e, { action: "stage", key: "car", done: false });
    expect(s.body.next.key).toBe("car");
    expect(s.body.stages.filter((x: any) => x.done).map((x: any) => x.key)).toEqual(["home"]);
    // Without a time it still works: stages only, no leave-by.
    const e2 = env();
    expect((await post(e2, { action: "on" })).body).toMatchObject({ on: true, depart_at: null, leave_by: null, line: null });
    expect((await post(e2, { action: "trip", depart: "09:30" })).body.depart_at).toBe("2026-12-07T14:30:00.000Z");
    // Ending and turning on again keeps a trip in progress, but a finished trip starts fresh (same-day return).
    await post(e2, { action: "stage", key: "home", done: true });
    await post(e2, { action: "off" });
    expect((await post(e2, { action: "on" })).body.stages.filter((x: any) => x.done).map((x: any) => x.key)).toEqual(["home"]);
    for (const k of STAGES.map((s) => s.key)) await post(e2, { action: "stage", key: k, done: true });
    const again = await post(e2, { action: "on", depart: "18:00" });
    expect(again.body).toMatchObject({ next: { key: "home" }, depart_at: "2026-12-07T23:00:00.000Z" });
  });

  it("refuses bad input", async () => {
    const e = env();
    expect((await post(e, { action: "fly" })).status).toBe(400);
    expect((await post(e, { action: "stage", key: "home", done: true })).status).toBe(400); // off
    await post(e, { action: "on" });
    expect((await post(e, { action: "stage", key: "lounge", done: true })).status).toBe(400);
    expect((await post(e, { action: "stage", key: "home", done: "yes" })).status).toBe(400);
    expect((await post(e, { action: "on", depart: "2 PM" })).status).toBe(400);
    expect((await post(e, { action: "on", travel_minutes: 7 })).status).toBe(400);
    const r = await handleTravel(new Request("https://x/api/travel", { method: "POST", body: "{" }), e, new URL("https://x/api/travel"), { now: NOW });
    expect(r!.status).toBe(400);
  });
});

describe("travel day lowers the daily target (section 10.3)", () => {
  async function seed(e: Env) {
    const ids = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 2`).all<{ id: number }>()).results.map((r) => r.id);
    await e.DB.prepare(`UPDATE threads SET focus_slot = 1, status = 'active', rank_position = 1, name = 'Zenith', next_step = 'send the proposal' WHERE id = ?`).bind(ids[0]).run();
    await e.DB.prepare(`UPDATE threads SET focus_slot = 2, status = 'active', rank_position = 2, name = 'LCS', next_step = 'review the model' WHERE id = ?`).bind(ids[1]).run();
    await e.DB.prepare(`INSERT INTO evening_reviews (date, tomorrow_first_step) VALUES ('2026-12-06', 'Call the bank')`).run();
  }
  it("Home shows one thing and the morning launch pre-fills one", async () => {
    const e = env();
    await seed(e);
    await e.DB.prepare(`INSERT INTO checkins (type, date, top_three, done) VALUES ('morning', '2026-12-07', '["A","B","C"]', '[false,false,false]')`).run();
    expect(((await getHome(e, NOW)) as any).top_three.items).toHaveLength(3);
    await post(e, { action: "on" });
    const home = (await getHome(e, NOW)) as any;
    expect(home.travel).toBe(true);
    expect(home.top_three).toMatchObject({ travel: true, items: [{ text: "A", done: false }] });
    // The saved list keeps all three for when travel day ends.
    expect(await e.DB.prepare(`SELECT top_three FROM checkins`).first("top_three")).toBe('["A","B","C"]');
    const m = (await (await handleMorning(new Request("https://x/api/morning"), e, new URL("https://x/api/morning"), { now: NOW }))!.json()) as any;
    expect(m.travel).toBe(true);
    expect(m.suggested).toEqual(["Call the bank"]);
  });
});
