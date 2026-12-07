import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleRsd } from "../src/rsd";
import { decryptField, importKey } from "../src/crypto";
import { GENEROUS, parseRsdReply, plainRsd, RSD_ACTIONS, RSD_JOB, stingLine } from "../src/shared/rsd";
import { actionFromKey, parseReply, STARTERS } from "../src/shared/coach";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 3)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const post = (e: Env, path: string, body: unknown, fetchImpl?: typeof fetch) =>
  handleRsd(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const save = { sting: 8, after: 5, fact: "Dana said the deck was not ready.", story: "She thinks I am sloppy.", generous: GENEROUS[1], action_key: "keep" };

describe("RSD reframe rules", () => {
  it("no action comes first and is a real choice; readings are realistic, not 'it means nothing'", () => {
    expect(RSD_ACTIONS[0]).toEqual({ key: "none", label: "No action. Let it pass." });
    for (const g of GENEROUS) expect(g).not.toMatch(/nothing|love you|too sensitive|[—–]/i);
  });

  it("the job prompt: no sarcasm, never 'too sensitive', he sends any message himself, crisis rule", () => {
    expect(RSD_JOB).toMatch(/No sarcasm/);
    expect(RSD_JOB).toMatch(/too sensitive/);
    expect(RSD_JOB).toMatch(/he writes and sends it himself/);
    expect(RSD_JOB).toMatch(/"crisis": true/);
  });

  it("reads the model reply, with crisis and bad replies", () => {
    expect(parseRsdReply('{"fact": ["Dana said the deck was not ready.", "x", "y"], "story": ["She thinks I am sloppy."], "generous": "She wants it to land well — with the board.", "action": "Ask her which part to fix first."}'))
      .toEqual({ fact: ["Dana said the deck was not ready.", "X"], story: ["She thinks I am sloppy."], generous: "She wants it to land well, with the board.", action: "Ask her which part to fix first." });
    expect(parseRsdReply('{"crisis": true}')).toBe("crisis");
    expect(parseRsdReply("hm")).toBeNull();
    expect(parseRsdReply('{"fact": [], "story": []}')).toBeNull();
    expect(parseRsdReply('{"fact": ["x"], "story": ["I should just end my life"]}')).toBe("crisis");
  });

  it("without a model his words go in the fact", () => {
    expect(plainRsd("Dana said\nthe deck was not ready")).toEqual({ fact: ["Dana said the deck was not ready"], story: [], generous: null, action: null });
  });

  it("the sting in plain words, kind when it rises", () => {
    expect(stingLine(8, 5)).toBe("The sting went from 8 to 5.");
    expect(stingLine(5, 5)).toMatch(/^Still 5/);
    expect(stingLine(4, 6)).toMatch(/Be kind to yourself/);
  });

  it("the coach: a 'That stung' quick start and an rsd action", () => {
    expect(STARTERS.some((s) => s.key === "stung")).toBe(true);
    expect(parseReply("Let us look at it.\nACTION: rsd", new Set())).toEqual({ text: "Let us look at it.", action: { kind: "rsd" } });
    expect(actionFromKey("rsd")).toEqual({ kind: "rsd" });
  });
});

describe("RSD reframe API", () => {
  it("Sonnet drafts with the coach rules first; the draft saves nothing", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let sent: any = null;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init!.body));
      return Response.json({ content: [{ type: "text", text: '{"crisis": false, "fact": ["Dana said the deck was not ready."], "story": ["She thinks I am sloppy."], "generous": "She wants it to land well.", "action": "No action. Let it pass."}' }], usage: { input_tokens: 80, output_tokens: 50 } });
    }) as typeof fetch;
    const r = await post(e, "/api/rsd", { sting: 8, text: "Dana said my deck was not ready" }, f);
    expect(r.body.source).toBe("coach");
    expect(r.body.draft.generous).toBe("She wants it to land well.");
    expect(sent.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(sent.system)).toMatch(/988/);
    expect(JSON.stringify(sent.messages)).toMatch(/8 of 10/);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM rsd_reframes`).first<{ n: number }>())!.n).toBe(0);
  });

  it("no key: a plain draft, quietly", async () => {
    const r = await post(env(), "/api/rsd", { sting: 6, text: "No reply to my pitch" });
    expect(r.body).toEqual({ draft: plainRsd("No reply to my pitch"), source: "plain", notice: null });
  });

  it("crisis words stop before any model call, in the draft and in the save", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let called = false;
    const r = await post(e, "/api/rsd", { sting: 10, text: "Everyone would be better off without me" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
    expect((await post(e, "/api/rsd/save", { ...save, story: "I want to kill myself" })).body.crisis).toBeTruthy();
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM rsd_reframes`).first<{ n: number }>())!.n).toBe(0);
  });

  it("save: stored only encrypted; only the action label is plain; a stock action fills in its words", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await post(e, "/api/rsd/save", save);
    expect(r.body).toEqual({ ok: true, saved: true, line: "The sting went from 8 to 5." });
    const row = await e.DB.prepare(`SELECT * FROM rsd_reframes`).first<Record<string, string>>();
    expect(JSON.stringify(row)).not.toMatch(/Dana|sloppy|deck/);
    expect(row!.action_key).toBe("keep");
    const plain = JSON.parse(await decryptField(await importKey(KEY), row!.reframe_enc!));
    expect(plain).toMatchObject({ sting: 8, after: 5, story: ["She thinks I am sloppy."], action: "Keep what is useful. Drop the rest." });
  });

  it("without a key nothing is stored, but the reframe still finishes", async () => {
    const e = env();
    expect((await post(e, "/api/rsd/save", save)).body).toEqual({ ok: true, saved: false, line: "The sting went from 8 to 5." });
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM rsd_reframes`).first<{ n: number }>())!.n).toBe(0);
  });

  it("bad input is refused", async () => {
    const e = env();
    expect((await post(e, "/api/rsd", { text: "x" })).status).toBe(400);
    expect((await post(e, "/api/rsd", { sting: 5, text: "" })).status).toBe(400);
    expect((await post(e, "/api/rsd/save", { ...save, after: null })).status).toBe(400);
    expect((await post(e, "/api/rsd/save", { ...save, action_key: "yell" })).status).toBe(400);
    expect((await post(e, "/api/rsd/save", { ...save, action_key: "own", action: " " })).status).toBe(400);
    expect((await handleRsd(new Request("https://x/api/rsd"), e, new URL("https://x/api/rsd")))!.status).toBe(405);
  });
});
