// App health (production readiness, 2026-12-11): silent failures become visible.
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { handle } from "../src/index";
import { runCronJob } from "../src/runlog";
import { EVENING_CRON } from "../src/push/evening";
import { CRON_JOBS, summarizeJobs } from "../src/shared/health";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z");

/** A D1 that fails every query whose SQL matches `breaks`. run_log still works, like a real outage of one table. */
function breakingDb(breaks: RegExp): D1Database & { raw: unknown } {
  const real = makeD1();
  const failing = { bind: () => failing, first: () => Promise.reject(new Error("D1_ERROR: no such table: secret_value_x")), all: () => Promise.reject(new Error("D1_ERROR")), run: () => Promise.reject(new Error("D1_ERROR")) };
  return new Proxy(real, {
    get(target, prop, recv) {
      if (prop === "prepare") return (sql: string) => (breaks.test(sql) ? failing : target.prepare(sql));
      return Reflect.get(target, prop, recv);
    },
  }) as D1Database & { raw: unknown };
}

const runLog = (db: D1Database, job: string) =>
  db.prepare(`SELECT job, status, error FROM run_log WHERE job = ? ORDER BY id`).bind(job).all<{ job: string; status: string; error: string | null }>().then((r) => r.results);

afterEach(() => vi.restoreAllMocks());

describe("summarizeJobs", () => {
  it("says all jobs ran when nothing failed", () => {
    const s = summarizeJobs([{ job: "repo_sync", last_ok_at: "2026-12-11T07:17:00Z" }], [], NOW);
    expect(s.ok).toBe(true);
    expect(s.lines).toEqual(["All jobs ran."]);
    expect(s.jobs.map((j) => j.job)).toEqual(CRON_JOBS.map((j) => j.job));
    expect(s.jobs[0]).toMatchObject({ job: "repo_sync", last_ok_at: "2026-12-11T07:17:00Z", errors_24h: 0 });
    expect(s.request_errors_24h).toBe(0);
  });

  it("names each failing job, how often, and when it last worked", () => {
    const s = summarizeJobs(
      [{ job: "evening_push", last_ok_at: "2026-12-10T02:00:00Z" }],
      [{ job: "evening_push", errors: 3 }, { job: "repo_sync", errors: 1 }],
      NOW,
    );
    expect(s.ok).toBe(false);
    expect(s.lines).toEqual(["Repo sync failed 1 time today. Last worked never.", "Evening ping failed 3 times today. Last worked yesterday."]);
  });

  it("counts request errors and ignores jobs that are not cron jobs", () => {
    const s = summarizeJobs([], [{ job: "request_error", errors: 2 }, { job: "coach_chat", errors: 9 }], NOW);
    expect(s.request_errors_24h).toBe(2);
    expect(s.lines).toEqual(["The app had a server error 2 times today."]);
    expect(s.jobs.every((j) => j.errors_24h === 0)).toBe(true);
  });

  it("uses no em dashes", () => {
    const s = summarizeJobs([], CRON_JOBS.map((j) => ({ job: j.job, errors: 1 })).concat({ job: "request_error", errors: 1 }), NOW);
    for (const l of s.lines) expect(l).not.toMatch(/—/);
  });
});

describe("top-level request catch", () => {
  it("a route that throws returns a plain 500 and writes a request_error row with no user text", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const env: Env = { DB: breakingDb(/FROM threads/), ENVIRONMENT: "local" };
    const r = await handle(new Request("https://x/api/threads?q=private-words"), env);
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "server_error" });
    const rows = await runLog(env.DB, "request_error");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "error", error: "Error at GET /api/threads" });
    const logged = err.mock.calls.flat().join(" ");
    expect(logged).toContain("request_error");
    expect(logged).not.toContain("private-words");
    expect(logged).not.toContain("secret_value_x");
  });

  it("still answers 500 when run_log itself cannot be written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await handle(new Request("https://x/api/threads"), { DB: breakingDb(/./), ENVIRONMENT: "local" });
    expect(r.status).toBe(500);
  });
});

describe("cron failures write run_log", () => {
  it("runCronJob logs an error row and does not throw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const db = makeD1();
    await expect(runCronJob(db, "repo_sync", async () => { throw new TypeError("boom"); })).resolves.toBeUndefined();
    expect(await runLog(db, "repo_sync")).toEqual([{ job: "repo_sync", status: "error", error: "TypeError: boom" }]);
  });

  it("runCronJob writes nothing extra when the job works", async () => {
    const db = makeD1();
    await runCronJob(db, "repo_sync", async () => "fine");
    expect(await runLog(db, "repo_sync")).toEqual([]);
  });

  it("a failing evening push in scheduled() shows up as an error row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const env: Env = { DB: breakingDb(/^(?![\s\S]*run_log)/), ENVIRONMENT: "local", VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y" };
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    await worker.scheduled!({ cron: EVENING_CRON, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await expect(Promise.all(waits)).resolves.toBeDefined();
    expect(await runLog(env.DB, "evening_push")).toEqual([expect.objectContaining({ status: "error" })]);
  });
});

describe("GET /api/health/jobs", () => {
  it("needs sign-in", async () => {
    const r = await handle(new Request("https://x/api/health/jobs"), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
  });

  it("reports last ok and 24-hour error counts from run_log", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    const ins = (job: string, status: string, at: string) =>
      env.DB.prepare(`INSERT INTO run_log (job, status, started_at) VALUES (?, ?, ?)`).bind(job, status, at).run();
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    const lastOk = hoursAgo(30);
    await ins("repo_sync", "ok", lastOk);
    await ins("repo_sync", "error", hoursAgo(2));
    await ins("repo_sync", "error", hoursAgo(1));
    await ins("repo_sync", "error", hoursAgo(40)); // older than 24 hours: not counted
    await ins("stall_detect", "ok", hoursAgo(1));
    await ins("request_error", "error", hoursAgo(3));
    const r = await handle(new Request("https://x/api/health/jobs"), env);
    expect(r.status).toBe(200);
    const body = (await r.json()) as ReturnType<typeof summarizeJobs>;
    expect(body.ok).toBe(false);
    expect(body.jobs.find((j) => j.job === "repo_sync")).toMatchObject({ errors_24h: 2, last_ok_at: lastOk });
    expect(body.request_errors_24h).toBe(1);
    expect(body.lines[0]).toBe("Repo sync failed 2 times today. Last worked yesterday.");
    expect(body.lines).toContain("The app had a server error 1 time today.");
  });

  it("says all jobs ran on a clean log", async () => {
    const body = (await (await handle(new Request("https://x/api/health/jobs"), { DB: makeD1(), ENVIRONMENT: "local" })).json()) as { lines: string[] };
    expect(body.lines).toEqual(["All jobs ran."]);
  });
});
