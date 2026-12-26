import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const local = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "25" });

describe("worker routes", () => {
  it("serves /health without auth", async () => {
    const r = await handle(new Request("https://x/health"), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(200);
  });

  it("returns 401 on /api in preview when Access is not configured", async () => {
    const r = await handle(new Request("https://x/api/threads"), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
  });

  it("lists 37 seeded threads in local dev", async () => {
    const r = await handle(new Request("https://x/api/threads"), local());
    const body = (await r.json()) as { threads: unknown[] };
    expect(body.threads).toHaveLength(37);
  });

  it("reports month-to-date cost and the 80% stop", async () => {
    const r = await handle(new Request("https://x/api/cost"), local());
    expect(await r.json()).toMatchObject({ month_to_date_usd: 0, cap_usd: 25, stop_at_usd: 20, remaining_usd: 25, stopped: false });
  });

  it("is read-only in Phase 1", async () => {
    const r = await handle(new Request("https://x/api/threads", { method: "POST" }), local());
    expect(r.status).toBe(405);
  });

  it("lists repos with their thread, and only unmatched ones with ?unmatched=1", async () => {
    const e = local();
    await e.DB.prepare(`INSERT INTO repos (full_name, owner, name, new_thread_hint) VALUES ('eratner15/pool-timer', 'eratner15', 'pool-timer', 'Pool timer')`).run();
    const all = (await (await handle(new Request("https://x/api/repos"), e)).json()) as { repos: Array<Record<string, unknown>> };
    expect(all.repos.find((r) => r.full_name === "cafecito-ai/aria")).toMatchObject({ thread_slug: "aria" });
    const un = (await (await handle(new Request("https://x/api/repos?unmatched=1"), e)).json()) as { repos: Array<Record<string, unknown>> };
    expect(un.repos).toEqual([expect.objectContaining({ full_name: "eratner15/pool-timer", new_thread_hint: "Pool timer", thread_slug: null })]);
  });

  it("lists tools and connectors", async () => {
    const t = (await (await handle(new Request("https://x/api/tools"), local())).json()) as { tools: unknown[] };
    expect(t.tools.length).toBeGreaterThanOrEqual(6);
    const c = (await (await handle(new Request("https://x/api/connectors"), local())).json()) as { connectors: unknown[] };
    expect(c.connectors).toHaveLength(6); // Alfredo channel retired 2026-12-05
  });
});

describe("a deploy without --env is not open (production readiness, 2026-12-11)", () => {
  it("wrangler.toml top-level ENVIRONMENT is not local, and local dev sets it on the command line", async () => {
    const { readFileSync } = await import("node:fs");
    const toml = readFileSync("wrangler.toml", "utf8");
    const top = toml.split(/^\[env\./m)[0]!;
    expect(top).not.toMatch(/^ENVIRONMENT\s*=\s*"local"/m);
    expect(readFileSync("scripts/dev-reset.sh", "utf8")).toMatch(/--var ENVIRONMENT:local/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts.dev).toMatch(/--var ENVIRONMENT:local/);
  });
});
