import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleIdeas } from "../src/ideas";
import {
  ACTIVE_CAP, ageLine, cleanParts, isCooling, needsOneOut, nextOpen, PASS_SCORE, promoteBlock, scoreTotal, verdict, verdictLine,
} from "../src/shared/ideas";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z");
const H = 3600000;
const env = (): Env => {
  const DB = makeD1();
  // Start with no threads (the seed has many), so the cap tests count exactly.
  void DB.prepare(`DELETE FROM threads`).run();
  void DB.prepare(`DELETE FROM sqlite_sequence WHERE name = 'threads'`).run();
  return { DB, ENVIRONMENT: "local" };
};
const call = (e: Env, path: string, body?: unknown, now = NOW) =>
  handleIdeas(
    body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    e, new URL(`https://x${path}`), { now: () => now },
  ).then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));

async function idea(e: Env, text: string, hoursAgo: number): Promise<number> {
  const at = new Date(NOW.getTime() - hoursAgo * H);
  const r = await e.DB.prepare(`INSERT INTO idea_inbox (idea, captured_at, cooling_until) VALUES (?, ?, ?)`)
    .bind(text, at.toISOString(), new Date(at.getTime() + 72 * H).toISOString()).run();
  return Number(r.meta.last_row_id);
}
async function threads(e: Env, n: number): Promise<void> {
  for (let i = 1; i <= n; i++) {
    await e.DB.prepare(`INSERT INTO threads (slug, name, domain, status) VALUES (?, ?, 'LCS', 'active')`).bind(`t-${i}`, `Thread ${i}`).run();
  }
}
const GOOD = { fit: 5, size: 2, energy: 4, overlap: 1 }; // 5 + 4 + 4 + 5 = 18

describe("idea rules", () => {
  it("scores 4 parts: small size and low overlap score high", () => {
    expect(scoreTotal(GOOD)).toBe(18);
    expect(scoreTotal({ fit: 1, size: 5, energy: 1, overlap: 5 })).toBe(4);
    expect(verdict(GOOD)).toBe("promote");
    expect(verdict({ fit: 2, size: 4, energy: 2, overlap: 2 })).toBe("park"); // 2 + 2 + 2 + 4 = 10
    expect(verdict({ ...GOOD, overlap: 4 })).toBe("merge");
    expect(verdictLine(GOOD)).toBe("Score 18 of 20. It passes. It can become a thread.");
    expect(verdictLine({ fit: 2, size: 4, energy: 2, overlap: 2 })).toContain(`needs ${PASS_SCORE}`);
    expect(verdictLine(GOOD)).not.toMatch(/[–—]/);
  });
  it("accepts only whole numbers 1 to 5 for each part", () => {
    expect(cleanParts(GOOD)).toEqual(GOOD);
    expect(cleanParts({ ...GOOD, fit: 0 })).toBeNull();
    expect(cleanParts({ ...GOOD, size: 2.5 })).toBeNull();
    expect(cleanParts({ fit: 3, size: 3, energy: 3 })).toBeNull();
    expect(cleanParts([1, 2, 3, 4])).toBeNull();
  });
  it("cools for 72 hours and says how long it has cooled", () => {
    const at = new Date(NOW.getTime() - 71 * H).toISOString();
    expect(isCooling(new Date(NOW.getTime() + H).toISOString(), NOW)).toBe(true);
    expect(isCooling(NOW.toISOString(), NOW)).toBe(false);
    expect(ageLine(at, NOW)).toBe("Cooled 2 days");
    expect(ageLine(new Date(NOW.getTime() - 5 * H).toISOString(), NOW)).toBe("Cooled 5 hours");
    expect(ageLine(NOW.toISOString(), NOW)).toBe("Captured now");
  });
  it("counts opens per week; the 3rd open in a week shows the mirror", () => {
    let s = nextOpen({ opens_week: null, week_opens: 0 }, "2026-W50");
    expect(s).toEqual({ opens_week: "2026-W50", week_opens: 1, mirror: false });
    s = nextOpen(s, "2026-W50");
    expect(s.mirror).toBe(false);
    s = nextOpen(s, "2026-W50");
    expect(s).toEqual({ opens_week: "2026-W50", week_opens: 3, mirror: true });
    expect(nextOpen(s, "2026-W51")).toEqual({ opens_week: "2026-W51", week_opens: 1, mirror: false });
  });
  it("one in, one out at the cap of 7; promotion needs cooling and a passing score", () => {
    expect(ACTIVE_CAP).toBe(7);
    expect(needsOneOut(6)).toBe(false);
    expect(needsOneOut(7)).toBe(true);
    const base = { cooling_until: new Date(NOW.getTime() - H).toISOString(), idea_lab_score: 18, score_parts: GOOD, outcome: null };
    expect(promoteBlock(base, NOW)).toBeNull();
    expect(promoteBlock({ ...base, outcome: "parked" }, NOW)).toBeNull();
    expect(promoteBlock({ ...base, outcome: "killed" }, NOW)).toBe("this idea is closed");
    expect(promoteBlock({ ...base, cooling_until: new Date(NOW.getTime() + H).toISOString() }, NOW)).toBe("the idea is still cooling");
    expect(promoteBlock({ ...base, idea_lab_score: null, score_parts: null }, NOW)).toBe("score the idea first");
    expect(promoteBlock({ ...base, idea_lab_score: 10 }, NOW)).toMatch(/must be 12/);
  });
});

describe("idea API", () => {
  it("lists open and parked ideas newest first, with cooling and counts", async () => {
    const e = env();
    const old = await idea(e, "Old idea", 100);
    const fresh = await idea(e, "Fresh idea", 2);
    const gone = await idea(e, "Killed idea", 50);
    await e.DB.prepare(`UPDATE idea_inbox SET outcome = 'killed' WHERE id = ?`).bind(gone).run();
    const r = await call(e, "/api/ideas");
    expect(r.status).toBe(200);
    expect(r.body.ideas.map((i: any) => i.id)).toEqual([fresh, old]);
    expect(r.body.ideas[0]).toMatchObject({ cooling: true, age: "Cooled 2 hours" });
    expect(r.body.ideas[1]).toMatchObject({ cooling: false });
    expect(r.body.counts).toEqual({ inbox: 2, ready: 1, parked: 0 });
    expect(r.body).toMatchObject({ cap: 7, active_threads: 0, open_threads: 0, one_out: false, seven: [], north_stars: [] });
  });

  it("counts opens per week and returns the mirror on the 3rd open", async () => {
    const e = env();
    const id = await idea(e, "Shiny thing", 100);
    expect((await call(e, `/api/ideas/${id}/open`, {})).body.mirror).toBe(false);
    expect((await call(e, `/api/ideas/${id}/open`, {})).body.mirror).toBe(false);
    const third = await call(e, `/api/ideas/${id}/open`, {});
    expect(third.body).toMatchObject({ mirror: true, week_opens: 3 });
    const nextWeek = await call(e, `/api/ideas/${id}/open`, {}, new Date(NOW.getTime() + 7 * 24 * H));
    expect(nextWeek.body).toMatchObject({ mirror: false, week_opens: 1 });
    const row = await e.DB.prepare(`SELECT open_count FROM idea_inbox WHERE id = ?`).bind(id).first<{ open_count: number }>();
    expect(row!.open_count).toBe(4);
  });

  it("refuses score and promotion while the idea cools; park and kill are one tap", async () => {
    const e = env();
    const id = await idea(e, "Too new", 10);
    expect((await call(e, `/api/ideas/${id}/score`, GOOD)).status).toBe(409);
    expect((await call(e, `/api/ideas/${id}/promote`, { name: "Too new", domain: "LCS" })).body.reason).toBe("the idea is still cooling");
    expect((await call(e, `/api/ideas/${id}/park`, {})).body).toMatchObject({ ok: true, outcome: "parked" });
    expect((await call(e, `/api/ideas/${id}/kill`, {})).body).toMatchObject({ ok: true, outcome: "killed" });
    expect((await call(e, `/api/ideas/${id}/park`, {})).status).toBe(409); // closed
    expect((await call(e, `/api/ideas/999/park`, {})).status).toBe(404);
  });

  it("stores the score total, and a low score cannot be promoted", async () => {
    const e = env();
    const id = await idea(e, "Meh idea", 100);
    expect((await call(e, `/api/ideas/${id}/score`, { fit: 9 })).status).toBe(400);
    const s = await call(e, `/api/ideas/${id}/score`, { fit: 2, size: 4, energy: 2, overlap: 2 });
    expect(s.body).toMatchObject({ verdict: "park" });
    const row = await e.DB.prepare(`SELECT idea_lab_score, score_parts FROM idea_inbox WHERE id = ?`).bind(id).first<any>();
    expect(row.idea_lab_score).toBe(10);
    expect(JSON.parse(row.score_parts)).toEqual({ fit: 2, size: 4, energy: 2, overlap: 2 });
    expect((await call(e, `/api/ideas/${id}/promote`, { name: "Meh", domain: "LCS" })).status).toBe(409);
  });

  it("promotes under the cap: a new active thread and outcome promoted", async () => {
    const e = env();
    await threads(e, 3);
    const id = await idea(e, "Portico demo video", 100);
    await call(e, `/api/ideas/${id}/score`, GOOD);
    expect((await call(e, `/api/ideas/${id}/promote`, { name: "Portico demo", domain: "Moon" })).status).toBe(400);
    const r = await call(e, `/api/ideas/${id}/promote`, { name: "Portico demo", domain: "Cafecito" });
    expect(r.body).toMatchObject({ ok: true, outcome: "promoted", out: null, active_threads: 4, open_threads: 4 });
    const t = await e.DB.prepare(`SELECT name, domain, status, description FROM threads WHERE id = ?`).bind(r.body.thread_id).first<any>();
    expect(t).toEqual({ name: "Portico demo", domain: "Cafecito", status: "active", description: "Portico demo video" });
    const i = await e.DB.prepare(`SELECT outcome, thread_id FROM idea_inbox WHERE id = ?`).bind(id).first<any>();
    expect(i).toEqual({ outcome: "promoted", thread_id: r.body.thread_id });
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM thread_events WHERE thread_id = ?`).bind(r.body.thread_id).first<any>()).n).toBe(1);
  });

  it("one in, one out at 7 open threads: refuses without one out, then closes it in the same step", async () => {
    const e = env();
    await threads(e, 7);
    const id = await idea(e, "New podcast", 100);
    await call(e, `/api/ideas/${id}/score`, GOOD);
    const no = await call(e, `/api/ideas/${id}/promote`, { name: "Podcast", domain: "Joy+Revenue" });
    expect(no.status).toBe(409);
    expect(no.body).toMatchObject({ error: "one_out", active_threads: 7, cap: 7 });
    expect((await call(e, `/api/ideas/${id}/promote`, { name: "Podcast", domain: "Joy+Revenue", out: { thread_id: 1, decision: "nap" } })).status).toBe(409);
    const ok = await call(e, `/api/ideas/${id}/promote`, { name: "Podcast", domain: "Joy+Revenue", out: { thread_id: 2, decision: "park" } });
    expect(ok.body).toMatchObject({ ok: true, out: "Thread 2", active_threads: 7, open_threads: 7 });
    const out = await e.DB.prepare(`SELECT status, decision_due_at FROM threads WHERE id = 2`).first<any>();
    expect(out.status).toBe("parked");
    expect(out.decision_due_at).toBe(new Date(NOW.getTime() + 30 * 24 * H).toISOString());
  });

  it("Needs Evan M: only the active 7 counts, not every open thread", async () => {
    const e = env();
    await threads(e, 9);
    // He accepted 5 threads as his active 7 on Your Map. Threads 6 to 9 are open but not in the 7.
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES (?, 'accept', ?)`).bind(JSON.stringify([3, 1, 2, 4, 5]), NOW.toISOString()).run();
    const list = await call(e, "/api/ideas");
    expect(list.body).toMatchObject({ active_threads: 5, open_threads: 9, one_out: false });
    expect(list.body.seven.map((t: any) => t.id)).toEqual([3, 1, 2, 4, 5]);
    const id = await idea(e, "Golf swing app", 100);
    await call(e, `/api/ideas/${id}/score`, GOOD);
    const r = await call(e, `/api/ideas/${id}/promote`, { name: "Golf app", domain: "Joy+Revenue" });
    expect(r.body).toMatchObject({ ok: true, out: null, active_threads: 6, open_threads: 10 });
    // The new thread joins the 7 at the end, and the 7 stays accepted.
    const m = await e.DB.prepare(`SELECT thread_ids, change, accepted_at FROM map_seven ORDER BY id DESC LIMIT 1`).first<any>();
    expect(JSON.parse(m.thread_ids)).toEqual([3, 1, 2, 4, 5, r.body.thread_id]);
    expect(m).toMatchObject({ change: "add", accepted_at: NOW.toISOString() });
  });

  it("Needs Evan M: at a full 7, the thread out must be one of the 7, and the new thread takes its place", async () => {
    const e = env();
    await threads(e, 9);
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES (?, 'accept', ?)`).bind(JSON.stringify([7, 6, 5, 4, 3, 2, 1]), NOW.toISOString()).run();
    const id = await idea(e, "New newsletter", 100);
    await call(e, `/api/ideas/${id}/score`, GOOD);
    expect((await call(e, "/api/ideas")).body).toMatchObject({ active_threads: 7, open_threads: 9, one_out: true });
    const outside = await call(e, `/api/ideas/${id}/promote`, { name: "Newsletter", domain: "LCS", out: { thread_id: 9, decision: "park" } });
    expect(outside).toMatchObject({ status: 400, body: { reason: "pick a thread from your active 7" } });
    expect((await e.DB.prepare(`SELECT status FROM threads WHERE id = 9`).first<any>()).status).toBe("active");
    const ok = await call(e, `/api/ideas/${id}/promote`, { name: "Newsletter", domain: "LCS", out: { thread_id: 5, decision: "kill" } });
    expect(ok.body).toMatchObject({ ok: true, out: "Thread 5", active_threads: 7 });
    const m = await e.DB.prepare(`SELECT thread_ids, change, accepted_at FROM map_seven ORDER BY id DESC LIMIT 1`).first<any>();
    expect(JSON.parse(m.thread_ids)).toEqual([7, 6, ok.body.thread_id, 4, 3, 2, 1]);
    expect(m).toMatchObject({ change: "swap", accepted_at: NOW.toISOString() });
  });

  it("finish and kill also make room", async () => {
    const e = env();
    await threads(e, 7);
    for (const [d, status] of [["finish", "done"], ["kill", "killed"]] as const) {
      const id = await idea(e, `Idea ${d}`, 100);
      await call(e, `/api/ideas/${id}/score`, GOOD);
      const tid = d === "finish" ? 3 : 4;
      expect((await call(e, `/api/ideas/${id}/promote`, { name: `Idea ${d}`, domain: "LCS", out: { thread_id: tid, decision: d } })).body.ok).toBe(true);
      expect((await e.DB.prepare(`SELECT status FROM threads WHERE id = ?`).bind(tid).first<any>()).status).toBe(status);
    }
  });

  it("merges into an open thread as a thread event, with no new thread", async () => {
    const e = env();
    await threads(e, 2);
    const id = await idea(e, "Add charts to the research page", 100);
    await call(e, `/api/ideas/${id}/score`, { ...GOOD, overlap: 5 });
    expect((await call(e, `/api/ideas/${id}/merge`, { thread_id: 99 })).status).toBe(400);
    const r = await call(e, `/api/ideas/${id}/merge`, { thread_id: 1 });
    expect(r.body).toMatchObject({ ok: true, outcome: "merged", thread_name: "Thread 1" });
    const ev = await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = 1`).first<any>();
    expect(ev.summary).toBe("Idea added from the inbox: Add charts to the research page");
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM threads`).first<any>()).n).toBe(2);
  });

  it("a thread name with crisis words stops: care message, no thread, only the fact is logged", async () => {
    const e = env();
    const id = await idea(e, "Something", 100);
    await call(e, `/api/ideas/${id}/score`, GOOD);
    const r = await call(e, `/api/ideas/${id}/promote`, { name: "I want to kill myself", domain: "LCS" });
    expect(r.body.crisis).toBeTruthy();
    expect((await e.DB.prepare(`SELECT COUNT(*) n FROM threads`).first<any>()).n).toBe(0);
    const log = await e.DB.prepare(`SELECT * FROM run_log WHERE job = 'crisis_protocol'`).all<any>();
    expect(log.results.length).toBe(1);
    expect(JSON.stringify(log.results)).not.toContain("myself");
  });

  it("keeps old rows through the migration and accepts the new outcomes", async () => {
    const e = env();
    const id = await idea(e, "x", 1);
    for (const o of ["promoted", "merged", "parked", "killed", "dropped"]) {
      await e.DB.prepare(`UPDATE idea_inbox SET outcome = ? WHERE id = ?`).bind(o, id).run();
    }
    await expect(e.DB.prepare(`UPDATE idea_inbox SET outcome = 'maybe' WHERE id = ?`).bind(id).run()).rejects.toThrow();
  });
});
