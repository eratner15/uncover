// M11 item 1: the weekly review as one HTML page (MASTER_PROMPT.md section 10.6.7).
import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { escapeHtml, numberLines, reviewReportHtml, WEEK_RE, type ReportInput, type ReportStats } from "../src/shared/reviewReport";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-04T22:00:00Z"); // Friday 5 PM in New York, week 2026-W49
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
async function get(e: Env, path: string, now = NOW) {
  const r = (await handleReview(new Request(`https://x${path}`), e, new URL(`https://x${path}`), { now: () => now, calendarFetch: async () => "" }))!;
  return { status: r.status, headers: r.headers, text: await r.text() };
}
async function post(e: Env, path: string, body: unknown, now = NOW) {
  const r = (await handleReview(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => now, calendarFetch: async () => "" }))!;
  return (await r.json()) as any;
}

const STATS: ReportStats = {
  week: "2026-W49",
  days: ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
  mornings: 3, evenings: 1, wins: ["Shipped <the> sample report & slept"],
  focus: { sessions: 2, minutes: 75, done: 1, moved: 1, stuck: 0, switched: 0 },
  transitions: { count: 2, avg_delta: 4, tags: [{ label: "One more thing", count: 2 }] },
  catches: null, resets: 0, calm: 1, calm_helps: null, mood_avg: null,
  allocation: { total: 75, line: "LCS got 80% against a target of 60%.", rows: [
    { domain: "LCS", minutes: 60, pct: 80, target: 60 }, { domain: "Cafecito", minutes: 15, pct: 20, target: 25 }, { domain: "Joy+Revenue", minutes: 0, pct: 0, target: 15 }] },
};
const INPUT: ReportInput = {
  stats: STATS,
  read: { observations: ["I think mornings helped."], experiment: { text: "I think one session before noon helps.", measure: "Days with a session before noon" }, notebook: "" },
  readSource: "coach",
  decisions: [{ thread: "Portico <script>", summary: "Decision: park", date: "2026-12-04" }],
  experiment: { text: "one session before noon helps.", started: true },
  northStars: ["Cafecito pays for itself"],
  closed: true,
};

describe("weekly review page (pure)", () => {
  it("escapes every string from the database", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
    const html = reviewReportHtml(INPUT);
    expect(html).not.toContain("<script>");
    expect(html).toContain("Portico &lt;script&gt;");
    expect(html).toContain("Shipped &lt;the&gt; sample report &amp; slept");
  });
  it("is one self-contained page with the week, split, wins, decisions, read and experiment", () => {
    const html = reviewReportHtml(INPUT);
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).not.toMatch(/<script|<link|src=|https?:\/\//i);
    for (const t of ["Week 49", "November 28, 2026 to December 4, 2026", "Week closed.", "What success looks like", "Cafecito pays for itself",
      "3 mornings launched.", "2 focus sessions, 75 minutes (1 done, 1 moved forward).", "2 switches logged, 4 min late on average.",
      "What slowed you most: One more thing (2 times).", "Time split", "80%", "Wins", "Decisions", "The coach&#39;s read",
      "Experiment running: one session before noon helps.", "sends this page nowhere"]) expect(html).toContain(t);
  });
  it("has no em dashes and no streak, points or badge words", () => {
    const html = reviewReportHtml(INPUT);
    expect(html).not.toContain("—");
    expect(html).not.toMatch(/streak|points|badge/i);
  });
  it("an empty week reads short, not as a list of zeros", () => {
    const empty: ReportStats = { ...STATS, mornings: 0, evenings: 0, wins: [], focus: { sessions: 0, minutes: 0, done: 0, moved: 0, stuck: 0, switched: 0 }, transitions: { count: 0, avg_delta: null, tags: [] }, calm: 0 };
    expect(numberLines(empty)).toEqual(["Nothing logged this week. That is information too, not a failure."]);
    const html = reviewReportHtml({ ...INPUT, stats: empty, read: null, decisions: [], experiment: null, northStars: [], closed: false });
    expect(html).toContain("No thread decisions this week.");
    expect(html).toContain("This week is still open.");
    expect(html).not.toContain("Wins</h2>");
  });
  it("accepts only ISO week labels", () => {
    expect(WEEK_RE.test("2026-W49")).toBe(true);
    for (const w of ["2026-49", "W49", "2026-W4", "2026-W49x", "../x"]) expect(WEEK_RE.test(w)).toBe(false);
  });
});

describe("GET /api/review/report", () => {
  it("serves the current week as HTML with a strict policy and no download by default", async () => {
    const e = env();
    const r = await get(e, "/api/review/report");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/html/);
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-disposition")).toBeNull();
    expect(r.text).toContain("Week 49");
    expect(r.text).toContain("This week is still open.");
  });
  it("download=1 makes it a file", async () => {
    const r = await get(env(), "/api/review/report?download=1");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="uncover-week-2026-W49.html"');
  });
  it("rejects a bad week and 404s a week with no saved review", async () => {
    const e = env();
    expect((await get(e, "/api/review/report?week=nope")).status).toBe(400);
    expect((await get(e, "/api/review/report?week=2026-W40")).status).toBe(404);
  });
  it("shows the week's decisions and, after close, the saved numbers and the experiment", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads WHERE domain != 'Self' AND status IN ('unknown','active','stalled') ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
    await e.DB.prepare(`UPDATE threads SET last_activity_at = '2026-10-01T00:00:00Z' WHERE id = ?`).bind(id).run();
    await post(e, "/api/review/triage", { thread_id: id, decision: "shrink", step: "Write the outline" });
    await post(e, "/api/review/read", {});
    const done = await post(e, "/api/review/done", { accept_experiment: true });
    expect(done.ok).toBe(true);
    const name = (await e.DB.prepare(`SELECT name FROM threads WHERE id = ?`).bind(id).first<{ name: string }>())!.name;
    // A week later the past week is read from what was saved at close.
    const later = new Date(NOW.getTime() + 7 * 86400000);
    const r = await get(e, "/api/review/report?week=2026-W49", later);
    expect(r.status).toBe(200);
    expect(r.text).toContain("Week closed.");
    expect(r.text).toContain("Write the outline");
    expect(r.text).toContain(escapeHtml(name));
    expect(r.text).toContain("A plain read from the numbers");
    expect(r.text).toContain("Experiment running:");
    // Read only: nothing new was written by the page.
    const n = (await e.DB.prepare(`SELECT COUNT(*) AS n FROM weekly_reviews`).first<{ n: number }>())!.n;
    await get(e, "/api/review/report?week=2026-W49", later);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM weekly_reviews`).first<{ n: number }>())!.n).toBe(n);
  });
});
