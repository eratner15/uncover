// Needs Evan N (2026-12-15): "one order everywhere". Accepting the 7 on Your Map sets the order Home and the coach read.
import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { coachContext } from "../src/coach";
import { handleMap } from "../src/map";
import { sevenFirst } from "../src/shared/map";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-15T15:00:00Z");
const noCal = (async () => "") as never;
const env = (): Env => {
  const DB = makeD1();
  void DB.prepare(`DELETE FROM threads`).run();
  return { DB, ENVIRONMENT: "local" };
};
async function threads(e: Env, n: number): Promise<void> {
  for (let i = 1; i <= n; i++) {
    await e.DB.prepare(`INSERT INTO threads (id, slug, name, domain, status, rank_position) VALUES (?, ?, ?, 'LCS', 'active', ?)`).bind(i, `t-${i}`, `Thread ${i}`, i).run();
  }
}
const seven = (e: Env, body: unknown) =>
  handleMap(new Request("https://x/api/map/seven", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/map/seven"), { now: () => NOW });
const order = (pack: string) => [...pack.matchAll(/^- \[(\d+)\] Thread/gm)].map((m) => Number(m[1]));

describe("sevenFirst", () => {
  const list = [1, 2, 3, 4, 5].map((id) => ({ id }));
  it("puts the 7 first in Map order and keeps the rest in place", () => {
    expect(sevenFirst(list, [4, 2]).map((t) => t.id)).toEqual([4, 2, 1, 3, 5]);
  });
  it("leaves the list as it is with no accepted 7, and skips ids not in the list", () => {
    expect(sevenFirst(list, null).map((t) => t.id)).toEqual([1, 2, 3, 4, 5]);
    expect(sevenFirst(list, []).map((t) => t.id)).toEqual([1, 2, 3, 4, 5]);
    expect(sevenFirst(list, [9, 3]).map((t) => t.id)).toEqual([3, 1, 2, 4, 5]);
  });
});

describe("the coach reads the accepted 7 order", () => {
  it("keeps rank order before an accept, then follows the Map order after it", async () => {
    const e = env();
    await threads(e, 4);
    let pack = (await coachContext(e, NOW, noCal)).pack;
    expect(order(pack)).toEqual([1, 2, 3, 4]);
    expect(pack).not.toContain("active 7 #");
    // Swap before accept: the Map changed, but nothing is accepted yet.
    expect((await seven(e, { action: "remove", thread_id: 1 }))!.status).toBe(200);
    expect(order((await coachContext(e, NOW, noCal)).pack)).toEqual([1, 2, 3, 4]);
    expect((await seven(e, { action: "add", thread_id: 1 }))!.status).toBe(200); // now [2, 3, 4, 1]
    expect((await seven(e, { action: "accept" }))!.status).toBe(200);
    pack = (await coachContext(e, NOW, noCal)).pack;
    expect(order(pack)).toEqual([2, 3, 4, 1]);
    expect(pack).toContain("Order: his accepted active 7 from Your Map comes first.");
    expect(pack).toContain("- [2] Thread 2 (LCS, active, active 7 #1)");
    expect(pack).toContain("- [1] Thread 1 (LCS, active, active 7 #4)");
  });
  it("a parked thread in the saved 7 is not numbered", async () => {
    const e = env();
    await threads(e, 3);
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES ('[3,1,2]', 'accept', ?)`).bind(NOW.toISOString()).run();
    await e.DB.prepare(`UPDATE threads SET status = 'parked' WHERE id = 3`).run();
    const pack = (await coachContext(e, NOW, noCal)).pack;
    expect(pack).toContain("- [1] Thread 1 (LCS, active, active 7 #1)");
    expect(pack).not.toContain("[3] Thread 3 (LCS, parked, active 7");
  });
});
