import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleChain } from "../src/chain";
import { decryptField, importKey } from "../src/crypto";
import { cleanLink, parseChainReply, plainChain, STOCK_RULES } from "../src/shared/chain";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T20:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 41)));
const STORY = "I slept five hours and skipped lunch. At dinner Sam said I am always on my phone. I thought, here we go again. My face got hot. I yelled at him. He went quiet and left the table.";
const REPLY = JSON.stringify({ crisis: false, links: { vulnerability: "Slept 5 hours, skipped lunch.", event: "Sam said I am always on my phone.", thoughts: "Here we go again.", body: "Face got hot.", action: "I yelled.", consequence: "He went quiet and left the table." }, cut: "body", rule: "When my face gets hot, I say \"Give me a second.\" and step back." });

const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const post = (e: Env, path: string, body: unknown, fetchImpl?: typeof fetch) =>
  handleChain(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const model = (text: string, seen?: { body: any }) => (async (_u: RequestInfo | URL, init?: RequestInit) => {
  if (seen) seen.body = JSON.parse(String(init!.body));
  return Response.json({ content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 60 } });
}) as typeof fetch;

describe("chain rules", () => {
  it("reads the model reply; bad replies, crisis and unknown cut points", () => {
    const d = parseChainReply(`Here: ${REPLY}`);
    expect(d).toMatchObject({ cut: "body", links: { body: "Face got hot.", action: "I yelled." } });
    expect(parseChainReply('{"crisis": true}')).toBe("crisis");
    expect(parseChainReply("no json")).toBeNull();
    expect(parseChainReply('{"links": {"body": "none"}}')).toBeNull();
    expect(parseChainReply('{"links": {"thoughts": "I want to kill myself"}}')).toBe("crisis");
    const odd = parseChainReply('{"links": {"thoughts": "Not fair."}, "cut": "moon", "rule": ""}');
    expect(odd).toEqual({ links: expect.objectContaining({ thoughts: "Not fair.", body: null }), cut: "thoughts", rule: STOCK_RULES.thoughts });
  });
  it("cleans links and drafts by hand without a model", () => {
    expect(cleanLink("i yelled — loud")).toBe("I yelled, loud");
    expect(cleanLink("n/a")).toBeNull();
    expect(plainChain("He said it again")).toEqual({ links: expect.objectContaining({ event: "He said it again", body: null }), cut: "body", rule: STOCK_RULES.body });
  });
  it("stock rules: plain, one line, no em dashes, no blame words", () => {
    for (const r of Object.values(STOCK_RULES)) {
      expect(r).not.toMatch(/[—–]|fail|bad person|should have/i);
      expect(r.length).toBeLessThanOrEqual(160);
    }
  });
});

describe("chain API", () => {
  it("no key: a plain draft, nothing stored", async () => {
    const e = env();
    const r = await post(e, "/api/chain", { text: STORY });
    expect(r.body.source).toBe("plain");
    expect(r.body.draft.cut).toBe("body");
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM chain_analyses`).first("n")).toBe(0);
  });

  it("Sonnet drafts with the coach and crisis rules first", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const seen = { body: null as any };
    const r = await post(e, "/api/chain", { text: STORY }, model(REPLY, seen));
    expect(r.body).toMatchObject({ source: "coach", draft: { cut: "body", links: { thoughts: "Here we go again." } } });
    expect(seen.body.model).toBe("claude-sonnet-5-5");
    const sys = JSON.stringify(seen.body.system);
    expect(sys).toMatch(/988/);
    expect(sys).toMatch(/coach, not a therapist/);
    expect(sys).toMatch(/harm to others/);
  });

  it("a crisis flag from the model, or crisis words, stops and stores nothing", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    expect((await post(e, "/api/chain", { text: STORY }, model('{"crisis": true}'))).body.crisis).toBeTruthy();
    let called = false;
    const r = await post(e, "/api/chain", { text: "I was so angry I wanted to hurt him" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
    expect((await post(e, "/api/chain/save", { links: { action: "I am going to kill myself" } })).body.crisis).toBeTruthy();
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM chain_analyses`).first("n")).toBe(0);
  });

  it("save: the chain only encrypted, the rule in the playbook under Anger", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const d = parseChainReply(REPLY) as any;
    const r = await post(e, "/api/chain/save", { ...d, add_rule: true, from: "snap" });
    expect(r.body).toMatchObject({ ok: true, saved: true });
    const row = await e.DB.prepare(`SELECT chain_enc, rule_id, from_screen FROM chain_analyses`).first<any>();
    expect(row.chain_enc).not.toMatch(/yelled|Sam/);
    expect(row.from_screen).toBe("snap");
    expect(JSON.parse(await decryptField(await importKey(KEY), row.chain_enc)).links.action).toBe("I yelled.");
    const rule = await e.DB.prepare(`SELECT category, rule FROM playbook WHERE id = ?`).bind(row.rule_id).first<any>();
    expect(rule).toEqual({ category: "Anger", rule: d.rule });
  });

  it("save without the rule, without a key, and empty input", async () => {
    const e = env();
    const r = await post(e, "/api/chain/save", { links: { body: "Hot face." }, cut: "body", rule: "", add_rule: false });
    expect(r.body).toEqual({ ok: true, saved: false, rule_id: null });
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM playbook WHERE category = 'Anger'`).first("n")).toBe(0);
    expect((await post(e, "/api/chain/save", { links: {} })).status).toBe(400);
    expect((await post(e, "/api/chain", { text: " " })).status).toBe(400);
    const g = await handleChain(new Request("https://x/api/chain"), e, new URL("https://x/api/chain"));
    expect(g!.status).toBe(405);
  });
});
