import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { decisionSummary, LAYERS, suggestDecision, validAnswers } from "../src/shared/decision";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-04T22:00:00Z");

describe("Decision Stack rules", () => {
  it("has 3 question layers before options and commit", () => {
    expect(LAYERS.map((l) => l.key)).toEqual(["stakes", "signal", "values"]);
  });
  it("validates answers", () => {
    expect(validAnswers({ stakes: "low", signal: "hunch", values: "fun" })).toEqual({ stakes: "low", signal: "hunch", values: "fun" });
    expect(validAnswers({ stakes: "huge", signal: "hunch", values: "fun" })).toBeNull();
    expect(validAnswers({ stakes: "low", signal: "hunch" })).toBeNull();
  });
  it("suggests from evidence first", () => {
    const s = (stakes: string, signal: string, values: string) => suggestDecision(validAnswers({ stakes, signal, values })!).decision;
    expect(s("high", "moving", "fun")).toBe("finish");
    expect(s("low", "asked", "revenue")).toBe("finish");
    expect(s("high", "asked", "revenue")).toBe("shrink");
    expect(s("low", "unused", "revenue")).toBe("shrink");
    expect(s("high", "hunch", "owed")).toBe("shrink");
    expect(s("high", "hunch", "learning")).toBe("park");
    expect(s("low", "hunch", "revenue")).toBe("kill");
    expect(s("high", "hunch", "proof")).toBe("park");
  });
  it("writes a plain log line", () => {
    expect(decisionSummary({ stakes: "low", signal: "hunch", values: "fun" }, "kill", "Fun is not a business."))
      .toBe("Decision Stack: kill. Stakes: Little. Easy to undo. Signal: Only my hunch so far. Value: It is fun. Lesson: Fun is not a business.");
  });
});

describe("Decision Stack API (/api/review/stack)", () => {
  const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
  const post = async (e: Env, path: string, body: unknown) => {
    const r = (await handleReview(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, calendarFetch: async () => "" }))!;
    return { status: r.status, body: (await r.json()) as any };
  };
  const id = async (e: Env, slug: string) => (await e.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;

  it("kill keeps the lesson, logs the decision with the suggestion, and closes the thread", async () => {
    const e = env();
    const t = await id(e, "zenith");
    const r = await post(e, "/api/review/stack", { thread_id: t, decision: "kill", step: "Fun is not a business.", stakes: "low", signal: "hunch", values: "fun" });
    expect(r.status).toBe(200);
    expect(await e.DB.prepare(`SELECT status, lesson FROM threads WHERE id = ?`).bind(t).first()).toEqual({ status: "killed", lesson: "Fun is not a business." });
    const d = await e.DB.prepare(`SELECT stakes, signal, value, suggested, decision, commitment, week FROM decisions`).first<any>();
    expect(d).toMatchObject({ stakes: "low", signal: "hunch", value: "fun", suggested: "park", decision: "kill", commitment: "Fun is not a business." });
    expect(d.week).toMatch(/^2026-W\d\d$/);
    expect(await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? AND source = 'weekly_review'`).bind(t).first("summary")).toMatch(/^Decision Stack: kill\./);
  });

  it("park sets a review date 30 days out; shrink needs a step; bad answers are refused", async () => {
    const e = env();
    const t = await id(e, "levy");
    await post(e, "/api/review/stack", { thread_id: t, decision: "park", stakes: "high", signal: "hunch", values: "proof" });
    expect(await e.DB.prepare(`SELECT status, decision_due_at FROM threads WHERE id = ?`).bind(t).first()).toEqual({ status: "parked", decision_due_at: "2027-01-03T22:00:00.000Z" });
    expect((await post(e, "/api/review/stack", { thread_id: t, decision: "shrink", stakes: "high", signal: "asked", values: "revenue" })).status).toBe(400);
    expect((await post(e, "/api/review/stack", { thread_id: t, decision: "finish", step: "x", stakes: "big" })).status).toBe(400);
    const ok = await post(e, "/api/review/stack", { thread_id: t, decision: "shrink", step: "Send one demo", stakes: "high", signal: "asked", values: "revenue" });
    expect(ok.status).toBe(200);
    expect(await e.DB.prepare(`SELECT status, next_step FROM threads WHERE id = ?`).bind(t).first()).toEqual({ status: "active", next_step: "Send one demo" });
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM decisions`).first("n")).toBe(2);
  });

  it("crisis words in the commit line store nothing", async () => {
    const e = env();
    const t = await id(e, "levy");
    const r = await post(e, "/api/review/stack", { thread_id: t, decision: "kill", step: "I want to kill myself", stakes: "low", signal: "hunch", values: "fun" });
    expect(r.body.crisis).toBeTruthy();
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM decisions`).first("n")).toBe(0);
    expect(await e.DB.prepare(`SELECT status FROM threads WHERE id = ?`).bind(t).first("status")).not.toBe("killed");
  });
});
