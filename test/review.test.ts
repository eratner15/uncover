import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { allocation, allocationLine, isoWeek, lastSevenDays, needsTriage, parseReviewRead, reviewWeek } from "../src/shared/review";
import { encryptField, importKey } from "../src/crypto";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 7)));
const NOW = new Date("2026-12-04T22:00:00Z"); // Friday 5 PM in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
function fakeClaude(text: string, status = 200) {
  const calls: any[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(status === 200 ? { content: [{ type: "text", text }], usage: { input_tokens: 2000, output_tokens: 300 } } : { error: { message: "nope" } }), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
async function call(e: Env, path: string, body?: unknown, fetchImpl?: typeof fetch, now = NOW) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleReview(req, e, new URL(`https://x${path}`), { now: () => now, fetchImpl, calendarFetch: async () => "" }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const GOOD = JSON.stringify({
  crisis: false,
  observations: ["Focus sessions before noon went well.", "I think late starts slowed your switches — three times.", "I think Cafecito got little time."],
  experiment: { text: "Start one Cafecito session before noon on Tuesday and Thursday.", measure: "Cafecito sessions before noon" },
  notebook: "Watch Cafecito time and late starts.",
});

describe("weekly review logic", () => {
  it("labels ISO weeks and closes last week on Monday", () => {
    expect(isoWeek("2026-12-04")).toBe("2026-W49");
    expect(isoWeek("2027-01-01")).toBe("2026-W53");
    expect(reviewWeek("2026-12-07")).toBe("2026-W49"); // Monday reviews the week that ended
    expect(reviewWeek("2026-12-05")).toBe("2026-W49");
    expect(lastSevenDays("2026-12-04")).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  });
  it("splits focus minutes against 60 / 25 / 15", () => {
    const a = allocation({ LCS: 300, Cafecito: 60, "Joy+Revenue": 40, Personal: 500 });
    expect(a.total).toBe(400);
    expect(a.rows.map((r) => r.pct)).toEqual([75, 15, 10]);
    expect(allocationLine(a)).toBe("LCS got 75% against a target of 60%.");
    expect(allocationLine(allocation({ LCS: 10 }))).toMatch(/Not enough focus time/);
  });
  it("asks for a decision on open threads with no activity for 14 days", () => {
    const old = { id: 1, status: "active", domain: "LCS", last_activity_at: "2026-11-01T00:00:00Z" };
    expect(needsTriage(old, NOW)).toBe(true);
    expect(needsTriage({ ...old, last_activity_at: "2026-12-01T00:00:00Z" }, NOW)).toBe(false);
    expect(needsTriage({ ...old, status: "parked" }, NOW)).toBe(false);
    expect(needsTriage({ ...old, domain: "Self" }, NOW)).toBe(false);
    expect(needsTriage({ ...old, last_activity_at: null }, NOW)).toBe(true);
  });
  it("parses the coach's read: I think, no em dashes, crisis flag", () => {
    const r = parseReviewRead("Here you go:\n" + GOOD) as any;
    expect(r.observations).toHaveLength(3);
    for (const o of r.observations) { expect(o).toMatch(/^I think /); expect(o).not.toContain("—"); }
    expect(r.experiment.text).toMatch(/^I think /);
    expect(parseReviewRead('{"crisis": true}')).toBe("crisis");
    expect(parseReviewRead("no json")).toBeNull();
    expect(parseReviewRead('{"observations": ["one"]}')).toBeNull();
  });
});

describe("weekly review API", () => {
  it("counts the week from stored rows and decrypts mood only with the key", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const key = await importKey(KEY);
    const id = (await e.DB.prepare(`SELECT id FROM threads WHERE domain = 'LCS' ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
    await e.DB.prepare(`INSERT INTO checkins (type, date, mood_enc, completion_seconds) VALUES ('morning', '2026-12-03', ?, 40)`).bind(await encryptField(key, "4")).run();
    await e.DB.prepare(`INSERT INTO checkins (type, date, mood_enc, completion_seconds) VALUES ('morning', '2026-12-04', ?, 50)`).bind(await encryptField(key, "2")).run();
    await e.DB.prepare(`INSERT INTO evening_reviews (date, skipped) VALUES ('2026-12-03', 0), ('2026-12-02', 1)`).run();
    await e.DB.prepare(`INSERT INTO wins (date, text) VALUES ('2026-12-03', 'Sent the draft')`).run();
    await e.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, planned_minutes, in_focus, started_at, ended_at, outcome) VALUES (?, 'x', 25, 1, '2026-12-03T14:00:00Z', '2026-12-03T14:40:00Z', 'done')`).bind(id).run();
    await e.DB.prepare(`INSERT INTO transitions (label, planned_at, actual_at, delta_minutes, friction_tags) VALUES ('Calendar event', '2026-12-03T18:00:00Z', '2026-12-03T18:06:00Z', 6, '["late_start"]')`).run();
    const g = await call(e, "/api/review");
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ week: "2026-W49", weekday: 5, done: false, mornings: 2, evenings: 1, wins: ["Sent the draft"], mood_avg: 3 });
    expect(g.body.focus).toMatchObject({ sessions: 1, minutes: 40, done: 1 });
    expect(g.body.transitions).toMatchObject({ count: 1, avg_delta: 6, tags: [{ key: "late_start", count: 1 }] });
    expect(g.body.allocation.rows[0]).toMatchObject({ domain: "LCS", minutes: 40, pct: 100 });
    const plain = await call({ ...e, ENCRYPTION_KEY: undefined }, "/api/review");
    expect(plain.body.mood_avg).toBeNull();
  });

  it("triage: finish needs a step, park and kill change status, every decision is logged", async () => {
    const e = env();
    const ids = (await e.DB.prepare(`SELECT id FROM threads WHERE domain != 'Self' AND status IN ('unknown','active','stalled') ORDER BY id LIMIT 3`).all<{ id: number }>()).results.map((r) => r.id);
    await e.DB.prepare(`UPDATE threads SET last_activity_at = '2026-10-01T00:00:00Z' WHERE id IN (${ids.join(",")})`).run();
    const before = (await call(e, "/api/review")).body.triage.length;
    expect(before).toBeGreaterThanOrEqual(3);
    expect((await call(e, "/api/review/triage", { thread_id: ids[0], decision: "finish" })).status).toBe(400);
    expect((await call(e, "/api/review/triage", { thread_id: ids[0], decision: "later" })).status).toBe(400);
    const f = await call(e, "/api/review/triage", { thread_id: ids[0], decision: "shrink", step: "Write the one-page outline" });
    expect(f.body).toMatchObject({ ok: true, remaining: before - 1 });
    await call(e, "/api/review/triage", { thread_id: ids[1], decision: "park" });
    await call(e, "/api/review/triage", { thread_id: ids[2], decision: "kill" });
    const rows = (await e.DB.prepare(`SELECT id, status, next_step FROM threads WHERE id IN (${ids.join(",")}) ORDER BY id`).all<any>()).results;
    expect(rows.map((r) => r.status)).toEqual(["active", "parked", "killed"]);
    expect(rows[0].next_step).toBe("Write the one-page outline");
    const ev = await e.DB.prepare(`SELECT COUNT(*) AS n FROM thread_events WHERE source = 'weekly_review'`).first<{ n: number }>();
    expect(ev!.n).toBe(3);
    const wr = await e.DB.prepare(`SELECT triaged FROM weekly_reviews WHERE week = '2026-W49'`).first<{ triaged: number }>();
    expect(wr!.triaged).toBe(3);
  });

  it("triage step with crisis words: care card, nothing stored", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
    const r = await call(e, "/api/review/triage", { thread_id: id, decision: "shrink", step: "I want to kill myself" });
    expect(r.body.crisis).toBeTruthy();
    const ev = await e.DB.prepare(`SELECT COUNT(*) AS n FROM thread_events WHERE source = 'weekly_review'`).first<{ n: number }>();
    expect(ev!.n).toBe(0);
  });

  it("coach read: Opus weekly_review job, stored with the notebook, and reused on reload", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const c = fakeClaude(GOOD);
    const r = await call(e, "/api/review/read", {}, c.fetchImpl);
    expect(r.body.source).toBe("coach");
    expect(r.body.read.observations).toHaveLength(3);
    expect(c.calls[0].model).toBe("claude-opus-5-5");
    expect(JSON.stringify(c.calls[0].system)).toContain("Weekly review");
    const nb = await e.DB.prepare(`SELECT week, notes FROM coach_notebook`).first<any>();
    expect(nb).toMatchObject({ week: "2026-W49", notes: "Watch Cafecito time and late starts." });
    const g = await call(e, "/api/review");
    expect(g.body.read.experiment.measure).toBe("Cafecito sessions before noon");
    expect(g.body.read_source).toBe("coach");
  });

  it("no key or a failed call: a plain read from the numbers, still one experiment", async () => {
    const e = env();
    const r = await call(e, "/api/review/read", {});
    expect(r.body.source).toBe("plain");
    expect(r.body.notice).toMatch(/API key/);
    expect(r.body.read.observations).toHaveLength(3);
    for (const o of r.body.read.observations) expect(o).toMatch(/^I think /);
    expect(r.body.read.experiment.text).toMatch(/^I think /);
    const bad = await call(env({ ANTHROPIC_API_KEY: "sk-ant-test" }), "/api/review/read", {}, fakeClaude("", 500).fetchImpl);
    expect(bad.body.source).toBe("plain");
  });

  it("coach flags a crisis: care card, nothing stored", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const r = await call(e, "/api/review/read", {}, fakeClaude('{"crisis": true}').fetchImpl);
    expect(r.body.crisis).toBeTruthy();
    const wr = await e.DB.prepare(`SELECT read FROM weekly_reviews`).first<{ read: string | null }>();
    expect(wr?.read ?? null).toBeNull();
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM coach_notebook`).first<{ n: number }>())!.n).toBe(0);
  });

  it("done: starts the experiment once, records last week's verdict and the time split", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const old = await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior) VALUES ('Old idea', 'Old idea')`).run();
    const oldId = Number(old.meta.last_row_id);
    await call(e, "/api/review/read", {}, fakeClaude(GOOD).fetchImpl);
    const d = await call(e, "/api/review/done", { accept_experiment: true, last_experiment_id: oldId, last_verdict: "drop" });
    expect(d.body.ok).toBe(true);
    const again = await call(e, "/api/review/done", { accept_experiment: true });
    expect(again.body.experiment_id).toBe(d.body.experiment_id);
    const exps = (await e.DB.prepare(`SELECT id, hypothesis, metric, start_at, end_at, verdict FROM experiments ORDER BY id`).all<any>()).results;
    expect(exps).toHaveLength(2);
    expect(exps[0].verdict).toBe("drop");
    expect(exps[1]).toMatchObject({ metric: "Cafecito sessions before noon", start_at: NOW.toISOString() });
    expect(Date.parse(exps[1].end_at) - NOW.getTime()).toBe(7 * 86400000);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM time_allocation WHERE week = '2026-W49'`).first<{ n: number }>())!.n).toBe(1);
    expect((await call(e, "/api/review")).body.done).toBe(true);
  });
});

describe("calm that helps (M7 item 4)", () => {
  async function seed(e: Env, rows: Array<[string, string | null, number | null, number | null, string]>) {
    const key = await importKey(KEY);
    for (const [protocol, variant, b, a, at] of rows) {
      await e.DB.prepare(`INSERT INTO calm_sessions (protocol, variant, trigger, duration_seconds, mood_before_enc, mood_after_enc, created_at) VALUES (?, ?, 'manual', 60, ?, ?, ?)`)
        .bind(protocol, variant, b === null ? null : await encryptField(key, String(b)), a === null ? null : await encryptField(key, String(a)), at).run();
    }
  }
  it("names the calm tool that lifts his mood most over 4 weeks, averages only", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seed(e, [
      ["physiological_sigh", null, 2, 4, "2026-12-03T10:00:00.000Z"],
      ["physiological_sigh", null, 3, 4, "2026-11-20T10:00:00.000Z"],
      ["meditation", "settle_3", 2, 3, "2026-12-01T10:00:00.000Z"],
      ["meditation", "settle_3", 3, 3, "2026-11-25T10:00:00.000Z"],
      ["box", null, 1, 5, "2026-10-01T10:00:00.000Z"], // older than 28 days: left out
      ["box", null, 1, 5, "2026-10-02T10:00:00.000Z"],
    ]);
    const r = await call(e, "/api/review");
    expect(r.body.calm_helps).toEqual({
      line: "Physiological sigh helps you most: mood up 1.5 on average over 2 rated sessions. Next: 3 min settle.",
      rows: [{ label: "Physiological sigh", lift: 1.5, rated: 2 }, { label: "3 min settle", lift: 0.5, rated: 2 }],
    });
    expect(JSON.stringify(r.body.calm_helps)).not.toMatch(/v1:/);
  });
  it("shows nothing without the key or with too few rated sessions", async () => {
    const e = env();
    await e.DB.prepare(`INSERT INTO calm_sessions (protocol, trigger, duration_seconds, created_at) VALUES ('box','manual',60,'2026-12-03T10:00:00.000Z')`).run();
    expect((await call(e, "/api/review")).body.calm_helps).toBeNull();
    const k = env({ ENCRYPTION_KEY: KEY });
    await seed(k, [["box", null, 2, 4, "2026-12-03T10:00:00.000Z"]]);
    expect((await call(k, "/api/review")).body.calm_helps).toBeNull();
  });
});
