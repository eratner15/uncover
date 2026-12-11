// M11 item 2: planned versus actual Day Ring.
import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleBrain } from "../src/brain";
import { emptyRing, paintForward } from "../src/shared/brain";
import { actualRing, compareDay, coveredMinutes, minutesText } from "../src/shared/dayActual";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z"); // Friday 10 AM in New York
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 51)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = (e: Env, path: string, method = "GET", body?: unknown, now = NOW) =>
  handleBrain(new Request(`https://x${path}`, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    e, new URL(`https://x${path}`), { now: () => now }).then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));

/** Sleep 11 PM to 7 AM, deep work 9 AM to noon. */
const weekday = () => paintForward(paintForward(emptyRing(), "sleep", 46, 13), "deep", 18, 23);

describe("plan against actual (pure)", () => {
  it("counts covered minutes once and up to a limit", () => {
    expect(coveredMinutes([{ from: 540, to: 600 }, { from: 570, to: 630 }])).toBe(90);
    expect(coveredMinutes([{ from: 540, to: 660 }], 600)).toBe(60);
    expect(coveredMinutes([{ from: -20, to: 30 }, { from: 1430, to: 1500 }])).toBe(40);
  });
  it("marks a slot as deep work when 15 minutes or more of it are covered", () => {
    const r = actualRing([{ from: 540, to: 575 }]); // 9:00 to 9:35
    expect(r[18]).toBe("deep");
    expect(r[19]).toBeNull(); // 5 minutes of the 9:30 slot
    expect(actualRing([{ from: 555, to: 585 }]).filter(Boolean)).toHaveLength(2); // 15 + 15
  });
  it("writes minutes in plain words", () => {
    expect(["45 min", "1 h", "1.5 h", "1 h 20 min"]).toEqual([minutesText(45), minutesText(60), minutesText(90), minutesText(80)]);
  });
  it("compares deep work so far with the plan, in kind words", () => {
    const plan = weekday();
    expect(compareDay(null, [], 600).line).toBe("Paint your typical weekday to compare today with it.");
    expect(compareDay(plan, [], 480).line).toBe("Your deep work block starts at 9 AM.");
    expect(compareDay(plan, [], 600).line).toBe("You planned 1 h of deep work by now. None logged yet. One focus session counts.");
    const c = compareDay(plan, [{ from: 520, to: 580 }], 600); // 8:40 to 9:40
    expect(c).toMatchObject({ planned_min: 60, planned_total_min: 180, actual_min: 60, in_window_min: 40 });
    expect(c.line).toBe("Deep work so far: 1 h of 1 h planned by now. 40 min of it in your planned window.");
    expect(compareDay(plan, [{ from: 420, to: 465 }], 500).line).toBe("Deep work so far: 45 min, before your planned block. Your deep work block starts at 9 AM.");
    expect(compareDay(plan, [{ from: 540, to: 600 }], 1300).line).toMatch(/of 3 h planned by now/);
  });
  it("says rest counts on a weekend, and nothing to compare with no deep work painted", () => {
    expect(compareDay(weekday(), [], 600, { weekend: true }).line).toBe("Weekend. Your weekday ring does not apply. Rest counts.");
    expect(compareDay(weekday(), [], 600, { weekend: true, travel: true }).line).toMatch(/You planned/);
    expect(compareDay(paintForward(emptyRing(), "sleep", 46, 13), [], 600).line).toMatch(/no deep work painted/);
  });
  it("never uses streak, points or badge words, or em dashes", () => {
    const lines = [compareDay(null, [], 600), compareDay(weekday(), [], 600), compareDay(weekday(), [{ from: 540, to: 600 }], 700), compareDay(weekday(), [], 600, { weekend: true })].map((c) => c.line);
    for (const l of lines) { expect(l).not.toMatch(/streak|points|badge|in a row/i); expect(l).not.toContain("—"); }
  });
});

describe("GET /api/brain/today", () => {
  async function session(e: Env, start: string, end: string | null) {
    const t = await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 1`).first<{ id: number }>();
    await e.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, in_focus, started_at, ended_at, planned_minutes) VALUES (?, 'Write', 1, ?, ?, 25)`).bind(t!.id, start, end).run();
  }
  it("without a key: no plan, but today's focus sessions still show", async () => {
    const e = env();
    await session(e, "2026-12-11T14:10:00Z", "2026-12-11T14:40:00Z"); // 9:10 to 9:40 AM
    await session(e, "2026-12-10T14:00:00Z", "2026-12-10T15:00:00Z"); // yesterday: not counted
    const r = await call(e, "/api/brain/today");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ date: "2026-12-11", now_min: 600, planned: null, travel: false, weekend: false, actual_min: 30 });
    expect(r.body.actual[18]).toBe("deep");
    expect(r.body.line).toBe("Paint your typical weekday to compare today with it. Deep work so far: 30 min.");
    expect((await call(e, "/api/brain/today", "POST", {})).status).toBe(405);
  });
  it("with a saved weekday ring: compares, and a running session counts up to now", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    expect((await call(e, "/api/brain/weekday_ring", "PUT", { data: weekday() })).body.saved).toBe(true);
    await session(e, "2026-12-11T14:30:00Z", null); // 9:30 AM, still running at 10
    const r = await call(e, "/api/brain/today");
    expect(r.body.planned[18]).toBe("deep");
    expect(r.body).toMatchObject({ planned_min: 60, actual_min: 30, in_window_min: 30 });
    expect(r.body.line).toBe("Deep work so far: 30 min of 1 h planned by now. 30 min of it in your planned window.");
  });
  it("a session across midnight counts only its part of today", async () => {
    const e = env();
    await session(e, "2026-12-11T04:30:00Z", "2026-12-11T05:30:00Z"); // 11:30 PM to 12:30 AM New York
    const r = await call(e, "/api/brain/today");
    expect(r.body.actual_min).toBe(30);
  });
});
