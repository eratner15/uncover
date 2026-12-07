import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleRepair } from "../src/repair";
import { cleanRepair, parseRepairReply, stockRepairs } from "../src/shared/repair";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const post = (e: Env, path: string, body: unknown, fetchImpl?: typeof fetch) =>
  handleRepair(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));

describe("repair rules", () => {
  it("stock lines own it, with no but, no blame and no em dashes", () => {
    for (const l of stockRepairs("yelled")) {
      expect(l).toMatch(/^I raised my voice at you/);
      expect(l).not.toMatch(/\bbut\b|if you|[—–]/i);
      expect(l.split(/\s+/).length).toBeLessThanOrEqual(35);
    }
  });
  it("cuts a but clause, which takes the apology back", () => {
    expect(cleanRepair("I am sorry I yelled, but you were late again.")).toBe("I am sorry I yelled.");
    expect(cleanRepair("“I snapped — not fair to you.”")).toBe("I snapped, not fair to you.");
    expect(cleanRepair("  ")).toBeNull();
  });
  it("reads the model reply, with crisis and bad replies", () => {
    expect(parseRepairReply('{"lines": ["I yelled at you. Not fair.", "", "I was short, but you pushed."]}')).toEqual(["I yelled at you. Not fair.", "I was short."]);
    expect(parseRepairReply('{"crisis": true}')).toBe("crisis");
    expect(parseRepairReply("nope")).toBeNull();
    expect(parseRepairReply('{"lines": ["I want to kill myself"]}')).toBe("crisis");
  });
});

describe("repair API", () => {
  it("no words: stock lines, no model call, nothing stored", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    let called = false;
    const r = await post(e, "/api/repair", { act: "snapped" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body).toMatchObject({ source: "stock", lines: stockRepairs("snapped") });
    expect(called).toBe(false);
  });

  it("with words: Sonnet drafts, with the coach and crisis rules first; the words are never stored", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    let sent: any = null;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init!.body));
      return Response.json({ content: [{ type: "text", text: '{"crisis": false, "lines": ["I snapped at you about the dishes. That was not fair.", "I was sharp with you. I am sorry.", "I snapped. You did not deserve it."]}' }], usage: { input_tokens: 80, output_tokens: 40 } });
    }) as typeof fetch;
    const r = await post(e, "/api/repair", { act: "snapped", what: "Sam asked about the dishes" }, f);
    expect(r.body.source).toBe("coach");
    expect(r.body.lines).toHaveLength(3);
    expect(sent.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(sent.system)).toMatch(/988/);
    expect(JSON.stringify(sent.system)).toMatch(/You draft only/);
    const dump = JSON.stringify((await e.DB.prepare(`SELECT * FROM repair_events`).all()).results);
    expect(dump).not.toMatch(/dishes/);
  });

  it("no key: stock lines, quietly", async () => {
    const r = await post(env(), "/api/repair", { act: "short", what: "I was tired" });
    expect(r.body).toEqual({ lines: stockRepairs("short"), source: "stock", notice: null });
  });

  it("crisis words stop before any model call", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    let called = false;
    const r = await post(e, "/api/repair", { act: "yelled", what: "next time I will hurt him" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
  });

  it("used: a count only, no words; bad input refused", async () => {
    const e = env();
    expect((await post(e, "/api/repair/used", { act: "yelled", mode: "text", line: "secret words" })).body).toEqual({ ok: true });
    expect(await e.DB.prepare(`SELECT act, mode FROM repair_events`).first()).toEqual({ act: "yelled", mode: "text" });
    expect((await post(e, "/api/repair", { act: "punched" })).status).toBe(400);
    expect((await handleRepair(new Request("https://x/api/repair"), e, new URL("https://x/api/repair")))!.status).toBe(405);
  });
});
