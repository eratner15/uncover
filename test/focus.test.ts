import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

type F = Record<string, any>;
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50" });
const get = async (e: Env): Promise<F> => (await (await handle(new Request("https://x/api/focus"), e)).json()) as F;
async function post(e: Env, path: string, body: unknown, status = 200): Promise<F> {
  const r = await handle(new Request(`https://x/api/focus/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e);
  expect(r.status).toBe(status);
  return (await r.json()) as F;
}
const rank = (e: Env, ids: number[]) => Promise.all(ids.map((id, i) => e.DB.prepare(`UPDATE threads SET rank_position = ? WHERE id = ?`).bind(i + 1, id).run()));

describe("Focus v1", () => {
  it("suggests the top 3 ranked threads as the focus set", async () => {
    const e = env();
    expect((await get(e)).focus).toEqual([]); // no ranking yet: nothing seeded
    await rank(e, [5, 2, 9, 4]);
    const f = await get(e);
    expect(f.cap).toBe(3);
    expect(f.focus.map((t: F) => t.id)).toEqual([5, 2, 9]);
    expect(f.others.some((t: F) => t.id === 4)).toBe(true);
  });

  it("keeps the focus set at 3 or fewer", async () => {
    const e = env();
    const f = await post(e, "set", { ids: [3, 1] });
    expect(f.focus.map((t: F) => t.id)).toEqual([3, 1]);
    await post(e, "set", { ids: [1, 2, 3, 4] }, 400);
    await post(e, "set", { ids: [1, 1] }, 400);
    await post(e, "set", { ids: [99999] }, 400);
    await post(e, "set", null, 400);
  });

  it("runs a session: start, park a thought, end with the next step", async () => {
    const e = env();
    await post(e, "set", { ids: [1] });
    let f = await post(e, "start", { thread_id: 1, minutes: 25, step: "Write the first note." });
    expect(f.active).toMatchObject({ thread_id: 1, step: "Write the first note.", planned_minutes: 25, in_focus: 1 });
    f = await post(e, "park", { text: "A podcast about the desk.", session_id: f.active.id });
    expect(f.active.parked_thoughts).toBe(1);
    const idea = await e.DB.prepare(`SELECT idea, cooling_until FROM idea_inbox`).first<{ idea: string; cooling_until: string }>();
    expect(idea!.idea).toBe("A podcast about the desk.");
    expect(new Date(idea!.cooling_until).getTime()).toBeGreaterThan(Date.now() + 71 * 3600 * 1000);
    const id = f.active.id;
    f = await post(e, "end", { session_id: id, outcome: "moved", next_step: "Send it to Jaime." });
    expect(f.active).toBeNull();
    await post(e, "end", { session_id: id, outcome: "done" }); // double tap: no change
    const s = await e.DB.prepare(`SELECT outcome, next_step FROM focus_sessions WHERE id = ?`).bind(id).first();
    expect(s).toEqual({ outcome: "moved", next_step: "Send it to Jaime." });
    const t = await e.DB.prepare(`SELECT next_step, activity_source FROM threads WHERE id = 1`).first();
    expect(t).toEqual({ next_step: "Send it to Jaime.", activity_source: "focus" });
    expect(f.touched_today).toEqual([expect.objectContaining({ id: 1 })]);
  });

  it("warns, never blocks: a start outside the focus set is saved and marked", async () => {
    const e = env();
    await post(e, "set", { ids: [1] });
    await post(e, "start", { thread_id: 1, minutes: 25 });
    const f = await post(e, "start", { thread_id: 7, minutes: 15 }); // a switch
    expect(f.active).toMatchObject({ thread_id: 7, in_focus: 0 });
    const first = await e.DB.prepare(`SELECT outcome FROM focus_sessions WHERE thread_id = 1`).first<{ outcome: string }>();
    expect(first!.outcome).toBe("switched");
    expect(f.touched_today.map((t: F) => t.id)).toEqual([1, 7]);
  });

  it("refuses bad input with 400", async () => {
    const e = env();
    await post(e, "start", { thread_id: 1, minutes: 500 }, 400);
    await post(e, "start", { thread_id: "1", minutes: 25 }, 400);
    await post(e, "park", { text: "  " }, 400);
    await post(e, "end", { session_id: 999, outcome: "done" }, 400);
  });

  it("makes focus thread 1 Home's one thing, and the focus 3 the suggested top three", async () => {
    const e = env();
    await rank(e, [5, 2, 9, 4]);
    await post(e, "set", { ids: [9, 4] });
    const home = (await (await handle(new Request("https://x/api/home"), e)).json()) as F;
    expect(home.one_thing.thread_id).toBe(9);
    const names = (await e.DB.prepare(`SELECT name FROM threads WHERE id IN (9, 4) ORDER BY focus_slot`).all<{ name: string }>()).results.map((r) => r.name);
    expect(home.top_three.items.slice(0, 2).map((t: F) => t.text.split(":")[0])).toEqual(names);
  });
});
