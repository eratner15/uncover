import { describe, expect, it, vi } from "vitest";
import { handle } from "../src/index";
import { handleHome } from "../src/home";
import { suggestsCrisis } from "../src/crisis";
import {
  activeThreads, captureMessage, cleanStep, coolingUntil, deriveTopThree, fallbackStep, focusState, outcomeLine, parseTopThree, partOfDay,
} from "../src/shared/home";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-05T15:00:00Z"); // 10:00 in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50", ...extra });
const deps = { now: () => NOW };

async function get(e: Env, path: string, d = deps): Promise<{ status: number; body: any }> {
  const r = (await handleHome(new Request(`https://x${path}`), e, new URL(`https://x${path}`), d))!;
  return { status: r.status, body: await r.json() };
}
async function post(e: Env, path: string, body: unknown, d: Parameters<typeof handleHome>[3] = deps): Promise<{ status: number; body: any }> {
  const req = new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleHome(req, e, new URL(req.url), d))!;
  return { status: r.status, body: await r.json() };
}

/** Make three threads active with ranks and next steps, like after First Uncover. */
async function seedActive(e: Env): Promise<void> {
  const db = e.DB;
  await db.prepare(`UPDATE threads SET status = 'active', rank_position = 2, next_step = 'Write the intro' WHERE id = 3`).run();
  await db.prepare(`UPDATE threads SET status = 'stalled', rank_position = 1, next_step = 'Ship the sample report' WHERE id = 5`).run();
  await db.prepare(`UPDATE threads SET status = 'active', rank_position = 3, next_step = NULL WHERE id = 8`).run();
  await db.prepare(`UPDATE threads SET status = 'parked', rank_position = 4 WHERE id = 9`).run();
}
const name = async (e: Env, id: number) => (await e.DB.prepare(`SELECT name FROM threads WHERE id = ?`).bind(id).first<{ name: string }>())!.name;

describe("home rules (pure)", () => {
  const t = (id: number, status: string, rank: number | null, rating: string | null = null, next: string | null = null) =>
    ({ id, name: `T${id}`, status, sweep_rating: rating, rank_position: rank, next_step: next });

  it("orders real active threads by rank, then active before stalled, and drops parked and closed ones", () => {
    const list = activeThreads([t(1, "stalled", null), t(2, "active", null), t(3, "active", 2), t(4, "stalled", 1), t(5, "parked", 0), t(6, "killed", null)]);
    expect(list.map((x) => x.id)).toEqual([4, 3, 2, 1]);
  });

  it("falls back to alive and stuck sweep ratings before statuses are set", () => {
    const list = activeThreads([t(1, "unknown", null, "stuck"), t(2, "unknown", null, "alive"), t(3, "unknown", null, "dead"), t(4, "unknown", null, null)]);
    expect(list.map((x) => x.id)).toEqual([2, 1]);
  });

  it("derives the top three from next steps", () => {
    expect(deriveTopThree([t(1, "active", 1, null, "Call Ana"), t(2, "active", 2), t(3, "active", 3), t(4, "active", 4)])).toEqual(["T1: Call Ana", "T2", "T3"]);
  });

  it("parses saved top three from strings or objects and survives bad JSON", () => {
    expect(parseTopThree('["a",{"text":"b"},""]', "[true,false]")).toEqual([{ text: "a", done: true }, { text: "b", done: false }]);
    expect(parseTopThree("not json", null)).toEqual([]);
    expect(parseTopThree('{"a":1}', null)).toEqual([]);
  });

  it("shows outcome counts only, never zeros, streaks, points or badges", () => {
    expect(outcomeLine({ on_time_exits: 0, threads_closed: 0, wins: 0, first_steps: 0 })).toBeNull();
    expect(outcomeLine({ on_time_exits: 3, threads_closed: 1, wins: 0, first_steps: 0 })).toBe("This week: 3 on-time exits. 1 thread closed.");
    const line = outcomeLine({ on_time_exits: 1, threads_closed: 2, wins: 2, first_steps: 1 })!;
    expect(line).not.toMatch(/streak|point|badge|in a row|missed|\b0\b/i);
  });

  it("cools ideas for 72 hours and sends Evan back to his thread", () => {
    expect(coolingUntil(NOW)).toBe("2026-12-08T15:00:00.000Z");
    expect(captureMessage("Portico")).toBe("Captured. It waits in your idea inbox for 72 hours. Back to Portico.");
    expect(captureMessage(null)).toMatch(/Back to what you were doing\.$/);
  });

  it("cleans the coach reply into one short step with no em dashes", () => {
    expect(cleanStep("Step: **Open the Portico deck — and write one line.**\nMore text")).toBe("Open the Portico deck, and write one line.");
    expect(cleanStep('1. "Find the draft."')).toBe("Find the draft.");
    expect(cleanStep("\n\n")).toBe("");
    expect(cleanStep("x ".repeat(200)).length).toBeLessThanOrEqual(200);
  });

  it("runs the 2-minute focus timer from a monotonic clock", () => {
    expect(focusState(0)).toEqual({ remaining: 120, label: "2:00", progress: 0, over: false });
    expect(focusState(500).label).toBe("2:00");
    expect(focusState(61_000)).toMatchObject({ remaining: 59, label: "0:59", over: false });
    expect(focusState(119_001).label).toBe("0:01");
    expect(focusState(120_000)).toMatchObject({ remaining: 0, label: "0:00", progress: 1, over: true });
    expect(focusState(500_000)).toMatchObject({ remaining: 0, progress: 1, over: true });
    expect(partOfDay(9)).toBe("morning");
    expect(partOfDay(13)).toBe("afternoon");
    expect(partOfDay(21)).toBe("evening");
  });

  it("always has a fallback step", () => {
    expect(fallbackStep({ name: "Portico", next_step: "Ship the sample" })).toMatch(/Ship the sample$/);
    expect(fallbackStep({ name: "Portico", next_step: null })).toMatch(/Portico/);
    expect(fallbackStep(null)).toBeTruthy();
  });

  it("flags crisis words and leaves ordinary work words alone", () => {
    for (const s of ["I want to die", "thinking about suicide", "I might hurt myself", "everyone is better off without me", "I don't want to be alive", "I could kill him"]) {
      expect(suggestsCrisis(s), s).toBe(true);
    }
    for (const s of ["kill the Portico thread", "this deadline is killing me", "app idea: dead simple invoicing", "end the call early"]) {
      expect(suggestsCrisis(s), s).toBe(false);
    }
  });
});

describe("GET /api/home", () => {
  it("shows today's one thing, the next step and a derived top three", async () => {
    const e = env();
    await seedActive(e);
    const { status, body } = await get(e, "/api/home");
    expect(status).toBe(200);
    expect(body.date).toBe("2026-12-05");
    expect(body.one_thing).toEqual({ thread_id: 5, name: await name(e, 5), next_step: "Ship the sample report", why: null });
    expect(body.top_three.saved).toBe(false);
    expect(body.top_three.items.map((x: any) => x.text)).toEqual([`${await name(e, 5)}: Ship the sample report`, `${await name(e, 3)}: Write the intro`, await name(e, 8)]);
    expect(body.outcomes.line).toBeNull();
  });

  it("Needs Evan N: an accepted 7 on Your Map sets the order of the one thing, the top three and I'm frozen", async () => {
    const e = env();
    await seedActive(e);
    // A changed 7 that he has not accepted yet does not change Home.
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change) VALUES ('[8,3,5]', 'swap')`).run();
    expect((await get(e, "/api/home")).body.one_thing.thread_id).toBe(5);
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES ('[8,3,5]', 'accept', ?)`).bind(NOW.toISOString()).run();
    const { body } = await get(e, "/api/home");
    expect(body.one_thing.thread_id).toBe(8);
    expect(body.top_three.items.map((x: any) => x.text)).toEqual([await name(e, 8), `${await name(e, 3)}: Write the intro`, `${await name(e, 5)}: Ship the sample report`]);
    expect((await get(e, "/api/home/frozen")).body.threads.slice(0, 3).map((t: any) => t.id)).toEqual([8, 3, 5]);
  });

  it("Needs Evan N: threads outside the accepted 7 keep their order after it, and a focus pick does not jump the 7", async () => {
    const e = env();
    await seedActive(e);
    await e.DB.prepare(`UPDATE threads SET focus_slot = 1 WHERE id = 5`).run();
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES ('[3]', 'accept', ?)`).bind(NOW.toISOString()).run();
    const { body } = await get(e, "/api/home");
    expect(body.one_thing.thread_id).toBe(3);
    expect(body.top_three.items.map((x: any) => x.text)).toEqual([`${await name(e, 3)}: Write the intro`, `${await name(e, 5)}: Ship the sample report`, await name(e, 8)]);
  });

  it("has no one thing before any thread is active", async () => {
    const { body } = await get(env(), "/api/home");
    expect(body.one_thing).toBeNull();
    expect(body.top_three.items).toEqual([]);
  });

  it("counts real outcomes for the last 7 days only", async () => {
    const e = env();
    const recent = "2026-12-04T12:00:00.000Z";
    const old = "2026-11-01T12:00:00.000Z";
    await e.DB.prepare(`INSERT INTO transitions (label, planned_at, actual_at, delta_minutes) VALUES ('a', ?, ?, -2), ('b', ?, ?, 0), ('c', ?, ?, 9), ('d', ?, ?, -1)`)
      .bind(recent, recent, recent, recent, recent, recent, old, old).run();
    await e.DB.prepare(`UPDATE threads SET status = 'done', updated_at = ? WHERE id = 1`).bind(recent).run();
    await e.DB.prepare(`UPDATE threads SET status = 'killed', updated_at = ? WHERE id = 2`).bind(old).run();
    const { body } = await get(e, "/api/home");
    expect(body.outcomes).toMatchObject({ on_time_exits: 2, threads_closed: 1, wins: 0, first_steps: 0 });
    expect(body.outcomes.line).toBe("This week: 2 on-time exits. 1 thread closed.");
  });

  it("counts full focus sessions that ended done or moved (E13)", async () => {
    const e = env();
    const recent = "2026-12-04T12:00:00.000Z";
    const old = "2026-11-01T12:00:00.000Z";
    await e.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, planned_minutes, in_focus, started_at, ended_at, outcome) VALUES
      (1, 'a', 25, 1, ?, ?, 'done'), (1, 'b', 25, 1, ?, ?, 'moved'), (1, 'c', 25, 1, ?, ?, 'stuck'), (1, 'd', 25, 1, ?, ?, 'switched'), (1, 'e', 25, 1, ?, ?, 'done'), (1, 'f', 25, 1, ?, NULL, NULL)`)
      .bind(recent, recent, recent, recent, recent, recent, recent, recent, old, old, recent).run();
    const { body } = await get(e, "/api/home");
    expect(body.outcomes.focus_sessions).toBe(2);
    expect(body.outcomes.line).toBe("This week: 2 focus sessions.");
  });

  it("is behind Access like every other route", async () => {
    const e = env({ ENVIRONMENT: "preview" });
    expect((await handle(new Request("https://x/api/home"), e)).status).toBe(401);
  });
});

describe("POST /api/home/top", () => {
  it("saves a tap to today's morning check-in and keeps it", async () => {
    const e = env();
    await seedActive(e);
    const first = (await get(e, "/api/home")).body.top_three.items;
    const r = await post(e, "/api/home/top", { index: 1, done: true, text: first[1].text });
    expect(r.status).toBe(200);
    expect(r.body.items.map((x: any) => x.done)).toEqual([false, true, false]);
    const row = await e.DB.prepare(`SELECT type, date, top_three, done FROM checkins`).first<Record<string, string>>();
    expect(row).toMatchObject({ type: "morning", date: "2026-12-05", done: "[false,true,false]" });
    expect(JSON.parse(row!.top_three!)).toEqual(first.map((x: any) => x.text));

    // Untick, then a later rank change does not rewrite today's saved list.
    await post(e, "/api/home/top", { index: 1, done: false });
    await e.DB.prepare(`UPDATE threads SET rank_position = 0 WHERE id = 8`).run();
    const again = (await get(e, "/api/home")).body.top_three;
    expect(again.saved).toBe(true);
    expect(again.items).toEqual(first.map((x: any) => ({ text: x.text, done: false })));
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM checkins`).first<{ n: number }>())!.n).toBe(1);
  });

  it("refuses a bad index, a missing done and a stale text", async () => {
    const e = env();
    await seedActive(e);
    expect((await post(e, "/api/home/top", { index: 5, done: true })).status).toBe(400);
    expect((await post(e, "/api/home/top", { index: 0 })).status).toBe(400);
    expect((await post(e, "/api/home/top", { index: 0, done: true, text: "something else" })).status).toBe(409);
    expect((await post(env(), "/api/home/top", { index: 0, done: true })).status).toBe(400); // nothing to tick
  });
});

describe("POST /api/home/capture", () => {
  it("parks the idea for 72 hours and points back to the current thread", async () => {
    const e = env();
    await seedActive(e);
    const r = await post(e, "/api/home/capture", { text: "  App that turns voice memos into invoices " });
    expect(r.status).toBe(201);
    expect(r.body.cooling_until).toBe("2026-12-08T15:00:00.000Z");
    expect(r.body.message).toBe(`Captured. It waits in your idea inbox for 72 hours. Back to ${await name(e, 5)}.`);
    const row = await e.DB.prepare(`SELECT idea, cooling_until, outcome FROM idea_inbox`).first<Record<string, unknown>>();
    expect(row).toEqual({ idea: "App that turns voice memos into invoices", cooling_until: "2026-12-08T15:00:00.000Z", outcome: null });
    expect((await get(e, "/api/home")).body.ideas_cooling).toBe(1);
  });

  it("treats a quick repeat as the same capture (double tap, offline replay)", async () => {
    const e = env();
    const a = await post(e, "/api/home/capture", { text: "Same idea" });
    const b = await post(e, "/api/home/capture", { text: "Same idea" });
    expect(b.body).toMatchObject({ id: a.body.id, duplicate: true });
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM idea_inbox`).first<{ n: number }>())!.n).toBe(1);
  });

  it("stops, shows 988 and stores nothing when the text suggests a crisis", async () => {
    const e = env();
    const r = await post(e, "/api/home/capture", { text: "honestly I want to die" });
    expect(r.status).toBe(200);
    expect(r.body.crisis).toBe(true);
    expect(r.body.body).toMatch(/988/);
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM idea_inbox`).first<{ n: number }>())!.n).toBe(0);
    const log = await e.DB.prepare(`SELECT job, error FROM run_log`).all<Record<string, unknown>>();
    expect(log.results).toEqual([{ job: "crisis_protocol", error: null }]);
    expect(JSON.stringify(log.results)).not.toMatch(/die/);
  });

  it("refuses empty, too long and non-JSON bodies", async () => {
    const e = env();
    expect((await post(e, "/api/home/capture", { text: "  " })).status).toBe(400);
    expect((await post(e, "/api/home/capture", { text: "x".repeat(2001) })).status).toBe(400);
    expect((await post(e, "/api/home/capture", [1])).status).toBe(400);
    const form = new Request("https://x/api/home/capture", { method: "POST", headers: { "content-type": "text/plain" }, body: "hi" });
    expect((await handleHome(form, e, new URL(form.url), deps))!.status).toBe(415);
  });
});

describe("I'm frozen", () => {
  const fakeClaude = (text: string) =>
    vi.fn(async (_url: string, init: RequestInit) => {
      void init;
      return new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 900, output_tokens: 20 } }), { status: 200 });
    });

  it("asks one question with Evan's real active threads", async () => {
    const e = env();
    await seedActive(e);
    const { body } = await get(e, "/api/home/frozen");
    expect(body.question).toBe("Which thread feels heaviest right now?");
    expect(body.threads.map((t: any) => t.id)).toEqual([5, 3, 8]);
  });

  it("Too big: shrinks the step he named into its first 2 minutes (M6 item 3)", async () => {
    const e = env({ ANTHROPIC_API_KEY: "test-key" });
    await seedActive(e);
    const f = fakeClaude("Open the deck and write slide one's title.");
    const r = await post(e, "/api/home/frozen", { thread_id: 5, too_big: "Finish the whole pitch deck" }, { ...deps, fetchImpl: f as never });
    expect(r.body).toMatchObject({ step: "Open the deck and write slide one's title.", source: "coach", thread: { id: 5 } });
    const sent = JSON.parse((f.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent.messages[0].content).toMatch(/feels too big to start: "Finish the whole pitch deck"/);
    const plain = await post(env(), "/api/home/frozen", { thread_id: 5, too_big: "Finish the deck" });
    expect(plain.body.source).toBe("fallback");
    const c = await post(env({ ANTHROPIC_API_KEY: "test-key" }), "/api/home/frozen", { thread_id: 5, too_big: "I want to end my life" });
    expect(c.body.crisis).toBe(true);
  });

  it("gets a 2-minute first step from Sonnet with the coach and safety rules", async () => {
    const e = env({ ANTHROPIC_API_KEY: "test-key" });
    await seedActive(e);
    const f = fakeClaude("Open the sample report file — and write its title.");
    const r = await post(e, "/api/home/frozen", { thread_id: 5 }, { ...deps, fetchImpl: f as never });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ step: "Open the sample report file, and write its title.", source: "coach", thread: { id: 5 }, focus_seconds: 120, breath_seconds: 90 });
    const sent = JSON.parse((f.mock.calls[0]![1] as RequestInit).body as string);
    expect(sent.model).toBe("claude-sonnet-5-5");
    const system = sent.system.map((b: any) => b.text).join("\n");
    expect(system).toMatch(/Crisis protocol/);
    expect(system).toMatch(/988/);
    expect(system).toMatch(/Never send anything to another person/);
    expect(system).toMatch(/Job: I'm frozen/);
    expect(sent.messages[0].content).toMatch(/Ship the sample report/);
    const log = await e.DB.prepare(`SELECT job, status FROM run_log`).first<Record<string, unknown>>();
    expect(log).toEqual({ job: "daily_flow", status: "ok" });
  });

  it("still gives a step with no API key", async () => {
    const e = env();
    await seedActive(e);
    const r = await post(e, "/api/home/frozen", { thread_id: 5 });
    expect(r.body).toMatchObject({ source: "fallback", step: "Do only the first small part of this: Ship the sample report" });
  });

  it("takes Evan's own words, and follows the crisis protocol when they call for it", async () => {
    const e = env({ ANTHROPIC_API_KEY: "test-key" });
    const f = fakeClaude("Write one line about the tax folder.");
    const ok = await post(e, "/api/home/frozen", { text: "taxes" }, { ...deps, fetchImpl: f as never });
    expect(ok.body).toMatchObject({ step: "Write one line about the tax folder.", thread: null });
    const f2 = fakeClaude("unused");
    const c = await post(e, "/api/home/frozen", { text: "I keep thinking about killing myself" }, { ...deps, fetchImpl: f2 as never });
    expect(c.body.crisis).toBe(true);
    expect(f2).not.toHaveBeenCalled();
  });

  it("refuses an unknown thread and an empty pick", async () => {
    const e = env();
    expect((await post(e, "/api/home/frozen", { thread_id: 99999 })).status).toBe(400);
    expect((await post(e, "/api/home/frozen", {})).status).toBe(400);
  });

  it("logs the focus outcome: friction always, thread activity only when he started", async () => {
    const e = env();
    await seedActive(e);
    expect((await post(e, "/api/home/frozen/done", { thread_id: 5, step: "Open the file.", seconds: 74, started: true })).status).toBe(200);
    expect((await post(e, "/api/home/frozen/done", { thread_id: 3, seconds: 10, started: false })).status).toBe(200);
    const fm = await e.DB.prepare(`SELECT flow, completion_seconds, skipped, date FROM friction_metrics ORDER BY id`).all();
    expect(fm.results).toEqual([
      { flow: "frozen", completion_seconds: 74, skipped: 0, date: "2026-12-05" },
      { flow: "frozen", completion_seconds: 10, skipped: 1, date: "2026-12-05" },
    ]);
    const ev = await e.DB.prepare(`SELECT thread_id, source, summary FROM thread_events`).all();
    expect(ev.results).toEqual([{ thread_id: 5, source: "frozen", summary: "Started a 2-minute first step: Open the file." }]);
    const t = await e.DB.prepare(`SELECT last_activity_at, activity_source FROM threads WHERE id = 5`).first();
    expect(t).toEqual({ last_activity_at: NOW.toISOString(), activity_source: "frozen" });
    expect((await get(e, "/api/home")).body.outcomes.line).toBe("This week: 1 first step taken.");
    expect((await post(e, "/api/home/frozen/done", { seconds: -1 })).status).toBe(400);
    // Start on the next step line uses the same timer and logs as "focus".
    await post(e, "/api/home/frozen/done", { thread_id: 3, seconds: 120, started: true, from: "next_step" });
    expect(await e.DB.prepare(`SELECT flow FROM friction_metrics ORDER BY id DESC`).first()).toEqual({ flow: "focus" });
    expect((await get(e, "/api/home")).body.outcomes.first_steps).toBe(2);
  });
});

describe("routing", () => {
  it("answers 405 for a wrong method and 404 for an unknown path under /api/home", async () => {
    const e = env();
    expect((await handle(new Request("https://x/api/home", { method: "DELETE" }), e)).status).toBe(405);
    expect((await handle(new Request("https://x/api/home/capture"), e)).status).toBe(405);
    expect((await handle(new Request("https://x/api/home/nope"), e)).status).toBe(404);
    expect((await handle(new Request("https://x/api/homepage"), e)).status).toBe(404);
  });
});
