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
