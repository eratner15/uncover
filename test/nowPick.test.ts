import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleHome } from "../src/home";
import { pickOneThing } from "../src/shared/home";
import type { Env } from "../src/env";

const T = (id: number, extra: Record<string, unknown> = {}) => ({ id, name: `T${id}`, status: "active", sweep_rating: null, rank_position: id, next_step: null as string | null, focus_slot: id, last_activity_at: null as string | null, ...extra });

describe("pick for right now (M6 item 7)", () => {
  const top = [T(1), T(2, { last_activity_at: "2026-12-10T12:00:00Z" }), T(3, { next_step: "Open the deck" }), T(4, { last_activity_at: "2026-12-10T20:00:00Z", next_step: "x" })];
  it("no taps, medium or high: the top thread", () => {
    expect(pickOneThing(top, null)).toEqual({ thread: top[0], why: null });
    expect(pickOneThing(top, { energy: "high", minutes: 120 }).thread!.id).toBe(1);
    expect(pickOneThing(top, { energy: "medium", minutes: 30 }).thread!.id).toBe(1);
  });
  it("low energy: the thread moved last, among the top 3 only", () => {
    const r = pickOneThing(top, { energy: "low", minutes: null });
    expect(r.thread!.id).toBe(2);
    expect(r.why).toMatch(/moved last/);
  });
  it("15 minutes: a thread that already has a next step", () => {
    const r = pickOneThing(top, { energy: null, minutes: 15 });
    expect(r.thread!.id).toBe(3);
    expect(r.why).toMatch(/already has a next step/);
  });
  it("nothing active: null", () => {
    expect(pickOneThing([], { energy: "low", minutes: 15 })).toEqual({ thread: null, why: null });
  });
});

describe("POST /api/home/now", () => {
  const NOW = new Date("2026-12-10T15:00:00Z");
  const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
  const post = (e: Env, body: unknown) => handleHome(new Request("https://x/api/home/now", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/home/now"), { now: () => NOW })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
  it("one tap each; the other value is kept; bad values refused", async () => {
    const e = env();
    expect((await post(e, { energy: "low" })).body.now_state).toEqual({ energy: "low", minutes: null });
    expect((await post(e, { minutes: 30 })).body.now_state).toEqual({ energy: "low", minutes: 30 });
    expect((await post(e, { energy: "tired" })).status).toBe(400);
    expect((await post(e, { minutes: 45 })).status).toBe(400);
  });
});

describe("the 60 / 25 / 15 split in the pick", () => {
  const D = (id: number, domain: string, extra: Record<string, unknown> = {}) => ({ ...T(id, extra), domain });
  const top = [D(1, "Cafecito"), D(2, "LCS"), D(3, "Joy+Revenue"), D(4, "LCS")];
  const split = (lcs: number, caf: number, joy: number, total = 300) => ({ total, rows: [{ domain: "LCS", pct: lcs, target: 60 }, { domain: "Cafecito", pct: caf, target: 25 }, { domain: "Joy+Revenue", pct: joy, target: 15 }] });
  it("an area 15 or more points under target moves the pick, inside the top 3 only", () => {
    const r = pickOneThing(top, null, split(30, 60, 10));
    expect(r.thread!.id).toBe(2);
    expect(r.why).toBe("Time split: LCS has 30% of your focus time this week. The target is 60%.");
  });
  it("close to target, too little time logged, or the top thread already in the area: no move", () => {
    expect(pickOneThing(top, null, split(50, 35, 15)).thread!.id).toBe(1);
    expect(pickOneThing(top, null, split(0, 100, 0, 45)).thread!.id).toBe(1);
    expect(pickOneThing([D(2, "LCS"), D(1, "Cafecito")], null, split(30, 60, 10))).toEqual({ thread: expect.objectContaining({ id: 2 }), why: null });
    expect(pickOneThing([D(1, "Cafecito"), D(3, "Personal")], null, split(30, 60, 10)).thread!.id).toBe(1);
  });
  it("energy and time taps win over the split", () => {
    const t = [D(1, "Cafecito", { last_activity_at: "2026-12-10T20:00:00Z" }), D(2, "LCS"), D(3, "Joy+Revenue", { last_activity_at: "2026-12-10T21:00:00Z" })];
    expect(pickOneThing(t, { energy: "low", minutes: null }, split(30, 60, 10)).thread!.id).toBe(3);
    expect(pickOneThing(t, { energy: "high", minutes: 60 }, split(30, 60, 10)).thread!.id).toBe(2);
  });
});

describe("GET /api/home uses this week's focus minutes", () => {
  const NOW = new Date("2026-12-10T15:00:00Z");
  it("LCS far under 60%: an LCS thread in the top 3 comes first", async () => {
    const e: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    const ids = (await e.DB.prepare(`SELECT id, domain FROM threads WHERE domain IN ('LCS','Cafecito') ORDER BY domain, id`).all<{ id: number; domain: string }>()).results;
    const caf = ids.find((r) => r.domain === "Cafecito")!.id, lcs = ids.find((r) => r.domain === "LCS")!.id;
    await e.DB.prepare(`UPDATE threads SET focus_slot = NULL`).run();
    await e.DB.prepare(`UPDATE threads SET focus_slot = 1, status = 'active' WHERE id = ?`).bind(caf).run();
    await e.DB.prepare(`UPDATE threads SET focus_slot = 2, status = 'active' WHERE id = ?`).bind(lcs).run();
    await e.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, in_focus, started_at, ended_at, planned_minutes) VALUES (?, 'Write the brief', 1, '2026-12-09T14:00:00Z', '2026-12-09T16:00:00Z', 120)`).bind(caf).run();
    const r = await handleHome(new Request("https://x/api/home"), e, new URL("https://x/api/home"), { now: () => NOW });
    const body = (await r!.json()) as any;
    expect(body.one_thing.thread_id).toBe(lcs);
    expect(body.one_thing.why).toMatch(/^Time split: LCS has 0%/);
  });
});
