import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleCoachThread } from "../src/coachThread";
import { actionFromKey, actionKey, parseReply } from "../src/shared/coach";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-10T15:00:00Z");
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const post = (e: Env, body: unknown) =>
  handleCoachThread(new Request("https://x/api/coach/thread", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/coach/thread"), { now: () => NOW })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const portico = async (e: Env) => (await e.DB.prepare(`SELECT id FROM threads WHERE slug = 'portico'`).first<{ id: number }>())!.id;

describe("coach thread actions (parse)", () => {
  const ids = new Set([7, 9]);
  it("reads park, kill, step and new; drops unknown ids", () => {
    expect(parseReply("Park it.\nACTION: park 7", ids).action).toEqual({ kind: "park", threadId: 7 });
    expect(parseReply("Done with it.\nACTION: kill 9", ids).action).toEqual({ kind: "kill", threadId: 9 });
    expect(parseReply("Smaller.\nACTION: step 7 open the deck — slide one", ids)).toEqual({ text: "Smaller.", action: { kind: "step", threadId: 7, step: "Open the deck, slide one" } });
    expect(parseReply("Which one does it replace?\nACTION: new Pool timer app", ids).action).toEqual({ kind: "new", name: "Pool timer app" });
    expect(parseReply("x\nACTION: park 99", ids).action).toBeNull();
    expect(parseReply("x\nACTION: step 7 I want to kill myself", ids).action).toBeNull();
  });
  it("round-trips through the stored key", () => {
    for (const a of [{ kind: "park", threadId: 7 }, { kind: "kill", threadId: 9 }, { kind: "step", threadId: 7, step: "Open the deck" }, { kind: "new", name: "Pool timer" }] as const) {
      expect(actionFromKey(actionKey(a))).toEqual(a);
    }
  });
});

describe("coach thread actions (API, after the confirm tap)", () => {
  it("park: parked for 30 days, out of focus, one event", async () => {
    const e = env();
    const id = await portico(e);
    await e.DB.prepare(`UPDATE threads SET focus_slot = 1, status = 'active' WHERE id = ?`).bind(id).run();
    expect((await post(e, { kind: "park", thread_id: id })).body.ok).toBe(true);
    const t = await e.DB.prepare(`SELECT status, focus_slot, decision_due_at, activity_source FROM threads WHERE id = ?`).bind(id).first<any>();
    expect(t).toEqual({ status: "parked", focus_slot: null, decision_due_at: "2027-01-09T15:00:00.000Z", activity_source: "coach" });
    expect(await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? AND source = 'coach'`).bind(id).first("summary")).toMatch(/30 days/);
  });
  it("kill is a win; step sets the next step and wakes a stalled thread", async () => {
    const e = env();
    const id = await portico(e);
    await post(e, { kind: "kill", thread_id: id });
    expect(await e.DB.prepare(`SELECT status FROM threads WHERE id = ?`).bind(id).first("status")).toBe("killed");
    await e.DB.prepare(`UPDATE threads SET status = 'stalled' WHERE id = ?`).bind(id).run();
    expect((await post(e, { kind: "step", thread_id: id, step: "open the deck" })).body.ok).toBe(true);
    expect(await e.DB.prepare(`SELECT status || '|' || next_step FROM threads WHERE id = ?`).bind(id).first()).toEqual({ "status || '|' || next_step": "active|Open the deck" });
  });
  it("new: needs an area, gets a unique slug, reports the open count", async () => {
    const e = env();
    expect((await post(e, { kind: "new", name: "Pool timer" })).status).toBe(400);
    const a = await post(e, { kind: "new", name: "Pool timer", domain: "Joy+Revenue" });
    const b = await post(e, { kind: "new", name: "Pool timer", domain: "Personal" });
    expect(a.body.ok && b.body.ok).toBe(true);
    const slugs = (await e.DB.prepare(`SELECT slug FROM threads WHERE name = 'Pool timer' ORDER BY id`).all<{ slug: string }>()).results.map((r) => r.slug);
    expect(slugs).toEqual(["pool-timer", "pool-timer-2"]);
    expect(b.body.open).toBe(a.body.open + 1);
  });
  it("crisis words stop; bad input refused", async () => {
    const e = env();
    const id = await portico(e);
    expect((await post(e, { kind: "step", thread_id: id, step: "end my life" })).body.crisis).toBeTruthy();
    expect((await post(e, { kind: "park", thread_id: 999999 })).status).toBe(404);
    expect((await post(e, { kind: "explode", thread_id: id })).status).toBe(400);
    expect((await post(e, { kind: "step", thread_id: id, step: " " })).status).toBe(400);
  });
});
