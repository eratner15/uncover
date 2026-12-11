import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleFacts } from "../src/facts";
import { decryptField, importKey } from "../src/crypto";
import { actionsFor, cleanLines, cleanWhy, EMOTIONS, FACTS_JOB, intensityLine, OPPOSITE, parseFactsReply, plainFacts } from "../src/shared/facts";
import { actionFromKey, parseReply } from "../src/shared/coach";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 7)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const post = (e: Env, path: string, body: unknown, fetchImpl?: typeof fetch) =>
  handleFacts(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const save = { emotion: "angry", before: 8, after: 5, fits: "partly", action: "Speak slower and softer than you want to.", facts: "Sam did not answer for 3 hours.", story: "He ignores me on purpose.", from: "snap" };

describe("check the facts rules", () => {
  it("every feeling has opposite actions; a feeling that fits gets solve or ride it out", () => {
    for (const e of EMOTIONS) {
      expect(OPPOSITE[e.key].length).toBeGreaterThanOrEqual(3);
      expect(actionsFor(e.key, "no")).toBe(OPPOSITE[e.key]);
      expect(actionsFor(e.key, "partly")).toBe(OPPOSITE[e.key]);
    }
    expect(actionsFor("angry", "yes").join(" ")).toMatch(/Name the problem/);
    for (const l of Object.values(OPPOSITE).flat()) {
      expect(l).not.toMatch(/[—–]/);
      expect(l.split(/\s+/).length).toBeLessThanOrEqual(25);
    }
  });

  it("the change is in plain words: no score, no percent, no blame when it goes up", () => {
    expect(intensityLine(8, 5)).toBe("Down from 8 to 5. The skill did that.");
    expect(intensityLine(6, 6)).toMatch(/^Still 6\. That is OK/);
    expect(intensityLine(4, 7)).toMatch(/^Up from 4 to 7\. That happens/);
    for (const l of [intensityLine(8, 5), intensityLine(6, 6), intensityLine(4, 7)]) expect(l).not.toMatch(/%|score|points|streak|fail/i);
  });

  it("cleans lines and keeps the 'I think' framing on the inference", () => {
    expect(cleanLines("- Sam did not answer — 3 hours\n\n2. He read it")).toEqual(["Sam did not answer, 3 hours", "He read it"]);
    expect(cleanLines(["a", "b", "c", "d", "e"])).toHaveLength(4);
    expect(cleanWhy("the story makes it bigger")).toBe("I think the story makes it bigger");
    expect(cleanWhy("I think it fits.")).toBe("I think it fits.");
  });

  it("reads the model reply, with crisis and bad replies", () => {
    const d = parseFactsReply('{"crisis": false, "facts": ["Sam did not answer for 3 hours."], "story": ["He is angry with me."], "fits": "partly", "why": "Anger fits a little.", "action": "Ask him one calm question."}');
    expect(d).toEqual({ facts: ["Sam did not answer for 3 hours."], story: ["He is angry with me."], fits: "partly", why: "I think anger fits a little.", action: "Ask him one calm question." });
    expect(parseFactsReply('{"crisis": true}')).toBe("crisis");
    expect(parseFactsReply("nope")).toBeNull();
    expect(parseFactsReply('{"facts": [], "story": []}')).toBeNull();
    expect((parseFactsReply('{"facts": ["x"], "fits": "maybe"}') as any).fits).toBeNull();
    expect(parseFactsReply('{"facts": ["x"], "action": "I want to kill myself"}')).toBe("crisis");
  });

  it("without a model his words go in Story and he sorts them", () => {
    expect(plainFacts("He did not answer. He hates me!")).toEqual({ facts: [], story: ["He did not answer.", "He hates me!"], fits: null, why: null, action: null });
  });

  it("the job prompt never tells him not to feel it and has the crisis rule", () => {
    expect(FACTS_JOB).toMatch(/Never tell him he should not feel it/);
    expect(FACTS_JOB).toMatch(/"crisis": true/);
    expect(FACTS_JOB).not.toMatch(/[—–]/);
  });

  it("the coach can offer it as one action", () => {
    expect(parseReply("Let us look at it.\nACTION: facts", new Set())).toEqual({ text: "Let us look at it.", action: { kind: "facts" } });
    expect(actionFromKey("facts")).toEqual({ kind: "facts" });
  });
});

describe("check the facts API", () => {
  it("Sonnet drafts with the coach and crisis rules first; the draft saves nothing", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let sent: any = null;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init!.body));
      return Response.json({ content: [{ type: "text", text: '{"crisis": false, "facts": ["Sam did not answer for 3 hours."], "story": ["He ignores me on purpose."], "fits": "no", "why": "I think the story drives most of it.", "action": "Do one small kind thing for him."}' }], usage: { input_tokens: 90, output_tokens: 60 } });
    }) as typeof fetch;
    const r = await post(e, "/api/facts", { emotion: "angry", before: 8, text: "Sam did not answer for 3 hours. He ignores me on purpose." }, f);
    expect(r.body.source).toBe("coach");
    expect(r.body.draft.fits).toBe("no");
    expect(sent.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(sent.system)).toMatch(/988/);
    expect(JSON.stringify(sent.messages)).toMatch(/Angry, 8 of 10/);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM facts_checks`).first<{ n: number }>())!.n).toBe(0);
  });

  it("no key: a plain draft, quietly; a bad reply: a plain draft with a notice", async () => {
    const r = await post(env(), "/api/facts", { emotion: "anxious", before: 6, text: "My boss wants to talk. I am getting fired." });
    expect(r.body).toEqual({ draft: plainFacts("My boss wants to talk. I am getting fired."), source: "plain", notice: null });
    const bad = (async () => Response.json({ content: [{ type: "text", text: "hello" }], usage: { input_tokens: 1, output_tokens: 1 } })) as unknown as typeof fetch;
    const r2 = await post(env({ ANTHROPIC_API_KEY: "sk-ant-test" }), "/api/facts", { emotion: "sad", before: 3, text: "Nobody called." }, bad);
    expect(r2.body.source).toBe("plain");
    expect(r2.body.notice).toMatch(/Sort it yourself/);
  });

  it("crisis words stop before any model call, in the draft and in the save", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let called = false;
    const r = await post(e, "/api/facts", { emotion: "angry", before: 9, text: "I am going to hurt him" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
    const s = await post(e, "/api/facts/save", { ...save, story: "I want to kill myself" });
    expect(s.body.crisis).toBeTruthy();
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM facts_checks`).first<{ n: number }>())!.n).toBe(0);
  });

  it("save: stored only encrypted, with the change in plain words", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await post(e, "/api/facts/save", save);
    expect(r.body).toEqual({ ok: true, saved: true, line: "Down from 8 to 5. The skill did that." });
    const row = await e.DB.prepare(`SELECT * FROM facts_checks`).first<Record<string, string>>();
    expect(JSON.stringify(row)).not.toMatch(/Sam|angry|softer|ignores/);
    expect(row!.from_screen).toBe("snap");
    const plain = JSON.parse(await decryptField(await importKey(KEY), row!.check_enc!));
    expect(plain).toMatchObject({ emotion: "angry", before: 8, after: 5, fits: "partly", facts: ["Sam did not answer for 3 hours."], story: ["He ignores me on purpose."] });
  });

  it("without a key nothing is stored, but the skill still finishes", async () => {
    const e = env();
    const r = await post(e, "/api/facts/save", save);
    expect(r.body).toEqual({ ok: true, saved: false, line: "Down from 8 to 5. The skill did that." });
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM facts_checks`).first<{ n: number }>())!.n).toBe(0);
  });

  it("bad input is refused", async () => {
    const e = env();
    expect((await post(e, "/api/facts", { emotion: "bored", before: 5, text: "x" })).status).toBe(400);
    expect((await post(e, "/api/facts", { emotion: "sad", before: 11, text: "x" })).status).toBe(400);
    expect((await post(e, "/api/facts", { emotion: "sad", before: 4, text: " " })).status).toBe(400);
    expect((await post(e, "/api/facts/save", { ...save, after: 0 })).status).toBe(400);
    expect((await post(e, "/api/facts/save", { ...save, fits: "maybe" })).status).toBe(400);
    expect((await post(e, "/api/facts/save", { ...save, action: "  " })).status).toBe(400);
    expect((await handleFacts(new Request("https://x/api/facts"), e, new URL("https://x/api/facts")))!.status).toBe(405);
  });
});
