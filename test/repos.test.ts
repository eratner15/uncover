import { describe, expect, it, vi } from "vitest";
import { filterOwners, listRepos, syncRepos, type GhRepo } from "../src/repos";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const repo = (full: string, extra: Partial<GhRepo> = {}): GhRepo => ({
  full_name: full,
  name: full.split("/")[1]!,
  owner: { login: full.split("/")[0]! },
  description: null,
  html_url: `https://github.com/${full}`,
  default_branch: "main",
  private: true,
  archived: false,
  fork: false,
  pushed_at: "2026-12-01T00:00:00Z",
  ...extra,
});

describe("GitHub repo sync", () => {
  it("pages with per_page and page until a short page", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => repo(`eratner15/r${i}`));
    const page2 = [repo("cafecito-ai/aria")];
    const f = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("page=1&") ? page1 : page2)));
    const all = await listRepos("t", f as never);
    expect(all).toHaveLength(101);
    expect(f).toHaveBeenCalledTimes(2);
    expect(String(f.mock.calls[1]![0])).toContain("per_page=100&page=2");
  });

  it("filters to the configured owners", () => {
    const r = filterOwners([repo("eratner15/a"), repo("someone/b"), repo("Cafecito-AI/c")], "eratner15, cafecito-ai");
    expect(r.map((x) => x.full_name)).toEqual(["eratner15/a", "Cafecito-AI/c"]);
  });

  it("upserts metadata and keeps the existing thread match", async () => {
    const db = makeD1();
    const env: Env = { DB: db, ENVIRONMENT: "local", GITHUB_TOKEN: "t", GITHUB_OWNERS: "eratner15,cafecito-ai" };
    const f = vi.fn(async () => new Response(JSON.stringify([repo("cafecito-ai/aria", { description: "Leasing line", archived: true }), repo("eratner15/brand-new")])));
    const r = await syncRepos(env, f as never, () => new Date("2026-12-05T07:17:00Z"));
    expect(r.synced).toBe(2);
    const aria = await db.prepare("SELECT r.*, t.slug FROM repos r JOIN threads t ON t.id = r.thread_id WHERE full_name='cafecito-ai/aria'").first<Record<string, unknown>>();
    expect(aria).toMatchObject({ slug: "aria", description: "Leasing line", is_archived: 1, match_confidence: "high" });
    const fresh = await db.prepare("SELECT thread_id FROM repos WHERE full_name='eratner15/brand-new'").first<Record<string, unknown>>();
    expect(fresh!.thread_id).toBeNull();
    const health = await db.prepare("SELECT status FROM connector_health WHERE connector='github'").first<{ status: string }>();
    expect(health!.status).toBe("ok");
  });

  it("marks the connector failing after two failures and logs each one", async () => {
    const db = makeD1();
    const env: Env = { DB: db, ENVIRONMENT: "local", GITHUB_TOKEN: "t" };
    const f = vi.fn(async () => new Response("no", { status: 502 }));
    await syncRepos(env, f as never);
    let h = await db.prepare("SELECT status FROM connector_health WHERE connector='github'").first<{ status: string }>();
    expect(h!.status).toBe("not_connected");
    await syncRepos(env, f as never);
    h = await db.prepare("SELECT status FROM connector_health WHERE connector='github'").first<{ status: string }>();
    expect(h!.status).toBe("failing");
    const errs = await db.prepare("SELECT COUNT(*) AS n FROM run_log WHERE job='repo_sync' AND status='error'").first<{ n: number }>();
    expect(errs!.n).toBe(2);
  });

  it("skips and logs when no token is set", async () => {
    const db = makeD1();
    expect(await syncRepos({ DB: db, ENVIRONMENT: "local" })).toEqual({ synced: 0 });
    const row = await db.prepare("SELECT status FROM run_log WHERE job='repo_sync'").first<{ status: string }>();
    expect(row!.status).toBe("skipped_config");
  });
});
