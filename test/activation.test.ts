import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleActivation } from "../src/activation";
import { encryptField, importKey } from "../src/crypto";
import { ACTIVITIES, isLow, lowTwoDays, optionsFor } from "../src/shared/activation";
import type { Env } from "../src/env";

// 2026-12-07 21:00 UTC is 16:00 on 2026-12-07 in New York.
const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 11)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = (e: Env, body?: unknown) =>
  handleActivation(new Request("https://x/api/activation", body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/activation"), { now: () => NOW })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
async function mood(e: Env, date: string, m: number) {
  const enc = await encryptField(await importKey(KEY), String(m));
  await e.DB.prepare(`INSERT INTO checkins (type, date, mood_enc) VALUES ('morning', ?, ?)`).bind(date, enc).run();
}

describe("behavioral activation rules", () => {
  it("low is 1 or 2 of 5", () => {
    expect([1, 2, 3, 5, null].map(isLow)).toEqual([true, true, false, false, false]);
  });

  it("two low days in a row; one low day, a gap or a good day breaks it", () => {
    const m = (o: Record<string, number>) => new Map(Object.entries(o));
    expect(lowTwoDays(m({ "2026-12-07": 2, "2026-12-06": 1 }), "2026-12-07")).toBe(true);
    expect(lowTwoDays(m({ "2026-12-07": 3, "2026-12-06": 1 }), "2026-12-07")).toBe(false);
    expect(lowTwoDays(m({ "2026-12-07": 1 }), "2026-12-07")).toBe(false);
    // Before today's mood is logged, yesterday and the day before count.
    expect(lowTwoDays(m({ "2026-12-06": 2, "2026-12-05": 2 }), "2026-12-07")).toBe(true);
    expect(lowTwoDays(m({ "2026-12-06": 2, "2026-12-04": 2 }), "2026-12-07")).toBe(false);
    // A good morning today ends it, even after two low days.
    expect(lowTwoDays(m({ "2026-12-07": 4, "2026-12-06": 2, "2026-12-05": 2 }), "2026-12-07")).toBe(false);
  });

  it("three options from three areas, none of them work; they rotate by day and put recent ones last", () => {
    const a = optionsFor("2026-12-07");
    expect(a).toHaveLength(3);
    expect(new Set(a.map((o) => o.area)).size).toBe(3);
    for (const o of ACTIVITIES) expect(o.label).not.toMatch(/work on|email|inbox|task|project|[—–]/i);
    expect(optionsFor("2026-12-08").map((o) => o.key)).not.toEqual(a.map((o) => o.key));
    const recent = new Set(a.map((o) => o.key));
    expect(optionsFor("2026-12-07", recent).some((o) => recent.has(o.key))).toBe(false);
  });

  it("the people option keeps drafts only: he writes and sends", () => {
    expect(ACTIVITIES.find((a) => a.key === "friend")!.label).toMatch(/You write it, you send it/);
  });
});

describe("behavioral activation API", () => {
  it("offers after two low mornings, once a day; any answer ends it for the day", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await mood(e, "2026-12-06", 2);
    await mood(e, "2026-12-07", 1);
    const g = await call(e);
    expect(g.body).toMatchObject({ date: "2026-12-07", offer: true, today: null });
    expect(g.body.options).toHaveLength(3);
    expect((await call(e, { status: "skipped" })).body).toEqual({ ok: true, date: "2026-12-07" });
    expect((await call(e)).body).toMatchObject({ offer: false, today: { status: "skipped", key: null } });
  });

  it("picked then done keeps the action and puts it last tomorrow", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const key = (await call(e)).body.options[0].key;
    await call(e, { status: "picked", key });
    await call(e, { status: "done", key });
    expect(await e.DB.prepare(`SELECT date, activity_key, status FROM activation_events`).first()).toEqual({ date: "2026-12-07", activity_key: key, status: "done" });
    expect((await call(e)).body.options.map((o: { key: string }) => o.key)).not.toContain(key);
  });

  it("one low day, or no key: no offer", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await mood(e, "2026-12-07", 1);
    await mood(e, "2026-12-06", 3);
    expect((await call(e)).body.offer).toBe(false);
    const noKey = env();
    expect((await call(noKey)).body.offer).toBe(false);
  });

  it("stores no mood and no words; bad input is refused", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await call(e, { status: "picked", key: "own", text: "visit my sister" });
    expect(JSON.stringify(await e.DB.prepare(`SELECT * FROM activation_events`).all())).not.toMatch(/sister|mood/);
    expect((await call(e, { status: "maybe" })).status).toBe(400);
    expect((await call(e, { status: "picked" })).status).toBe(400);
    expect((await call(e, { status: "picked", key: "work" })).status).toBe(400);
    expect((await handleActivation(new Request("https://x/api/activation", { method: "PUT" }), e, new URL("https://x/api/activation")))!.status).toBe(405);
  });
});
