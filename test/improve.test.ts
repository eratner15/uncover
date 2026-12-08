import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { makeD1 } from "./d1";
import { encryptField, importKey } from "../src/crypto";
import { gatherImproveSignals } from "../src/improve";
import { isProtected, MAX_CHANGES, planImprovements, planMarkdown, type ImproveSignals } from "../src/shared/improve";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 61)));
const base: ImproveSignals = {
  from: "2026-12-01", to: "2026-12-07", flows: [], calm: [], transitions: { count: 0, avg_late: null, top_tag: null },
  plateau: null, open_feedback: 0, active_push_subscriptions: 1, evening_push_on: true,
};
const flow = (flow: string, runs_7: number, skips_7: number, runs_prev_7 = 0, skips_prev_7 = 0, median_seconds: number | null = 30) => ({ flow, runs_7, skips_7, runs_prev_7, skips_prev_7, median_seconds });

describe("self-improvement planner (BUILD_LOOP.md section 6)", () => {
  it("no real use: no change, and says why", () => {
    const p = planImprovements({ ...base, flows: [flow("evening_review", 2, 0)] });
    expect(p).toMatchObject({ changes: [], enough_data: false });
    expect(p.notes.join(" ")).toMatch(/Only 2 daily-flow runs .* No change this run/);
  });

  it("setup gaps are notes for Evan, not code changes", () => {
    const p = planImprovements({ ...base, active_push_subscriptions: 0, open_feedback: 2 });
    expect(p.notes[0]).toMatch(/No phone is subscribed to push/);
    expect(p.notes[1]).toMatch(/2 open feedback notes: these outrank this job/);
  });

  it("a flow skipped over 40% two weeks running is the first change; a slow flow is next; at most 2", () => {
    const p = planImprovements({
      ...base,
      flows: [flow("evening_review", 5, 3, 4, 2), flow("morning_launch", 6, 0, 5, 0, 95)],
      plateau: "plateau",
      transitions: { count: 4, avg_late: 9, top_tag: "One more thing" },
    });
    expect(p.changes).toHaveLength(MAX_CHANGES);
    expect(p.changes[0]).toMatchObject({ id: "skip-evening_review", aim: "friction" });
    expect(p.changes[0]!.evidence).toBe("Evening review skipped 60% this week and 50% the week before (9 runs).");
    expect(p.changes[1]).toMatchObject({ id: "slow-morning_launch" });
    for (const c of p.changes) expect(c.metric).toMatch(/2 weeks/);
  });

  it("outcome changes: plateau, late switches, a calm protocol that lifts more", () => {
    const p = planImprovements({
      ...base, flows: [flow("evening_review", 6, 0, 6, 0)],
      transitions: { count: 4, avg_late: 9, top_tag: "One more thing" },
      calm: [{ protocol: "box", sessions: 3, lift: 0.2 }, { protocol: "physiological_sigh", sessions: 4, lift: 1.5 }],
    });
    expect(p.changes.map((c) => c.id)).toEqual(["late-switches", "calm-default"]);
    expect(planImprovements({ ...base, flows: [flow("evening_review", 6, 0)], plateau: "plateau" }).changes[0]!.id).toBe("plateau");
  });

  it("real use and nothing over its limit: no change", () => {
    const p = planImprovements({ ...base, flows: [flow("evening_review", 7, 1, 7, 1)] });
    expect(p.changes).toEqual([]);
    expect(p.notes).toContain("Real use, and no signal over its limit. No change this run: nothing is broken enough to change.");
  });

  it("never touches safety, crisis, encryption, no streaks or drafts only", () => {
    for (const f of ["prompts/coach_system.md", "src/shared/crisis.ts", "src/crisis.ts", "src/crypto.ts", "test/crisisSuite.test.ts", "test/noStreaks.test.ts", "src/shared/repair.ts", "web/src/care.ts"]) expect(isProtected(f)).toBe(true);
    expect(isProtected("web/src/evening/index.ts")).toBe(false);
    const p = planImprovements({ ...base, flows: [flow("evening_review", 5, 3, 4, 2)] });
    const md = planMarkdown(base, p, "2026-12-08");
    expect(md).toMatch(/^## Self-improvement run 2026-12-08/);
    expect(md).toMatch(/Never changed\.\*\* Safety rules, crisis protocol, encryption, no streaks, drafts only/);
  });

  it("the guard script passes on a clean range", () => {
    const out = execFileSync("node", ["--experimental-strip-types", "scripts/improve-guard.ts", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    expect(out).toMatch(/^guard: ok/);
  });
});

describe("self-improvement signals", () => {
  it("reads friction, calm lift per protocol, switches, push and plateau; writes nothing", async () => {
    const e: Env = { DB: makeD1(), ENVIRONMENT: "local", ENCRYPTION_KEY: KEY };
    const k = await importKey(KEY);
    await e.DB.exec(`
      INSERT INTO friction_metrics (flow, date, skipped, completion_seconds) VALUES
        ('evening_review', '2026-12-06', 0, 40), ('evening_review', '2026-12-05', 1, 3), ('evening_review', '2026-12-04', 0, 20),
        ('evening_review', '2026-11-28', 1, 2);
      INSERT INTO transitions (label, planned_at, delta_minutes, friction_tags) VALUES ('Calendar event', '2026-12-05T14:00:00Z', 10, '["one_more"]'), ('Calendar event', '2026-12-06T14:00:00Z', 4, '["one_more","none"]');
    `);
    await e.DB.prepare(`INSERT INTO calm_sessions (protocol, trigger, mood_before_enc, mood_after_enc, created_at) VALUES ('box', 'manual', ?, ?, '2026-12-05T15:00:00Z')`).bind(await encryptField(k, "2"), await encryptField(k, "4")).run();
    const s = await gatherImproveSignals(e, NOW);
    expect(s.from).toBe("2026-12-01");
    expect(s.flows).toEqual([{ flow: "evening_review", runs_7: 3, skips_7: 1, runs_prev_7: 1, skips_prev_7: 1, median_seconds: 30 }]);
    expect(s.calm).toEqual([{ protocol: "box", sessions: 1, lift: 2 }]);
    expect(s.transitions).toMatchObject({ count: 2, avg_late: 7 });
    expect(s.transitions.top_tag).toBeTruthy();
    expect(s).toMatchObject({ active_push_subscriptions: 0, evening_push_on: true, open_feedback: 0, plateau: "too_new" });
  });
});
