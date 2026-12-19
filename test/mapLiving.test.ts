// Living map (M10 item 3): accept, swap or remove the active 7; park, kill or absorb other threads;
// north stars and the brain profile; stars that glow after activity and fade after a close.
import { describe, expect, it } from "vitest";
import { handleMap } from "../src/map";
import { handleNorthStar } from "../src/northstar";
import { handleBrain } from "../src/brain";
import { handleCoachThread } from "../src/coachThread";
import { applySevenChange, chosenSeven, otherThreads, parseSevenChange, starLife, toYou, type MapThread } from "../src/shared/map";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 51)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50", ...extra });

async function call(e: Env, method: string, path: string, body?: unknown) {
  const init: RequestInit = method === "POST" ? { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) } : { method };
  const req = new Request(`https://x${path}`, init);
  const r = (await handleMap(req, e, new URL(req.url), { now: () => NOW }))!;
  return { status: r.status, body: (await r.json()) as any };
}

const t = (id: number, over: Partial<MapThread & { merged_into: number | null }> = {}) => ({
  id, name: `T${id}`, domain: "LCS", status: "active", sweep_rating: "alive", rescued: 0, rank_position: id,
  next_step: null, why_it_matters: null, definition_of_done: null, stall_reason: null, last_heard: null, merged_into: null as number | null, ...over,
});

/** Nine ranked open threads (ids 1 to 9), 3 parked (12 to 14), the rest parked by the sweep, 2 killed. */
async function seed(e: Env): Promise<void> {
  const db = e.DB;
  await db.prepare(`UPDATE threads SET sweep_rating = 'parked', status = 'parked' WHERE domain != 'Self'`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'alive', status = 'active', rank_position = id WHERE id BETWEEN 1 AND 9 AND domain != 'Self'`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'dead', status = 'killed' WHERE id IN (20, 21)`).run();
}

const sevenIds = (b: any) => (b.active_seven as Array<{ id: number }>).map((x) => x.id);
const othersIds = (b: any) => (b.others as Array<{ id: number }>).map((x) => x.id);

describe("living map rules (pure)", () => {
  it("recommends the ranked 7, then follows his saved set and drops closed, parked or merged threads", () => {
    const list = Array.from({ length: 9 }, (_, i) => t(i + 1));
    expect(chosenSeven(list, null).map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    list[1] = t(2, { status: "killed" });
    list[2] = t(3, { status: "parked" });
    list[3] = t(4, { merged_into: 1 });
    expect(chosenSeven(list, [9, 2, 3, 4, 1]).map((x) => x.id)).toEqual([9, 1]);
  });

  it("lists every other open thread, alive first, never closed or merged ones", () => {
    const list = [t(1), t(2, { status: "parked", sweep_rating: "parked" }), t(3, { status: "killed" }), t(4, { merged_into: 1, status: "done" }), t(5, { status: "stalled", sweep_rating: "stuck" })];
    expect(otherThreads(list, [1]).map((x) => x.id)).toEqual([5, 2]);
  });

  it("checks each change to the 7", () => {
    const ok = () => true;
    expect(applySevenChange([1, 2], { action: "accept" }, ok)).toEqual({ ids: [1, 2] });
    expect(applySevenChange([], { action: "accept" }, ok)).toHaveProperty("error");
    expect(applySevenChange([1, 2, 3], { action: "swap", out_id: 2, in_id: 9 }, ok)).toEqual({ ids: [1, 9, 3] });
    expect(applySevenChange([1, 2, 3], { action: "swap", out_id: 8, in_id: 9 }, ok)).toHaveProperty("error");
    expect(applySevenChange([1, 2, 3], { action: "swap", out_id: 1, in_id: 3 }, ok)).toHaveProperty("error");
    expect(applySevenChange([1, 2, 3], { action: "swap", out_id: 1, in_id: 9 }, () => false)).toHaveProperty("error");
    expect(applySevenChange([1, 2, 3], { action: "remove", thread_id: 2 }, ok)).toEqual({ ids: [1, 3] });
    expect(applySevenChange([1, 2, 3, 4, 5, 6, 7], { action: "add", thread_id: 9 }, ok)).toEqual({ error: "Your active 7 is full. Swap a thread out." });
    expect(applySevenChange([1], { action: "add", thread_id: 9 }, ok)).toEqual({ ids: [1, 9] });
  });

  it("parses only clear changes", () => {
    expect(parseSevenChange({ action: "accept" })).toEqual({ action: "accept" });
    expect(parseSevenChange({ action: "swap", out_id: 1, in_id: 1 })).toBeNull();
    expect(parseSevenChange({ action: "swap", out_id: 1, in_id: "2" })).toBeNull();
    expect(parseSevenChange({ action: "remove", thread_id: 0 })).toBeNull();
    expect(parseSevenChange({ action: "drop", thread_id: 3 })).toBeNull();
  });

  it("brightens a star after activity in the last 24 hours and fades a thread closed in the last 24 hours", () => {
    const hour = (h: number) => new Date(NOW.getTime() - h * 3600000).toISOString();
    expect(starLife({ ...t(1), last_activity_at: hour(2) }, NOW)).toEqual({ lit: true, fading: false });
    expect(starLife({ ...t(1), last_activity_at: hour(30) }, NOW)).toEqual({ lit: false, fading: false });
    expect(starLife({ ...t(1, { status: "killed" }), last_activity_at: hour(1), updated_at: hour(1) }, NOW)).toEqual({ lit: false, fading: true });
    expect(starLife({ ...t(1, { status: "done" }), updated_at: hour(40) }, NOW)).toEqual({ lit: false, fading: false });
  });

  it("turns the coach lines of the brain profile into lines for Evan", () => {
    expect(toYou("Transitions that hurt (he picked): bedtime.")).toBe("Transitions that hurt (you picked): bedtime.");
    expect(toYou("ADHD patterns he rates 4 or 5 of 5: x.")).toBe("ADHD patterns you rate 4 or 5 of 5: x.");
  });
});

describe("living map API", () => {
  it("shows the recommended 7, the other threads and empty north stars and brain lines", async () => {
    const e = env();
    await seed(e);
    const { body } = await call(e, "GET", "/api/map");
    expect(body.seven_status).toBe("recommended");
    expect(sevenIds(body)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(othersIds(body).slice(0, 2)).toEqual([8, 9]);
    expect(othersIds(body)).not.toContain(20);
    expect(body.north_stars).toEqual([]);
    expect(body.brain_lines).toEqual([]);
    expect(body.stars.filter((s: any) => s.label).map((s: any) => s.id).sort((a: number, b: number) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("accepts the set, then swaps in a parked thread (it becomes active) and keeps it accepted", async () => {
    const e = env();
    await seed(e);
    let r = await call(e, "POST", "/api/map/seven", { action: "accept" });
    expect(r.body.ok).toBe(true);
    expect(r.body.map.seven_status).toBe("accepted");
    r = await call(e, "POST", "/api/map/seven", { action: "swap", out_id: 3, in_id: 12 });
    expect(r.status).toBe(200);
    expect(sevenIds(r.body.map)).toEqual([1, 2, 12, 4, 5, 6, 7]);
    expect(r.body.map.seven_status).toBe("accepted");
    expect(othersIds(r.body.map)).toContain(3);
    const t12 = await e.DB.prepare(`SELECT status, decision_due_at FROM threads WHERE id = 12`).first<{ status: string; decision_due_at: string | null }>();
    expect(t12).toEqual({ status: "active", decision_due_at: null });
    const ev = await e.DB.prepare(`SELECT COUNT(*) n FROM thread_events WHERE source = 'map'`).first<number>("n");
    expect(ev).toBe(3); // back in the 7, moved in, moved out
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM map_seven`).first<number>("n"))).toBe(2);
  });

  it("removes one without filling the gap, then adds one back; refuses a closed thread and a full set", async () => {
    const e = env();
    await seed(e);
    let r = await call(e, "POST", "/api/map/seven", { action: "remove", thread_id: 2 });
    expect(sevenIds(r.body.map)).toEqual([1, 3, 4, 5, 6, 7]);
    expect(r.body.map.seven_status).toBe("changed");
    const t2 = await e.DB.prepare(`SELECT status FROM threads WHERE id = 2`).first<string>("status");
    expect(t2).toBe("active");
    r = await call(e, "POST", "/api/map/seven", { action: "add", thread_id: 20 });
    expect(r.status).toBe(400);
    expect(r.body.reason).toBe("That thread cannot join the active 7.");
    r = await call(e, "POST", "/api/map/seven", { action: "add", thread_id: 9 });
    expect(sevenIds(r.body.map)).toEqual([1, 3, 4, 5, 6, 7, 9]);
    r = await call(e, "POST", "/api/map/seven", { action: "add", thread_id: 8 });
    expect(r.status).toBe(400);
  });

  it("drops a thread from the saved 7 when the weekly review or the coach parks it", async () => {
    const e = env();
    await seed(e);
    await call(e, "POST", "/api/map/seven", { action: "accept" });
    const req = new Request("https://x/api/coach/thread", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "park", thread_id: 4 }) });
    await handleCoachThread(req, e, new URL(req.url), { now: () => NOW });
    const { body } = await call(e, "GET", "/api/map");
    expect(sevenIds(body)).toEqual([1, 2, 3, 5, 6, 7]);
  });

  it("parks and kills other threads with the shared status change; a kill fades the star", async () => {
    const e = env();
    await seed(e);
    let r = await call(e, "POST", "/api/map/thread", { action: "park", thread_id: 8 });
    expect(r.body.ok).toBe(true);
    const p = await e.DB.prepare(`SELECT status, decision_due_at, activity_source FROM threads WHERE id = 8`).first<any>();
    expect(p.status).toBe("parked");
    expect(p.decision_due_at.slice(0, 10)).toBe("2027-01-10");
    expect(p.activity_source).toBe("map");
    expect(r.body.map.others.find((o: any) => o.id === 8).due).toBe(p.decision_due_at);
    r = await call(e, "POST", "/api/map/thread", { action: "park", thread_id: 8 });
    expect(r.status).toBe(400);
    r = await call(e, "POST", "/api/map/thread", { action: "kill", thread_id: 9 });
    expect(await e.DB.prepare(`SELECT status FROM threads WHERE id = 9`).first<string>("status")).toBe("killed");
    const star = r.body.map.stars.find((s: any) => s.id === 9);
    expect(star).toMatchObject({ state: "closed", fading: true, lit: false });
    expect(r.body.map.stars.find((s: any) => s.id === 8).lit).toBe(true);
    expect(othersIds(r.body.map)).not.toContain(9);
    r = await call(e, "POST", "/api/map/thread", { action: "kill", thread_id: 9 });
    expect(r.status).toBe(400);
  });

  it("absorbs a thread with the thread merge, so Merge threads can undo it", async () => {
    const e = env();
    await seed(e);
    const r = await call(e, "POST", "/api/map/thread", { action: "absorb", thread_id: 9, into_id: 1 });
    expect(r.body.ok).toBe(true);
    const t9 = await e.DB.prepare(`SELECT status, merged_into FROM threads WHERE id = 9`).first<any>();
    expect(t9).toEqual({ status: "done", merged_into: 1 });
    const m = await e.DB.prepare(`SELECT status, parent_id, member_ids FROM thread_merges`).first<any>();
    expect(m).toEqual({ status: "accepted", parent_id: 1, member_ids: "[1,9]" });
    expect(othersIds(r.body.map)).not.toContain(9);
    expect((await call(e, "POST", "/api/map/thread", { action: "absorb", thread_id: 8, into_id: 8 })).status).toBe(400);
    expect((await call(e, "POST", "/api/map/thread", { action: "absorb", thread_id: 8, into_id: 20 })).status).toBe(400);
    expect(await e.DB.prepare(`SELECT COUNT(*) n FROM thread_merges WHERE status = 'suggested'`).first<number>("n")).toBe(0);
  });

  it("refuses unclear requests", async () => {
    const e = env();
    await seed(e);
    expect((await call(e, "POST", "/api/map/thread", { action: "finish", thread_id: 8 })).status).toBe(400);
    expect((await call(e, "POST", "/api/map/thread", { action: "park" })).status).toBe(400);
    expect((await call(e, "POST", "/api/map/seven", { action: "swap", out_id: 1 })).status).toBe(400);
    const req = new Request("https://x/api/map/seven", { method: "POST", body: "{}" });
    expect((await handleMap(req, e, new URL(req.url)))!.status).toBe(415);
    expect((await call(e, "GET", "/api/map/seven")).status).toBe(405);
  });

  it("shows his saved north stars and the brain profile in his words", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seed(e);
    const ns = new Request("https://x/api/northstar/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stars: ["Portico has 5 paying RIAs.", "Finish the workday calm."] }) });
    await handleNorthStar(ns, e, new URL(ns.url), { now: () => NOW });
    const br = new Request("https://x/api/brain/transitions", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: ["bedtime"] }) });
    expect((await handleBrain(br, e, new URL(br.url), { now: () => NOW }))!.status).toBe(200);
    const { body } = await call(e, "GET", "/api/map");
    expect(body.north_stars).toEqual(["Portico has 5 paying RIAs.", "Finish the workday calm."]);
    expect(body.brain_lines).toHaveLength(1);
    expect(body.brain_lines[0]).toMatch(/^Transitions that hurt \(you picked\)/);
    expect(JSON.stringify(body)).not.toMatch(/—/);
  });
});
