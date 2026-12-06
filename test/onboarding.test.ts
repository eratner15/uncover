import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

type State = Record<string, any>;
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50" });

async function get(e: Env): Promise<State> {
  return (await (await handle(new Request("https://x/api/onboarding"), e)).json()) as State;
}
async function post(e: Env, body: Record<string, unknown>): Promise<State> {
  const r = await handle(new Request("https://x/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e);
  expect(r.status).toBe(200);
  return (await r.json()) as State;
}

/** Sweep pattern by thread index. */
const PATTERN = ["alive", "stuck", "parked", "dead", "stuck", "alive", "unsure", "parked", "alive", "dead"];

async function throughSweep(e: Env): Promise<State> {
  let s = await post(e, { action: "arrive" });
  while (s.step === "beliefs") s = await post(e, { action: "belief", id: s.belief.id, answer: "yes" });
  let i = 0;
  while (s.step === "sweep") s = await post(e, { action: "sweep", id: s.thread.id, rating: PATTERN[i++ % PATTERN.length] });
  return s;
}

describe("First Uncover", () => {
  it("starts at Arrive and shows belief cards with We know / I think tags", async () => {
    const e = env();
    expect((await get(e)).step).toBe("arrive");
    const s = await post(e, { action: "arrive" });
    expect(s.step).toBe("beliefs");
    expect(s.num).toBe(1);
    expect(s.total).toBe(21);
    expect(["We know", "I think"]).toContain(s.belief.tag);
  });

  it("saves belief answers, including a 'not quite' correction", async () => {
    const e = env();
    let s = await post(e, { action: "arrive" });
    const first = s.belief.id;
    s = await post(e, { action: "belief", id: first, answer: "not_quite", text: "It is 55 / 30 / 15 now." });
    expect(s.num).toBe(2);
    const row = await e.DB.prepare(`SELECT status, evidence FROM beliefs WHERE id = ?`).bind(first).first<{ status: string; evidence: string }>();
    expect(row!.status).toBe("corrected");
    expect(row!.evidence).toContain("55 / 30 / 15");
  });

  it("sweeps every non-Self thread with description, last heard and date", async () => {
    const e = env();
    let s = await post(e, { action: "arrive" });
    while (s.step === "beliefs") s = await post(e, { action: "belief", id: s.belief.id, answer: "yes" });
    expect(s.step).toBe("sweep");
    expect(s.total).toBe(37);
    expect(s.thread.what.length).toBeGreaterThan(10);
    expect(s.thread.last.length).toBeGreaterThan(3);
    expect(s.thread.seen).toBeTruthy();
  });

  it("sends the next sweep card with each card, and null on the last one", async () => {
    const e = env();
    let s = await post(e, { action: "arrive" });
    while (s.step === "beliefs") s = await post(e, { action: "belief", id: s.belief.id, answer: "yes" });
    while (s.step === "sweep") {
      const next = s.next;
      if (s.num === s.total) expect(next).toBeNull();
      else expect(next.id).toBeGreaterThan(s.thread.id);
      s = await post(e, { action: "sweep", id: s.thread.id, rating: "alive" });
      if (s.step === "sweep") expect(s.thread).toEqual(next);
    }
    expect(s.step).toBe("cull");
  });

  it("culls dead threads, keeps rescued ones, then reveals and ranks", async () => {
    const e = env();
    let s = await throughSweep(e);
    expect(s.step).toBe("cull");
    const dead = s.dead as Array<{ id: number }>;
    expect(dead.length).toBeGreaterThan(0);
    s = await post(e, { action: "rescue", id: dead[0]!.id });
    expect(s.dead.find((d: any) => d.id === dead[0]!.id).rescued).toBe(true);
    s = await post(e, { action: "cull" });
    expect(s.step).toBe("reveal");
    const killed = await e.DB.prepare(`SELECT COUNT(*) n FROM threads WHERE status = 'killed'`).first<{ n: number }>();
    expect(killed!.n).toBe(dead.length - 1);
    expect(s.constellation.filter((c: any) => c.closed)).toHaveLength(dead.length - 1);

    s = await post(e, { action: "reveal_seen" });
    expect(s.step).toBe("tourney");
    let matches = 0;
    while (s.step === "tourney") {
      // Double tap: the same answer twice must count once.
      const body = { action: "match", a: s.a.id, b: s.b.id, winner: s.b.id };
      s = await post(e, body);
      await post(e, body);
      matches++;
    }
    expect(s.step).toBe("ranked");
    const n = s.ranking.length;
    expect(matches).toBe(Math.min(2 * n, (n * (n - 1)) / 2));
    const stored = await e.DB.prepare(`SELECT COUNT(*) n FROM rank_matches`).first<{ n: number }>();
    expect(stored!.n).toBe(matches);
  });

  it("goes deep in rank order, saves every answer, offers a stop after 7, and resumes", async () => {
    const e = env();
    let s = await throughSweep(e);
    s = await post(e, { action: "cull" });
    s = await post(e, { action: "reveal_seen" });
    while (s.step === "tourney") s = await post(e, { action: "match", a: s.a.id, b: s.b.id, tooClose: true });
    const order = (s.ranking as Array<{ id: number }>).map((r) => r.id);
    s = await post(e, { action: "start_deep" });
    expect(s.step).toBe("deep");
    expect(s.thread.id).toBe(order[0]);
    expect(s.question.key).toBe("decide");

    // Thread 1: full path with a custom next step and a free note.
    s = await post(e, { action: "deep", id: order[0], key: "decide", option: "Yes" });
    expect(s.question.opts[0]).toMatch(/^My guess: /);
    s = await post(e, { action: "deep", id: order[0], key: "next_step", text: "Email the design partner." });
    s = await post(e, { action: "deep", id: order[0], key: "why", option: "Revenue" });
    s = await post(e, { action: "deep", id: order[0], key: "goal", option: "First paying customer" });
    s = await post(e, { action: "deep", id: order[0], key: "blockers", option: "It is too big" });
    s = await post(e, { action: "deep", id: order[0], key: "lives_in", option: "A GitHub repo" });
    s = await post(e, { action: "deep", id: order[0], key: "anything", text: "Talk to Jaime first." });
    const t1 = await e.DB.prepare(`SELECT next_step, why_it_matters, definition_of_done, stall_reason, lives_in, deep_status FROM threads WHERE id = ?`).bind(order[0]).first();
    expect(t1).toMatchObject({ next_step: "Email the design partner.", why_it_matters: "Revenue", definition_of_done: "First paying customer", stall_reason: "It is too big", lives_in: "A GitHub repo", deep_status: "done" });
    const ev = await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ?`).bind(order[0]).first<{ summary: string }>();
    expect(ev!.summary).toBe("Talk to Jaime first.");

    // Pause and resume on the same question.
    expect(s.thread.id).toBe(order[1]);
    s = await post(e, { action: "pause" });
    expect(s.step).toBe("home");
    expect(s.firstUncoverOpen).toBe(true);
    s = await post(e, { action: "resume" });
    expect(s.step).toBe("deep");
    expect(s.thread.id).toBe(order[1]);

    // Threads 2 to 7: park or let go ends the thread at once.
    for (let i = 1; i < 7; i++) s = await post(e, { action: "deep", id: order[i], key: "decide", option: i % 2 ? "Not now. Park it." : "No. Let it go." });
    expect(s.step).toBe("seven");
    const parked = await e.DB.prepare(`SELECT status FROM threads WHERE id = ?`).bind(order[1]).first<{ status: string }>();
    expect(parked!.status).toBe("parked");
    s = await post(e, { action: "seven_seen" });
    expect(s.step).toBe("deep");
    expect(s.thread.rank).toBe(8);
  });

  it("rejects unknown actions and non-JSON writes", async () => {
    const e = env();
    const bad = await handle(new Request("https://x/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "drop_tables" }) }), e);
    expect(bad.status).toBe(400);
    const form = await handle(new Request("https://x/api/onboarding", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "action=arrive" }), e);
    expect(form.status).toBe(415);
  });

  it("drops a stale double tap, so it never answers the next card", async () => {
    const e = env();
    let s = await post(e, { action: "arrive" });
    const first = s.belief.id;
    s = await post(e, { action: "belief", id: first, answer: "yes" });
    expect(s.num).toBe(2);
    s = await post(e, { action: "belief", id: first, answer: "no" }); // the second tap of a double tap
    expect(s.num).toBe(2);
    expect(s.belief.id).not.toBe(first);
  });

  it("ignores actions for another step", async () => {
    const e = env();
    let s = await post(e, { action: "deep", id: 1, key: "decide", option: "No. Let it go." });
    expect(s.step).toBe("arrive");
    s = await post(e, { action: "cull" });
    expect(s.step).toBe("arrive");
    const t = await e.DB.prepare(`SELECT status FROM threads WHERE id = 1`).first<{ status: string }>();
    expect(t!.status).not.toBe("killed");
  });

  it("rejects a null or array body with 400, not 500", async () => {
    for (const body of ["null", "[]", "5"]) {
      const r = await handle(new Request("https://x/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body }), env());
      expect(r.status).toBe(400);
    }
  });

  it("sets rescue explicitly, so a double tap keeps it", async () => {
    const e = env();
    const s = await throughSweep(e);
    const id = s.dead[0].id;
    await post(e, { action: "rescue", id, rescued: true });
    const again = await post(e, { action: "rescue", id, rescued: true });
    expect(again.dead.find((d: any) => d.id === id).rescued).toBe(true);
  });
});
