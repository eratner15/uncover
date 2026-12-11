import { describe, expect, it, vi } from "vitest";
import { BudgetExceededError, BudgetNotSetError, buildSystem, callClaude, ConfigError, costFor, noEmDash } from "../src/llm";
import { ROUTES } from "../src/config/models";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-05T10:00:00.000Z");

function env(overrides: Partial<Env> = {}): Env {
  return { DB: makeD1(), ENVIRONMENT: "local", ANTHROPIC_API_KEY: "test-key", MONTHLY_BUDGET_USD: "25", ...overrides };
}

function okFetch(usage: Record<string, unknown>, text = "One step: open the doc.") {
  return vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "thinking", thinking: "..." }, { type: "text", text }], usage }), { status: 200 }));
}

async function runLog(e: Env) {
  return (await e.DB.prepare("SELECT * FROM run_log ORDER BY id").all<Record<string, unknown>>()).results;
}

describe("model routing", () => {
  it("routes jobs per MASTER_PROMPT.md section 5", () => {
    expect(ROUTES.transcript_parse).toMatchObject({ model: "claude-haiku-5-5", effort: "low" });
    expect(ROUTES.daily_flow).toMatchObject({ model: "claude-sonnet-5-5", effort: "medium" });
    expect(ROUTES.weekly_review).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
    expect(ROUTES.map_synthesis).toMatchObject({ model: "claude-opus-5-5", effort: "max" });
    expect(ROUTES.monthly_retro).toMatchObject({ model: "claude-opus-5-5", effort: "max" });
  });
});

describe("costFor", () => {
  it("prices Opus input, output, cache write and cache read", () => {
    const c = costFor("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 });
    expect(c).toBeCloseTo(4 + 20 + 5 + 0.2, 6);
  });

  it("uses the 1h cache write price when reported", () => {
    const c = costFor("claude-sonnet-5-5", { cache_creation_input_tokens: 1_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000, ephemeral_5m_input_tokens: 0 } });
    expect(c).toBeCloseTo(4, 6);
  });

  it("switches Haiku to the long-prompt tier above 100k prompt tokens, counting cache reads", () => {
    const short = costFor("claude-haiku-5-5", { input_tokens: 50_000, output_tokens: 1000 });
    expect(short).toBeCloseTo((50_000 * 0.1 + 1000 * 0.5) / 1e6, 9);
    const long = costFor("claude-haiku-5-5", { input_tokens: 10_000, cache_read_input_tokens: 95_000, output_tokens: 1000 });
    expect(long).toBeCloseTo((10_000 * 0.5 + 95_000 * 0.05 + 1000 * 2.5) / 1e6, 9);
  });

  it("halves input and output for batch", () => {
    expect(costFor("claude-opus-5-5", { input_tokens: 1e6, output_tokens: 1e6 }, { batch: true })).toBeCloseTo(12, 6);
  });
});

describe("buildSystem", () => {
  it("puts the coach rules with the crisis protocol first on coaching jobs", () => {
    const blocks = buildSystem("daily_flow", "Morning launch.");
    expect(String(blocks[0]!.text)).toContain("988");
    expect(String(blocks[0]!.text)).toContain("Never diagnose");
    expect(String(blocks[0]!.text)).toContain("Draft only");
    expect(blocks.at(-1)!.cache_control).toEqual({ type: "ephemeral" });
    expect(blocks[0]!.cache_control).toBeUndefined();
  });

  it("does not add the coach prompt to parsing jobs", () => {
    const blocks = buildSystem("transcript_parse", "Parse into rose, thorn, bud.");
    expect(blocks).toHaveLength(1);
    expect(String(blocks[0]!.text)).not.toContain("988");
  });

  it("caches the context pack as the last block", () => {
    const blocks = buildSystem("weekly_review", "Run the weekly review.", "Context pack: ...");
    expect(blocks).toHaveLength(3);
    expect(blocks[2]!.cache_control).toEqual({ type: "ephemeral" });
  });
});

describe("callClaude", () => {
  it("sends model, effort and cached system, then logs tokens and cost", async () => {
    const e = env();
    const f = okFetch({ input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0 });
    const r = await callClaude(e, { job: "daily_flow", system: "Morning launch.", messages: [{ role: "user", content: "hi" }], fetchImpl: f as never, now: () => NOW });
    expect(r.text).toBe("One step: open the doc.");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.output_config).toEqual({ effort: "medium" });
    expect((init.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
    const log = await runLog(e);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ job: "daily_flow", model: "claude-sonnet-5-5", effort: "medium", status: "ok", input_tokens: 1000, output_tokens: 200, cache_write_tokens: 3000, tokens: 4200 });
    expect(log[0]!.cost_usd as number).toBeCloseTo((1000 * 2 + 200 * 10 + 3000 * 2.5) / 1e6, 9);
  });

  it("logs and throws on API errors", async () => {
    const e = env();
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 529 }));
    await expect(callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never, now: () => NOW })).rejects.toThrow(/529/);
    expect((await runLog(e))[0]).toMatchObject({ status: "error", job: "classify" });
  });

  it("refuses without an API key and logs skipped_config", async () => {
    const e = env({ ANTHROPIC_API_KEY: undefined });
    await expect(callClaude(e, { job: "classify", messages: [] })).rejects.toBeInstanceOf(ConfigError);
    expect((await runLog(e))[0]).toMatchObject({ status: "skipped_config" });
  });

  it("stops at 80% of the monthly cap", async () => {
    const e = env({ MONTHLY_BUDGET_USD: "10" });
    await e.DB.prepare("INSERT INTO run_log (job, cost_usd, status, started_at) VALUES ('x', 7.99, 'ok', '2026-12-02T00:00:00Z')").run();
    const f = okFetch({ input_tokens: 1, output_tokens: 1 });
    await callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never, now: () => NOW });
    await e.DB.prepare("INSERT INTO run_log (job, cost_usd, status, started_at) VALUES ('x', 0.02, 'ok', '2026-12-03T00:00:00Z')").run();
    await expect(callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never, now: () => NOW })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(f).toHaveBeenCalledTimes(1);
    const last = (await runLog(e)).at(-1)!;
    expect(last.status).toBe("skipped_budget");
  });

  it("ignores spend from earlier months", async () => {
    const e = env({ MONTHLY_BUDGET_USD: "10" });
    await e.DB.prepare("INSERT INTO run_log (job, cost_usd, status, started_at) VALUES ('x', 50, 'ok', '2026-11-30T23:59:59Z')").run();
    const f = okFetch({ input_tokens: 1, output_tokens: 1 });
    await expect(callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never, now: () => NOW })).resolves.toBeTruthy();
  });
});

describe("budget fails closed outside local dev", () => {
  const ask = (e: Env, f: ReturnType<typeof okFetch>) =>
    callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never, now: () => NOW });

  for (const environment of ["unscoped", "preview", "production", ""]) {
    for (const budget of [undefined, "", "0", "-5", "abc", "NaN"]) {
      it(`refuses with ENVIRONMENT=${JSON.stringify(environment)} and MONTHLY_BUDGET_USD=${JSON.stringify(budget)}`, async () => {
        const e = env({ ENVIRONMENT: environment, MONTHLY_BUDGET_USD: budget });
        const f = okFetch({ input_tokens: 1, output_tokens: 1 });
        const err = await ask(e, f).catch((x: unknown) => x);
        expect(err).toBeInstanceOf(BudgetNotSetError);
        // Callers catch BudgetExceededError and show their plain fallback.
        expect(err).toBeInstanceOf(BudgetExceededError);
        expect(String((err as Error).message)).toContain("MONTHLY_BUDGET_USD");
        expect(f).not.toHaveBeenCalled();
        const log = await runLog(e);
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({ job: "classify", status: "skipped_budget", cost_usd: 0 });
        expect(String(log[0]!.error)).toContain("MONTHLY_BUDGET_USD");
      });
    }
  }

  it("still runs in preview with a valid cap", async () => {
    const e = env({ ENVIRONMENT: "preview", MONTHLY_BUDGET_USD: "50" });
    const f = okFetch({ input_tokens: 1, output_tokens: 1 });
    await expect(ask(e, f)).resolves.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("keeps local dev as before: no cap means no stop", async () => {
    for (const budget of [undefined, "", "abc"]) {
      const e = env({ ENVIRONMENT: "local", MONTHLY_BUDGET_USD: budget });
      await e.DB.prepare("INSERT INTO run_log (job, cost_usd, status, started_at) VALUES ('x', 999, 'ok', '2026-12-02T00:00:00Z')").run();
      const f = okFetch({ input_tokens: 1, output_tokens: 1 });
      await expect(ask(e, f)).resolves.toBeTruthy();
      expect((await runLog(e)).at(-1)).toMatchObject({ status: "ok" });
    }
  });

  it("a flow still shows its plain fallback (paste import, preview, key set, no cap)", async () => {
    const { handlePaste } = await import("../src/paste");
    const e = env({ ENVIRONMENT: "preview", MONTHLY_BUDGET_USD: undefined });
    const id = (await e.DB.prepare(`SELECT id FROM threads WHERE slug = 'portico'`).first<{ id: number }>())!.id;
    const f = okFetch({ input_tokens: 1, output_tokens: 1 });
    const path = `/api/restart/${id}/paste`;
    const r = await handlePaste(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Next: send the sample." }) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl: f as never });
    const body = (await r!.json()) as { source: string; draft: { next_step: string | null }; notice: string | null };
    expect(r!.status).toBe(200);
    expect(body.source).toBe("plain");
    expect(body.draft.next_step).toBe("Send the sample.");
    expect(body.notice).toBeTruthy();
    expect(f).not.toHaveBeenCalled();
    expect((await runLog(e)).at(-1)).toMatchObject({ job: "ingest_summary", status: "skipped_budget" });
  });
});

describe("no em dashes in model output (M6 item 1)", () => {
  it("strips them in plain text and inside JSON strings", async () => {
    expect(noEmDash("Ship it — today.")).toBe("Ship it, today.");
    expect(noEmDash("a—b")).toBe("a, b");
    expect(JSON.parse(noEmDash('{"x": "one — two"}'))).toEqual({ x: "one, two" });
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local", ANTHROPIC_API_KEY: "sk-ant-test" };
    const f = (async () => Response.json({ content: [{ type: "text", text: "Pick one — then start." }], usage: { input_tokens: 10, output_tokens: 5 } })) as unknown as typeof fetch;
    const r = await callClaude(env, { job: "coach_chat", messages: [{ role: "user", content: "hi" }], fetchImpl: f });
    expect(r.text).toBe("Pick one, then start.");
  });
});
