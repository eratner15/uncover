// M10 items 1 and 4: parked threads come back; rose and thorn patterns, "change" verdicts, decision log, north stars.
import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { coachContext } from "../src/coach";
import { flowChangeExperiment, keywords, needsTriage, parkedDue, parkedLine, patternCandidates, repeats } from "../src/shared/review";
import type { Env } from "../src/env";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const NOW = new Date("2026-12-04T22:00:00Z"); // Friday 5 PM in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
async function call(e: Env, path: string, body?: unknown, now = NOW) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleReview(req, e, new URL(`https://x${path}`), { now: () => now, calendarFetch: async () => "" }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const firstThread = async (e: Env) => (await e.DB.prepare(`SELECT id FROM threads WHERE domain != 'Self' AND status IN ('unknown','active','stalled') ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
async function evenings(e: Env, rows: Array<[string, string | null, string | null]>) {
  for (const [date, rose, thorn] of rows) await e.DB.prepare(`INSERT INTO evening_reviews (date, rose, thorn) VALUES (?, ?, ?)`).bind(date, rose, thorn).run();
}

describe("parked threads come back (M10 item 1)", () => {
  const parked = { id: 1, status: "parked", domain: "LCS", last_activity_at: "2026-11-01T00:00:00Z" };
  it("a parked thread returns to triage only once its review date has passed", () => {
    expect(needsTriage({ ...parked, decision_due_at: "2026-12-01T00:00:00Z" }, NOW)).toBe(true);
    expect(needsTriage({ ...parked, decision_due_at: "2026-12-20T00:00:00Z" }, NOW)).toBe(false);
    expect(needsTriage({ ...parked, decision_due_at: null }, NOW)).toBe(false);
    expect(needsTriage({ ...parked, domain: "Self", decision_due_at: "2026-12-01T00:00:00Z" }, NOW)).toBe(false);
    expect(parkedDue({ ...parked, status: "killed", decision_due_at: "2026-12-01T00:00:00Z" }, NOW)).toBe(false);
  });
  it("asks the plain question with the park date", () => {
    expect(parkedLine("2026-12-04T22:00:00.000Z", 30)).toBe("You parked this on November 4. Keep it parked, restart it or kill it?");
    expect(parkedLine("2026-12-04T22:00:00.000Z", 30)).not.toContain("—");
  });
  it("API: a park comes back after 30 days; keep parked, restart and kill each work", async () => {
    const e = env();
    const id = await firstThread(e);
    await call(e, "/api/review/triage", { thread_id: id, decision: "park" });
    const t = await e.DB.prepare(`SELECT status, decision_due_at FROM threads WHERE id = ?`).bind(id).first<any>();
    expect(t.status).toBe("parked");
    expect((await call(e, "/api/review")).body.triage.some((x: any) => x.id === id)).toBe(false);
    const later = new Date(NOW.getTime() + 31 * 86400000);
    const back = (await call(e, "/api/review", undefined, later)).body.triage.find((x: any) => x.id === id);
    expect(back).toMatchObject({ status: "parked", decision_due_at: t.decision_due_at });
    // Keep it parked: a new review date 30 days on, out of the list.
    await call(e, "/api/review/triage", { thread_id: id, decision: "park" }, later);
    expect((await call(e, "/api/review", undefined, later)).body.triage.some((x: any) => x.id === id)).toBe(false);
    // Restart needs a step and makes it active again.
    const later2 = new Date(later.getTime() + 31 * 86400000);
    expect((await call(e, "/api/review/triage", { thread_id: id, decision: "restart" }, later2)).status).toBe(400);
    expect((await call(e, "/api/review/triage", { thread_id: id, decision: "restart", step: "Open the draft again" }, later2)).body.ok).toBe(true);
    const r = await e.DB.prepare(`SELECT status, next_step, decision_due_at FROM threads WHERE id = ?`).bind(id).first<any>();
    expect(r).toMatchObject({ status: "active", next_step: "Open the draft again", decision_due_at: null });
    const ev = await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? ORDER BY id DESC LIMIT 1`).bind(id).first<{ summary: string }>();
    expect(ev!.summary).toBe("Decision: restart. Next step: Open the draft again");
    // The Decision Stack does not take "restart".
    expect((await call(e, "/api/review/stack", { thread_id: id, decision: "restart", step: "x", stakes: "low", signal: "hunch", values: "fun" }, later2)).status).toBe(400);
  });
  it("the coach context names due parked threads", async () => {
    const e = env();
    const id = await firstThread(e);
    await e.DB.prepare(`UPDATE threads SET status = 'parked', decision_due_at = '2026-12-01T00:00:00.000Z' WHERE id = ?`).bind(id).run();
    const pack = (await coachContext(e, NOW, (async () => "") as never)).pack;
    expect(pack).toContain("You parked this on November 1. Keep it parked, restart it or kill it? (due for a call in the weekly review)");
    await e.DB.prepare(`UPDATE threads SET decision_due_at = '2026-12-30T00:00:00.000Z' WHERE id = ?`).bind(id).run();
    expect((await coachContext(e, NOW, (async () => "") as never)).pack).not.toContain("You parked this on");
  });
});

describe("rose and thorn patterns (M10 item 4a)", () => {
  it("keywords drop stop words and fold plurals", () => {
    expect(keywords("The emails were really hard today, so many emails!").map((k) => k.stem)).toEqual(["email"]);
    expect(keywords("Walked with the kids at the beach").map((k) => k.stem)).toEqual(["walked", "kid", "beach"]);
    expect(keywords(null)).toEqual([]);
  });
  it("a word on 3 different days is a repeat; same days as a stronger word are left out", () => {
    const rows = [
      { date: "2026-11-20", rose: "Beach walk with Ana", thorn: "Inbox and emails" },
      { date: "2026-11-25", rose: "Beach at sunset", thorn: "Email pile again" },
      { date: "2026-12-01", rose: "Coffee", thorn: "Emails ate the morning" },
      { date: "2026-12-02", rose: "Beach run", thorn: "Late to the call" },
      { date: "2026-12-02", rose: "beach", thorn: null }, // same day twice counts once
    ];
    const t = repeats(rows, "thorn");
    expect(t).toEqual([{ stem: "email", word: "emails", days: 3, dates: ["2026-11-20", "2026-11-25", "2026-12-01"] }]);
    expect(repeats(rows, "rose").map((r) => [r.word, r.days])).toEqual([["beach", 3]]);
    expect(repeats(rows.slice(0, 2), "thorn")).toEqual([]);
  });
  it("candidates skip a thorn already in an experiment and a rose already in the playbook", () => {
    const rows = ["2026-11-20", "2026-11-25", "2026-12-01"].map((date) => ({ date, rose: "beach", thorn: "emails" }));
    const all = patternCandidates(rows, [], []);
    expect(all.map((c) => [c.kind, c.word])).toEqual([["thorn", "emails"], ["rose", "beach"]]);
    expect(all[0]!.text).toMatch(/^I think /);
    for (const c of all) expect(c.text + c.line).not.toContain("—");
    expect(patternCandidates(rows, [all[0]!.text], [all[1]!.text])).toEqual([]);
  });
  it("API: candidates show, and one tap writes an experiment or a playbook rule (never without the tap)", async () => {
    const e = env({ ANTHROPIC_API_KEY: undefined });
    await evenings(e, [["2026-11-20", "Beach walk", "Emails all day"], ["2026-11-27", "Beach with the kids", "Email pile"], ["2026-12-03", "Beach run", "Emails again"], ["2026-10-01", "x", "Taxes"], ["2026-10-02", "x", "Taxes"], ["2026-10-03", "x", "Taxes"]]);
    const g = await call(e, "/api/review");
    expect(g.body.patterns.map((p: any) => [p.kind, p.word, p.days])).toEqual([["thorn", "emails", 3], ["rose", "beach", 3]]); // taxes is older than 4 weeks
    await call(e, "/api/review/read", {}); // the plain read runs; nothing is written from the patterns
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM experiments`).first<{ n: number }>())!.n).toBe(0);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM playbook`).first<{ n: number }>())!.n).toBe(0);
    const x = await call(e, "/api/review/pattern", { kind: "thorn", word: "emails" });
    expect(x.body.experiment_id).toBeGreaterThan(0);
    const exp = await e.DB.prepare(`SELECT hypothesis, metric, start_at, end_at FROM experiments`).first<any>();
    expect(exp.hypothesis).toContain('"emails"');
    expect(exp.metric).toBe('Days "emails" is a thorn');
    expect(Date.parse(exp.end_at) - Date.parse(exp.start_at)).toBe(7 * 86400000);
    const p = await call(e, "/api/review/pattern", { kind: "rose", word: "beach" });
    expect(p.body.playbook_rule_id).toBeGreaterThan(0);
    expect((await e.DB.prepare(`SELECT rule FROM playbook`).first<{ rule: string }>())!.rule).toBe('Protect "beach". It was a rose on 3 days in 4 weeks.');
    expect((await call(e, "/api/review")).body.patterns).toEqual([]);
    expect((await call(e, "/api/review/pattern", { kind: "rose", word: "beach" })).status).toBe(400);
    expect((await call(e, "/api/review/pattern", { kind: "thorn", word: "anything I like" })).status).toBe(400);
  });
  it("the coach read gets the repeats in its input", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    await evenings(e, [["2026-11-20", null, "Emails"], ["2026-11-27", null, "Emails"], ["2026-12-03", null, "Emails"]]);
    const calls: any[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ content: [{ type: "text", text: '{"observations":["a","b","c"],"experiment":null,"notebook":""}' }], usage: { input_tokens: 10, output_tokens: 10 } }));
    }) as unknown as typeof fetch;
    await handleReview(new Request("https://x/api/review/read", { method: "POST", body: "{}" }), e, new URL("https://x/api/review/read"), { now: () => NOW, fetchImpl, calendarFetch: async () => "" });
    expect(JSON.stringify(calls[0].messages)).toContain('rose_thorn_repeats');
    expect(JSON.stringify(calls[0].messages)).toContain('emails');
  });
});

describe("a change verdict does something (M10 item 4b)", () => {
  it("each flow has a small experiment", () => {
    expect(flowChangeExperiment("evening_review").text).toMatch(/^I think a shorter evening review/);
    expect(flowChangeExperiment("focus").text).toBe('I think a smaller "Start on the next step" helps. Do only its first step for 7 days.');
  });
  it("API: change is offered after the week closes, one tap starts it, then it is gone", async () => {
    const e = env();
    // The evening review skipped 3 of 3 this week and last week: flagged.
    for (const d of ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-30", "2026-12-01", "2026-12-02"]) {
      await e.DB.prepare(`INSERT INTO friction_metrics (flow, skipped, date) VALUES ('evening_review', 1, ?)`).bind(d).run();
    }
    expect((await call(e, "/api/review")).body.changes).toEqual([]);
    const d = await call(e, "/api/review/done", { friction: { evening_review: "change" } });
    expect(d.body.changes).toEqual([{ flow: "evening_review", label: "Evening review", ...flowChangeExperiment("evening_review") }]);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM experiments`).first<{ n: number }>())!.n).toBe(0);
    expect((await call(e, "/api/review")).body.changes).toHaveLength(1);
    expect((await call(e, "/api/review/change", { flow: "morning_launch" })).status).toBe(400);
    const s = await call(e, "/api/review/change", { flow: "evening_review" });
    expect(s.body.experiment_id).toBeGreaterThan(0);
    expect((await call(e, "/api/review")).body.changes).toEqual([]);
    // Two weeks later the offer is gone.
    await e.DB.prepare(`DELETE FROM experiments`).run();
    expect((await call(e, "/api/review", undefined, new Date(NOW.getTime() + 15 * 86400000))).body.changes).toEqual([]);
  });
});

describe("decision log and north stars (M10 items 4c and 4d)", () => {
  it("lists past Decision Stack calls newest first, read only", async () => {
    const e = env();
    const ids = (await e.DB.prepare(`SELECT id FROM threads WHERE domain != 'Self' ORDER BY id LIMIT 2`).all<{ id: number }>()).results.map((r) => r.id);
    await e.DB.prepare(`INSERT INTO decisions (thread_id, week, stakes, signal, value, suggested, decision, commitment, created_at) VALUES (?, '2026-W47', 'low', 'hunch', 'fun', 'kill', 'kill', 'Learned to test first', '2026-11-20T10:00:00.000Z')`).bind(ids[0]).run();
    await call(e, "/api/review/stack", { thread_id: ids[1], decision: "shrink", step: "Ship the one-pager", stakes: "high", signal: "asked", values: "revenue" });
    const r = await call(e, "/api/review/decisions");
    expect(r.status).toBe(200);
    expect(r.body.decisions.map((d: any) => d.decision)).toEqual(["shrink", "kill"]);
    expect(r.body.decisions[0]).toMatchObject({ week: "2026-W49", suggested: "shrink", commitment: "Ship the one-pager", stakes: "high", signal: "asked", value: "revenue" });
    expect(typeof r.body.decisions[0].thread).toBe("string");
    expect((await call(e, "/api/review/decisions", {})).status).toBe(404);
  });
  it("north stars come with the review only when saved", async () => {
    const e = env();
    expect((await call(e, "/api/review")).body.north_stars).toEqual([]);
    await e.DB.prepare(`INSERT INTO beliefs (subject, statement, confidence, status, group_label) VALUES ('self', 'Portico has 5 paying RIAs.', 'stated', 'confirmed', 'North star')`).run();
    expect((await call(e, "/api/review")).body.north_stars).toEqual(["Portico has 5 paying RIAs."]);
  });
});

describe("a fresh one-tap experiment is not judged the same week", () => {
  it("last_experiment skips experiments started in the last 3 days", async () => {
    const e = env();
    await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior, start_at) VALUES ('Older', 'Older', '2026-11-27T22:00:00.000Z'), ('New today', 'New today', ?)`).bind(NOW.toISOString()).run();
    expect((await call(e, "/api/review")).body.last_experiment.hypothesis).toBe("Older");
  });
});

describe("one experiment at a time, new replaces old (Needs Evan O)", () => {
  const exp = (e: Env, id: number) => e.DB.prepare(`SELECT verdict, replaced_at, replaced_by FROM experiments WHERE id = ?`).bind(id).first<any>();
  const old = async (e: Env, text = "Old experiment") =>
    Number((await e.DB.prepare(`INSERT INTO experiments (hypothesis, behavior, start_at, end_at) VALUES (?, ?, '2026-11-20T22:00:00.000Z', '2026-11-27T22:00:00.000Z')`).bind(text, text).run()).meta.last_row_id);

  it("a one-tap pattern experiment ends the open one as replaced, not kept or dropped", async () => {
    const e = env({ ANTHROPIC_API_KEY: undefined });
    const first = await old(e);
    expect((await call(e, "/api/review")).body.open_experiment).toEqual({ id: first, hypothesis: "Old experiment" });
    await evenings(e, [["2026-11-20", null, "Emails"], ["2026-11-27", null, "Emails"], ["2026-12-03", null, "Emails"]]);
    const x = await call(e, "/api/review/pattern", { kind: "thorn", word: "emails" });
    expect(await exp(e, first)).toEqual({ verdict: null, replaced_at: NOW.toISOString(), replaced_by: x.body.experiment_id });
    expect(await exp(e, x.body.experiment_id)).toEqual({ verdict: null, replaced_at: null, replaced_by: null });
    const g = (await call(e, "/api/review")).body;
    expect(g.open_experiment.id).toBe(x.body.experiment_id);
    // The replaced one never gets the keep, change or drop question. The new one is too new for this week.
    expect(g.last_experiment).toBeNull();
    // The coach sees only the open one.
    const pack = (await coachContext(e, NOW, (async () => "") as never)).pack;
    expect(pack).toContain('"emails"');
    expect(pack).not.toContain("Old experiment");
  });

  it("a one-tap change experiment replaces the open one too", async () => {
    const e = env();
    const first = await old(e);
    for (const d of ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-30", "2026-12-01", "2026-12-02"]) {
      await e.DB.prepare(`INSERT INTO friction_metrics (flow, skipped, date) VALUES ('evening_review', 1, ?)`).bind(d).run();
    }
    await call(e, "/api/review/done", { friction: { evening_review: "change" } });
    const s = await call(e, "/api/review/change", { flow: "evening_review" });
    expect((await exp(e, first)).replaced_by).toBe(s.body.experiment_id);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM experiments WHERE verdict IS NULL AND replaced_at IS NULL`).first<{ n: number }>())!.n).toBe(1);
  });

  it("closing the week: his verdict on last week's experiment stays; any other open one is replaced", async () => {
    const e = env();
    const a = await old(e, "Experiment A");
    const b = await old(e, "Experiment B");
    await e.DB.prepare(`INSERT INTO weekly_reviews (week, read) VALUES ('2026-W49', ?)`)
      .bind(JSON.stringify({ observations: ["I think a", "I think b", "I think c"], experiment: { text: "I think a walk helps", measure: "Walks" }, notebook: "" })).run();
    expect((await call(e, "/api/review")).body.last_experiment.id).toBe(b);
    const d = await call(e, "/api/review/done", { accept_experiment: true, last_experiment_id: b, last_verdict: "drop" });
    expect(d.body.ok).toBe(true);
    expect(await exp(e, b)).toEqual({ verdict: "drop", replaced_at: null, replaced_by: null });
    expect(await exp(e, a)).toEqual({ verdict: null, replaced_at: NOW.toISOString(), replaced_by: d.body.experiment_id });
    const open = await e.DB.prepare(`SELECT id FROM experiments WHERE verdict IS NULL AND replaced_at IS NULL`).all<{ id: number }>();
    expect(open.results.map((r) => r.id)).toEqual([d.body.experiment_id]);
  });

  it("closing the week with no answer on the open experiment: the new one replaces it", async () => {
    const e = env();
    const a = await old(e, "Experiment A");
    await e.DB.prepare(`INSERT INTO weekly_reviews (week, read) VALUES ('2026-W49', ?)`)
      .bind(JSON.stringify({ observations: ["I think a", "I think b", "I think c"], experiment: { text: "I think a walk helps", measure: "Walks" }, notebook: "" })).run();
    const d = await call(e, "/api/review/done", { accept_experiment: true });
    expect(await exp(e, a)).toMatchObject({ verdict: null, replaced_by: d.body.experiment_id });
  });

  it("the migration leaves only the newest of several open experiments open", async () => {
    const e = env();
    const a = await old(e, "A");
    const b = await old(e, "B");
    await e.DB.prepare(`UPDATE experiments SET verdict = 'keep' WHERE id = ?`).bind(a).run();
    const c = await old(e, "C");
    const sql = readFileSync(join(__dirname, "..", "migrations", "0043_experiment_replaced.sql"), "utf8");
    await e.DB.exec(sql.slice(sql.indexOf("UPDATE experiments")));
    expect(await exp(e, a)).toEqual({ verdict: "keep", replaced_at: null, replaced_by: null });
    expect(await exp(e, b)).toMatchObject({ verdict: null, replaced_by: c });
    expect(await exp(e, c)).toEqual({ verdict: null, replaced_at: null, replaced_by: null });
  });
});
