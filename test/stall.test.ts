import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { detectStalls, handleStalls } from "../src/stall";
import { decideStall, heatLine, heatmap, idleDays, inferStage, STALL_DAYS } from "../src/shared/stall";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T15:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86400000).toISOString();
const base = { status: "active", domain: "Cafecito", merged_into: null, last_activity_at: ago(3), created_at: ago(60), stalled_by: null, stalled_at: null };

describe("stall rules", () => {
  it("stalls an active thread after 14 idle days, not before", () => {
    expect(STALL_DAYS).toBe(14);
    expect(decideStall({ ...base, last_activity_at: ago(13.9) }, NOW)).toBeNull();
    expect(decideStall({ ...base, last_activity_at: ago(14) }, NOW)).toBe("stall");
    expect(decideStall({ ...base, last_activity_at: null, created_at: ago(20) }, NOW)).toBe("stall");
    expect(decideStall({ ...base, last_activity_at: null, created_at: ago(2) }, NOW)).toBeNull();
  });
  it("leaves Self, merged, parked, done and unknown threads alone", () => {
    const old = { ...base, last_activity_at: ago(40) };
    expect(decideStall({ ...old, domain: "Self" }, NOW)).toBeNull();
    expect(decideStall({ ...old, merged_into: 4 }, NOW)).toBeNull();
    for (const status of ["parked", "done", "killed", "unknown"]) expect(decideStall({ ...old, status }, NOW)).toBeNull();
  });
  it("revives only detector stalls with activity after the stall", () => {
    const s = { ...base, status: "stalled", stalled_by: "detector", stalled_at: ago(5), last_activity_at: ago(1) };
    expect(decideStall(s, NOW)).toBe("revive");
    expect(decideStall({ ...s, last_activity_at: ago(20) }, NOW)).toBeNull();
    expect(decideStall({ ...s, stalled_by: "evan" }, NOW)).toBeNull();
  });
  it("guesses the stage from work evidence, blocker and goal", () => {
    expect(inferStage({ goal: "First paying customer", blocker: null, work: 0 })).toBe("start");
    expect(inferStage({ goal: null, blocker: "It is too big", work: 9 })).toBe("middle");
    expect(inferStage({ goal: null, blocker: "The next step is unclear", work: 9 })).toBe("middle");
    expect(inferStage({ goal: null, blocker: "I fear it is not good enough", work: 2 })).toBe("ship");
    expect(inferStage({ goal: "First paying customer", blocker: null, work: 2 })).toBe("middle");
    expect(inferStage({ goal: "First paying customer", blocker: null, work: 6 })).toBe("sell");
    expect(inferStage({ goal: "A V1 people actually use", blocker: null, work: 6 })).toBe("ship");
    expect(inferStage({ goal: "A finished thing I am proud of", blocker: "No time this month", work: 6 })).toBe("finish");
  });
  it("counts idle days from the last activity", () => {
    expect(idleDays({ last_activity_at: ago(15.5), created_at: ago(90) }, NOW)).toBe(15);
  });
  it("heatmap has every stage per domain and a plain line", () => {
    const m = heatmap([
      { id: 1, name: "A", domain: "LCS", stall_stage: "ship", stalled_by: "detector", idle_days: 20 },
      { id: 2, name: "B", domain: "LCS", stall_stage: "ship", stalled_by: "evan", idle_days: 30 },
      { id: 3, name: "C", domain: "Cafecito", stall_stage: null, stalled_by: "evan", idle_days: 2 },
      { id: 4, name: "D", domain: "Self", stall_stage: "ship", stalled_by: "evan", idle_days: 2 },
    ], ["LCS", "Cafecito"]);
    expect(m.cells).toHaveLength(10);
    expect(m.total).toBe(3);
    expect(m.max).toBe(2);
    expect(m.cells.find((c) => c.domain === "LCS" && c.stage === "ship")!.threads.map((t) => t.name)).toEqual(["B", "A"]);
    expect(m.byStage.start).toBe(1);
    expect(heatLine(m.byStage, m.total)).toBe("I think most of your stalls happen when it is time to ship it to people: 2 of 3.");
    expect(heatLine(m.byStage, 0)).toBe("Nothing is stalled right now.");
    expect(heatLine({ start: 1, middle: 1, finish: 1, ship: 0, sell: 0 }, 3)).toMatch(/spread across stages/);
  });
});

describe("stall detector on D1", () => {
  const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
  const id = async (e: Env, slug: string) => (await e.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;
  const t = (e: Env, i: number) => e.DB.prepare(`SELECT status, stalled_by, stalled_at, stall_stage, stall_stage_source, stall_reason FROM threads WHERE id = ?`).bind(i).first<any>();

  it("stalls, logs an event, keeps his blocker, then revives on new work", async () => {
    const e = env();
    const levy = await id(e, "levy");
    await e.DB.prepare(`UPDATE threads SET status = 'active', last_activity_at = ?, stall_reason = 'It is too big' WHERE id = ?`).bind(ago(20), levy).run();
    expect(await detectStalls(e, NOW)).toEqual({ stalled: 1, revived: 0 });
    let row = await t(e, levy);
    expect(row).toMatchObject({ status: "stalled", stalled_by: "detector", stall_stage: "start", stall_stage_source: "detector", stall_reason: "It is too big" });
    const ev = await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? AND source = 'stall_detector'`).bind(levy).all<{ summary: string }>();
    expect(ev.results.map((r) => r.summary)).toEqual(["Stalled: no activity for 20 days."]);
    // Running again changes nothing.
    expect(await detectStalls(e, NOW)).toEqual({ stalled: 0, revived: 0 });
    // A focus session later: back to active.
    const later = new Date(NOW.getTime() + 86400000);
    await e.DB.prepare(`UPDATE threads SET last_activity_at = ? WHERE id = ?`).bind(later.toISOString(), levy).run();
    expect(await detectStalls(e, new Date(later.getTime() + 1000))).toEqual({ stalled: 0, revived: 1 });
    row = await t(e, levy);
    expect(row).toMatchObject({ status: "active", stalled_by: null, stalled_at: null });
    const log = await e.DB.prepare(`SELECT COUNT(*) AS n FROM run_log WHERE job = 'stall_detect' AND status = 'ok'`).first<{ n: number }>();
    expect(log!.n).toBe(3);
  });

  it("marks his own stuck threads as his, never revives them, and keeps a stage he set", async () => {
    const e = env();
    const a = await id(e, "levy");
    const b = await id(e, "portico");
    await e.DB.prepare(`UPDATE threads SET status = 'stalled', last_activity_at = ? WHERE id IN (?, ?)`).bind(ago(1), a, b).run();
    await e.DB.prepare(`UPDATE threads SET stall_stage = 'sell', stall_stage_source = 'evan' WHERE id = ?`).bind(b).run();
    await detectStalls(e, NOW);
    expect(await t(e, a)).toMatchObject({ status: "stalled", stalled_by: "evan", stall_stage: "start" });
    expect(await t(e, b)).toMatchObject({ status: "stalled", stalled_by: "evan", stall_stage: "sell", stall_stage_source: "evan" });
  });

  it("clears stall marks when triage moves a thread out of stalled", async () => {
    const e = env();
    const a = await id(e, "levy");
    await e.DB.prepare(`UPDATE threads SET status = 'parked', stalled_by = 'detector', stalled_at = ? WHERE id = ?`).bind(ago(3), a).run();
    await detectStalls(e, NOW);
    expect(await t(e, a)).toMatchObject({ status: "parked", stalled_by: null });
  });

  it("GET /api/stalls detects first, then returns the heatmap", async () => {
    const e = env();
    const a = await id(e, "levy");
    await e.DB.prepare(`UPDATE threads SET status = 'active', last_activity_at = ? WHERE id = ?`).bind(ago(30), a).run();
    for (let i = 0; i < 6; i++) await e.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'focus', 'Done. x', ?)`).bind(a, ago(40)).run();
    await e.DB.prepare(`UPDATE threads SET definition_of_done = 'First paying customer' WHERE id = ?`).bind(a).run();
    const r = (await handleStalls(new Request("https://x/api/stalls"), e, new URL("https://x/api/stalls"), { now: () => NOW }))!;
    const body = (await r.json()) as any;
    expect(body.total).toBe(1);
    expect(body.stages).toEqual(["start", "middle", "finish", "ship", "sell"]);
    const cell = body.cells.find((c: any) => c.threads.length);
    expect(cell).toMatchObject({ stage: "sell", domain: "LCS" });
    expect(cell.threads[0]).toMatchObject({ idle_days: 30, by: "detector" });
    expect(body.line).toMatch(/^I think most of your stalls happen when it is time to sell it/);
    const post = (await handleStalls(new Request("https://x/api/stalls", { method: "POST" }), e, new URL("https://x/api/stalls")))!;
    expect(post.status).toBe(405);
  });
});
