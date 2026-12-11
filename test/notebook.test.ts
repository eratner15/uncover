import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { coachContext } from "../src/coach";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z"); // Friday
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const post = (e: Env, body: unknown) =>
  handleReview(new Request("https://x/api/review/notebook", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/review/notebook"), { now: () => NOW })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const week = async (e: Env) => ((await (await handleReview(new Request("https://x/api/review"), e, new URL("https://x/api/review"), { now: () => NOW }))!.json()) as any).week as string;
const noCal = (async () => new Response("")) as never;

describe("weekly pattern note needs approval (M6 item 6)", () => {
  it("an unapproved note stays out of the coach context; approval (with his edit) puts it in", async () => {
    const e = env();
    const w = await week(e);
    await e.DB.prepare(`INSERT INTO coach_notebook (week, notes) VALUES (?, 'Mornings go better after a walk.')`).bind(w).run();
    expect((await coachContext(e, NOW, noCal)).pack).not.toMatch(/after a walk/);
    expect((await post(e, { decision: "approve", notes: "Mornings go better after a short walk." })).body).toEqual({ ok: true, approved: true });
    expect((await coachContext(e, NOW, noCal)).pack).toMatch(/after a short walk/);
  });
  it("leave it out: never used; no note this week is a 400; crisis words stop", async () => {
    const e = env();
    expect((await post(e, { decision: "approve" })).status).toBe(400);
    const w = await week(e);
    await e.DB.prepare(`INSERT INTO coach_notebook (week, notes) VALUES (?, 'Evenings slip after 10 PM.')`).bind(w).run();
    expect((await post(e, { decision: "reject" })).body).toEqual({ ok: true, approved: false });
    expect((await coachContext(e, NOW, noCal)).pack).not.toMatch(/Evenings slip/);
    expect((await post(e, { decision: "approve", notes: "I want to kill myself" })).body.crisis).toBeTruthy();
    expect((await post(e, { decision: "maybe" })).status).toBe(400);
  });
});
