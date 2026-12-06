import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { syncRepoActivity } from "../src/repoActivity";
import { commitEvent, commitLine, sinceFor, statusSummary } from "../src/shared/github";
import { handleRestart } from "../src/restart";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T07:00:00Z");

describe("GitHub helpers", () => {
  it("keeps one plain commit line and drops crisis text", () => {
    expect(commitLine("Add voice layer\n\nlong body")).toBe("Add voice layer");
    expect(commitLine("a  —  b")).toBe("a, b");
    expect(commitLine("x".repeat(200))!.length).toBe(120);
    expect(commitLine("")).toBeNull();
    expect(commitLine("I want to kill myself")).toBeNull();
  });
  it("writes the event, count only for LCS", () => {
    expect(commitEvent(3, "main", "Add voice layer", false)).toBe("3 commits on main. Latest: Add voice layer");
    expect(commitEvent(1, "main", "Add voice layer", true)).toBe("1 commit on main.");
    expect(commitEvent(2, "dev", null, false)).toBe("2 commits on dev.");
  });
  it("summarizes a STATUS.md in plain words", () => {
    const md = `---\ntitle: x\n---\n# STATUS\n<!-- note -->\n\nLast updated: 2026-12-01 (**voice** works)\n\n## Next\n- [ ] Next: ship [the demo](https://x.y) to Ana\n| a | b |\n`;
    expect(statusSummary(md)).toBe("Last updated: 2026-12-01 (voice works) Next: ship the demo to Ana");
    expect(statusSummary("# Title\n\nFirst line here.\nSecond line.\nThird.")).toBe("First line here. Second line.");
    expect(statusSummary("# Only a heading\n")).toBeNull();
    expect(statusSummary(`Status: ${"y".repeat(400)}`)!.length).toBe(280);
  });
  it("first look goes back 30 days, then from the last check", () => {
    expect(sinceFor(null, NOW)).toBe("2026-11-06T07:00:00.000Z");
    expect(sinceFor("2026-12-01T00:00:00Z", NOW)).toBe("2026-12-01T00:00:00Z");
  });
});

type Call = { url: string; accept: string | null };
function fakeGitHub(opts: { commits?: Record<string, unknown[]>; status?: Record<string, string>; fail?: number } = {}) {
  const calls: Call[] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, accept: new Headers(init?.headers).get("accept") });
    if (opts.fail) return new Response("no", { status: opts.fail });
    const m = /repos\/([^/]+\/[^/]+)\/(commits|contents\/STATUS\.md)/.exec(url)!;
    if (m[2] === "commits") return Response.json(opts.commits?.[m[1]!] ?? []);
    const md = opts.status?.[m[1]!];
    return md === undefined ? new Response("", { status: 404 }) : new Response(md);
  };
  return { f: f as typeof fetch, calls };
}
const commit = (sha: string, msg: string, date: string) => ({ sha, commit: { message: msg, committer: { date } } });

describe("syncRepoActivity", () => {
  const setup = async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local", GITHUB_TOKEN: "ghp_test" };
    const ids = async (slug: string) => (await env.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;
    const portico = await ids("portico");
    const levy = await ids("levy");
    await env.DB.prepare(`UPDATE threads SET status = 'active', last_activity_at = '2026-11-01T00:00:00Z' WHERE id IN (?, ?)`).bind(portico, levy).run();
    await env.DB.prepare(`DELETE FROM repos WHERE full_name != 'eratner15/levy'`).run();
    await env.DB.prepare(`INSERT INTO repos (full_name, owner, name, html_url, default_branch, pushed_at, thread_id) VALUES ('eratner15/portico', 'eratner15', 'portico', 'https://github.com/eratner15/portico', 'main', '2026-12-05T20:00:00Z', ?)`).bind(portico).run();
    await env.DB.prepare(`UPDATE repos SET default_branch = 'main', pushed_at = '2026-12-05T21:00:00Z' WHERE full_name = 'eratner15/levy'`).run();
    return { env, portico, levy };
  };

  it("skips cleanly without a token", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    expect(await syncRepoActivity(env)).toEqual({ repos: 0, events: 0, statuses: 0 });
    const r = await env.DB.prepare(`SELECT status FROM run_log WHERE job = 'repo_activity'`).first<{ status: string }>();
    expect(r!.status).toBe("skipped_config");
  });

  it("logs commits as activity, fills the kit from STATUS.md, and keeps LCS to a count", async () => {
    const { env, portico, levy } = await setup();
    const { f, calls } = fakeGitHub({
      commits: {
        "eratner15/portico": [commit("c2", "Ship sample report\n\nbody", "2026-12-05T19:00:00Z"), commit("c1", "Start", "2026-12-04T10:00:00Z")],
        "eratner15/levy": [commit("l1", "Client ACME notes import", "2026-12-05T21:00:00Z")],
      },
      status: { "eratner15/portico": "# STATUS\nLast updated: 2026-12-05. Sample report done.\nNext: send it to one RIA.", "eratner15/levy": "Client names here" },
    });
    expect(await syncRepoActivity(env, f, () => NOW)).toEqual({ repos: 2, events: 2, statuses: 1 });
    const ev = await env.DB.prepare(`SELECT thread_id, summary, occurred_at FROM thread_events WHERE source = 'github' ORDER BY thread_id`).all<any>();
    const byThread = Object.fromEntries(ev.results.map((e) => [e.thread_id, e]));
    expect(byThread[portico]).toMatchObject({ summary: "2 commits on main. Latest: Ship sample report", occurred_at: "2026-12-05T19:00:00Z" });
    expect(byThread[levy].summary).toBe("1 commit on main.");
    expect(calls.some((c) => c.url.includes("eratner15/levy/contents"))).toBe(false);
    expect(calls.find((c) => c.url.includes("contents"))!.accept).toBe("application/vnd.github.raw");
    expect(calls.find((c) => c.url.includes("portico/commits"))!.url).toContain("since=2026-11-06T07%3A00%3A00.000Z");
    const t = await env.DB.prepare(`SELECT last_activity_at, activity_source FROM threads WHERE id = ?`).bind(portico).first<any>();
    expect(t).toEqual({ last_activity_at: "2026-12-05T19:00:00Z", activity_source: "github" });
    const kit = await env.DB.prepare(`SELECT repo_url, status_note, status_source FROM restart_kits WHERE thread_id = ?`).bind(portico).first<any>();
    expect(kit).toEqual({ repo_url: "https://github.com/eratner15/portico", status_note: "Last updated: 2026-12-05. Sample report done. Next: send it to one RIA.", status_source: "github" });
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM restart_kits WHERE thread_id = ?`).bind(levy).first("n")).toBe(0);
    expect(await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'github'`).first("status")).toBe("ok");

    // Second run: nothing pushed since the check, so no calls and no new events.
    calls.length = 0;
    expect(await syncRepoActivity(env, f, () => new Date(NOW.getTime() + 3600000))).toEqual({ repos: 0, events: 0, statuses: 0 });
    expect(calls).toHaveLength(0);

    // A new push: the last seen commit is not counted again.
    await env.DB.prepare(`UPDATE repos SET pushed_at = '2026-12-06T09:00:00Z' WHERE full_name = 'eratner15/portico'`).run();
    const g = fakeGitHub({ commits: { "eratner15/portico": [commit("c3", "Fix footer", "2026-12-06T08:59:00Z"), commit("c2", "Ship sample report", "2026-12-05T19:00:00Z")] } });
    await syncRepoActivity(env, g.f, () => new Date("2026-12-06T10:00:00Z"));
    const last = await env.DB.prepare(`SELECT summary FROM thread_events WHERE source = 'github' AND thread_id = ? ORDER BY id DESC LIMIT 1`).bind(portico).first("summary");
    expect(last).toBe("1 commit on main. Latest: Fix footer");
    expect(g.calls[0]!.url).toContain("since=2026-12-06T07%3A00%3A00.000Z");
  });

  it("never overwrites a status Evan typed, and his edit takes over from GitHub", async () => {
    const { env, portico } = await setup();
    const save = (status_note: string) => handleRestart(new Request(`https://x/api/restart/${portico}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo_url: "https://github.com/eratner15/portico", status_note }) }), env, new URL(`https://x/api/restart/${portico}`), { now: () => NOW });
    await save("My own words.");
    const { f } = fakeGitHub({ status: { "eratner15/portico": "Status: from GitHub" } });
    await syncRepoActivity(env, f, () => NOW);
    let kit = await env.DB.prepare(`SELECT status_note, status_source FROM restart_kits WHERE thread_id = ?`).bind(portico).first<any>();
    expect(kit).toEqual({ status_note: "My own words.", status_source: "evan" });
    // Clear his note: the next GitHub read fills it again.
    await save("");
    await env.DB.prepare(`UPDATE repos SET activity_checked_at = NULL`).run();
    await syncRepoActivity(env, f, () => NOW);
    kit = await env.DB.prepare(`SELECT status_note, status_source FROM restart_kits WHERE thread_id = ?`).bind(portico).first<any>();
    expect(kit).toEqual({ status_note: "Status: from GitHub", status_source: "github" });
    // Saving the form again with the same GitHub line keeps it a GitHub line.
    await save("Status: from GitHub");
    kit = await env.DB.prepare(`SELECT status_source FROM restart_kits WHERE thread_id = ?`).bind(portico).first<any>();
    expect(kit.status_source).toBe("github");
    const r = await handleRestart(new Request(`https://x/api/restart/${portico}`), env, new URL(`https://x/api/restart/${portico}`), { now: () => NOW });
    expect(((await r!.json()) as any).status_source).toBe("github");
  });

  it("stops on a rate limit and marks the connector after 2 failed runs", async () => {
    const { env } = await setup();
    const { f, calls } = fakeGitHub({ fail: 403 });
    await syncRepoActivity(env, f, () => NOW);
    expect(calls).toHaveLength(1);
    expect(await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'github'`).first("status")).not.toBe("failing");
    await syncRepoActivity(env, f, () => NOW);
    expect(await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'github'`).first("status")).toBe("failing");
    expect(await env.DB.prepare(`SELECT status FROM run_log WHERE job = 'repo_activity' ORDER BY id DESC LIMIT 1`).first("status")).toBe("error");
  });
});
