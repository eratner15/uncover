import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import type { Env } from "../src/env";

const WEEK1 = new Date("2026-11-27T22:00:00Z"); // Friday
const WEEK2 = new Date("2026-12-04T22:00:00Z"); // next Friday

async function call(e: Env, now: Date, path: string, body?: unknown) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleReview(req, e, new URL(`https://x${path}`), { now: () => now, calendarFetch: async () => "" }))!;
  return (await r.json()) as any;
}

describe("second stall in a row (section 10.6.3)", () => {
  it("a thread left undecided at the last closed review comes first and is marked second", async () => {
    const e: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    const ids = (await e.DB.prepare(`SELECT id FROM threads WHERE slug IN ('levy','portico','zenith') ORDER BY id`).all<{ id: number }>()).results.map((r) => r.id).sort((a, b) => a - b);
    await e.DB.prepare(`UPDATE threads SET status = 'stalled', last_activity_at = '2026-10-01T00:00:00Z'`).run();
    await e.DB.prepare(`UPDATE threads SET status = 'parked' WHERE id NOT IN (${ids.join(",")})`).run();
    const w1 = await call(e, WEEK1, "/api/review");
    expect(w1.triage.map((t: any) => t.id).sort((a: number, b: number) => a - b)).toEqual(ids);
    expect(w1.triage.every((t: any) => t.second === false)).toBe(true);
    // Week 1: decide one, leave two open, close the week.
    await call(e, WEEK1, "/api/review/triage", { thread_id: ids[0], decision: "park" });
    await call(e, WEEK1, "/api/review/read", {});
    await call(e, WEEK1, "/api/review/done", {});
    const left = await e.DB.prepare(`SELECT left_open FROM weekly_reviews WHERE completed_at IS NOT NULL`).first<{ left_open: string }>();
    expect(JSON.parse(left!.left_open).sort((a: number, b: number) => a - b)).toEqual([ids[1], ids[2]]);
    // Week 2: a new stale thread joins; the two left open come first, marked second.
    const other = (await e.DB.prepare(`SELECT id FROM threads WHERE slug = 'fraudshield'`).first<{ id: number }>())!.id;
    await e.DB.prepare(`UPDATE threads SET status = 'stalled' WHERE id = ?`).bind(other).run();
    const w2 = await call(e, WEEK2, "/api/review");
    expect(w2.triage.slice(0, 2).map((t: any) => [t.id, t.second]).sort((a: any, b: any) => a[0] - b[0])).toEqual([[ids[1], true], [ids[2], true]]);
    expect(w2.triage.find((t: any) => t.id === other).second).toBe(false);
    expect(w2.triage.find((t: any) => t.id === ids[0])).toBeUndefined();
  });

  it("with no closed review before, nothing is second", async () => {
    const e: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    await e.DB.prepare(`UPDATE threads SET status = 'stalled', last_activity_at = '2026-10-01T00:00:00Z' WHERE slug = 'levy'`).run();
    const w = await call(e, WEEK2, "/api/review");
    expect(w.triage.some((t: any) => t.second)).toBe(false);
  });
});
