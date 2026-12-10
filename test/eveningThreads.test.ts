import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleEvening } from "../src/evening/routes";
import { isAngerThorn } from "../src/shared/snap";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T02:00:00Z"); // 9:00 PM in New York
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const call = (e: Env, path: string, body?: unknown) =>
  handleEvening(new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));

describe("evening: threads touched today (M6 item 5)", () => {
  it("lists threads with activity in the last 18 hours, not killed or Self", async () => {
    const e = env();
    await e.DB.prepare(`UPDATE threads SET last_activity_at = '2026-12-10T16:00:00Z' WHERE slug = 'portico'`).run();
    await e.DB.prepare(`UPDATE threads SET last_activity_at = '2026-12-09T16:00:00Z' WHERE slug != 'portico'`).run();
    const r = await call(e, "/api/evening");
    expect(r.body.touched.map((t: any) => t.name)).toEqual([(await e.DB.prepare(`SELECT name FROM threads WHERE slug = 'portico'`).first<{ name: string }>())!.name]);
  });
  it("saves one line per thread as last heard and one event; empty lines skipped", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads WHERE slug = 'portico'`).first<{ id: number }>())!.id;
    const r = await call(e, "/api/evening/threads", { updates: [{ thread_id: id, line: "slide one done — two left" }, { thread_id: id + 1, line: "  " }] });
    expect(r.body).toEqual({ ok: true, saved: 1 });
    expect(await e.DB.prepare(`SELECT last_heard FROM threads WHERE id = ?`).bind(id).first("last_heard")).toBe("slide one done, two left");
    expect(await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? AND source = 'evening'`).bind(id).first("summary")).toBe("Evening update: slide one done, two left");
  });
  it("a crisis line stores nothing; bad body refused", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads WHERE slug = 'portico'`).first<{ id: number }>())!.id;
    expect((await call(e, "/api/evening/threads", { updates: [{ thread_id: id, line: "I want to end my life" }] })).body).toEqual({ crisis: true });
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM thread_events WHERE source = 'evening'`).first("n")).toBe(0);
    expect((await call(e, "/api/evening/threads", { nope: 1 })).status).toBe(400);
  });
  it("knows an anger thorn", () => {
    expect(isAngerThorn("I snapped at Sam at dinner")).toBe(true);
    expect(isAngerThorn("Lost my temper on the call")).toBe(true);
    expect(isAngerThorn("Left late for the 3:00 again")).toBe(false);
    expect(isAngerThorn(null)).toBe(false);
  });
});
