import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handlePlaybook } from "../src/playbook";
import { handleReview } from "../src/review";
import { coachContext } from "../src/coach";
import { cleanRule, grouped, guessCategory, ruleFromExperiment } from "../src/shared/playbook";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-04T22:00:00Z");
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
async function call(e: Env, path: string, body?: unknown) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handlePlaybook(req, e, new URL(`https://x${path}`), { now: () => NOW }))!;
  return { status: r.status, body: (await r.json()) as any };
}

describe("playbook rules", () => {
  it("cleans a rule into his words", () => {
    expect(cleanRule("  I think a hard stop helps — every time ")).toBe("A hard stop helps, every time");
    expect(() => cleanRule("")).toThrow("write the rule");
    expect(() => cleanRule("I want to kill myself")).toThrow("crisis");
    expect(cleanRule("x".repeat(300)).length).toBe(200);
  });
  it("turns a kept experiment into a rule and guesses a category", () => {
    expect(ruleFromExperiment("I think a hard stop helps: when the Wrap up ping comes, write the next step and stand up.")).toBe("A hard stop helps: when the Wrap up ping comes, write the next step and stand up.");
    expect(ruleFromExperiment("I think one change will help most: break Levy into one 30-minute step.")).toBe("Break Levy into one 30-minute step.");
    expect(guessCategory("When the Wrap up ping comes, stand up")).toBe("Transitions");
    expect(guessCategory("One focus session before noon")).toBe("Mornings");
    expect(guessCategory("A 25 minute focus session first")).toBe("Focus");
    expect(guessCategory("Sing a song")).toBe("Other");
  });
  it("groups in a fixed order, graduated last", () => {
    const r = (id: number, category: string, graduated = 0, evidence_count = 0) => ({ id, category, rule: `r${id}`, evidence_count, graduated, last_confirmed_at: null, graduated_at: null, source_experiment_id: null });
    const g = grouped([r(1, "Focus", 1, 9), r(2, "Mornings"), r(3, "Focus", 0, 2), r(4, "Zzz")]);
    expect(g.map((x) => x.category)).toEqual(["Mornings", "Focus", "Zzz"]);
    expect(g[1]!.rules.map((x) => x.id)).toEqual([3, 1]);
  });
});

describe("playbook API", () => {
  it("adds, confirms, graduates and drops; the coach sees live rules only", async () => {
    const e = env();
    let r = await call(e, "/api/playbook", { rule: "Stand up when Wrap up pings", category: "Transitions" });
    expect(r.status).toBe(201);
    expect(r.body.live).toBe(1);
    const id = r.body.groups[0].rules[0].id;
    r = await call(e, `/api/playbook/${id}`, { action: "confirm" });
    expect(r.body.groups[0].rules[0]).toMatchObject({ evidence_count: 1, last_confirmed_at: NOW.toISOString() });
    await call(e, "/api/playbook", { rule: "Breathe before a stuck thread", category: "Calm" });
    r = await call(e, `/api/playbook/${id}`, { action: "graduate" });
    expect(r.body).toMatchObject({ live: 1, graduated: 1 });
    let ctx = await coachContext(e, NOW, async () => "");
    expect(ctx.pack).toMatch(/Calm: Breathe before a stuck thread\n- Transitions: Stand up when Wrap up pings \(graduated/);
    r = await call(e, `/api/playbook/${id}`, { action: "drop" });
    expect(r.body.graduated).toBe(0);
    ctx = await coachContext(e, NOW, async () => "");
    expect(ctx.pack).not.toMatch(/Stand up when Wrap up pings/);
    expect((await call(e, `/api/playbook/${id}`, { action: "confirm" })).status).toBe(404);
  });

  it("edits, refuses bad input and answers crisis words with care", async () => {
    const e = env();
    const r = await call(e, "/api/playbook", { rule: "x", category: "Nope" });
    const id = r.body.groups[0].rules[0].id;
    expect(r.body.groups[0].category).toBe("Other");
    const ed = await call(e, `/api/playbook/${id}`, { action: "edit", rule: "One focus block before noon", category: "Mornings" });
    expect(ed.body.groups[0]).toMatchObject({ category: "Mornings", rules: [{ rule: "One focus block before noon" }] });
    expect((await call(e, `/api/playbook/${id}`, { action: "explode" })).status).toBe(400);
    expect((await call(e, "/api/playbook", { rule: "" })).status).toBe(400);
    const c = await call(e, "/api/playbook", { rule: "I want to end my life" });
    expect(c.body.crisis).toBeTruthy();
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM playbook`).first("n")).toBe(1);
  });

  it("a kept experiment shows as pending, and the weekly review can add it", async () => {
    const e = env();
    const ins = await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior, start_at, end_at, metric) VALUES (?, ?, ?, ?, ?)`)
      .bind("I think a hard stop helps: when Wrap up pings, stand up.", "x", "2026-11-27T00:00:00Z", "2026-12-04T00:00:00Z", "On-time switches").run();
    const expId = Number(ins.meta.last_row_id);
    const rev = (path: string, body?: unknown) => handleReview(new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, calendarFetch: async () => "" }).then((r) => r!.json() as Promise<any>);
    await rev("/api/review/read", {});
    const d = await rev("/api/review/done", { accept_experiment: false, last_experiment_id: expId, last_verdict: "keep", playbook_rule: { rule: "When Wrap up pings, stand up.", category: "Transitions" } });
    expect(d.playbook_rule_id).toBeGreaterThan(0);
    const p = await call(e, "/api/playbook");
    expect(p.body.pending).toBeNull();
    expect(p.body.groups[0].rules[0]).toMatchObject({ rule: "When Wrap up pings, stand up.", evidence_count: 1, source_experiment_id: expId });

    // A second kept experiment with no rule is offered on the playbook screen.
    const ins2 = await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior, verdict) VALUES (?, 'x', 'keep')`).bind("I think one focus session before noon helps.").run();
    const p2 = await call(e, "/api/playbook");
    expect(p2.body.pending).toEqual({ experiment_id: Number(ins2.meta.last_row_id), rule: "One focus session before noon helps.", category: "Mornings" });
  });

  it("review: drop or no rule text adds nothing", async () => {
    const e = env();
    const ins = await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior) VALUES ('I think x helps.', 'x')`).run();
    const rev = (path: string, body: unknown) => handleReview(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, calendarFetch: async () => "" }).then((r) => r!.json() as Promise<any>);
    await rev("/api/review/read", {});
    const d = await rev("/api/review/done", { last_experiment_id: Number(ins.meta.last_row_id), last_verdict: "drop", playbook_rule: { rule: "x helps" } });
    expect(d.playbook_rule_id).toBeNull();
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM playbook`).first("n")).toBe(0);
  });
});
