import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleThought } from "../src/thought";
import { decryptField, importKey } from "../src/crypto";
import { cleanTags, DISTORTIONS, parseThoughtReply, plainThought, tagCounts, THOUGHT_JOB } from "../src/shared/thought";
import { actionFromKey, parseReply } from "../src/shared/coach";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 19)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = (e: Env, path: string, body?: unknown, fetchImpl?: typeof fetch) =>
  handleThought(new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
    .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const rec = { situation: "My boss moved our 1:1 to Friday.", thought: "He is going to let me go.", emotion: "anxious", before: 8, tags: ["catastrophizing", "mind_reading", "bogus"], balanced: "A moved meeting is common. I do not know why yet. I can ask.", after: 4 };

describe("thought record rules", () => {
  it("six thinking traps in plain words, no em dashes", () => {
    expect(DISTORTIONS.map((d) => d.key)).toEqual(["all_or_nothing", "mind_reading", "catastrophizing", "should", "labeling", "discounting"]);
    for (const d of DISTORTIONS) expect(d.hint + d.label).not.toMatch(/[—–]/);
  });

  it("trap tags: known keys only, unique, in list order", () => {
    expect(cleanTags(["should", "x", "mind_reading", "should"])).toEqual(["mind_reading", "should"]);
    expect(cleanTags("should")).toEqual([]);
  });

  it("reads the model reply, with crisis and bad replies", () => {
    expect(parseThoughtReply('{"situation": "Boss moved the 1:1.", "thought": "He will fire me — for sure.", "emotion": "anxious", "tags": ["catastrophizing", "mind_reading", "should", "labeling"], "balanced": "I do not know yet."}'))
      .toEqual({ situation: "Boss moved the 1:1.", thought: "He will fire me, for sure.", emotion: "anxious", tags: ["mind_reading", "catastrophizing", "should"], balanced: "I do not know yet." });
    expect(parseThoughtReply('{"crisis": true}')).toBe("crisis");
    expect(parseThoughtReply("hello")).toBeNull();
    expect(parseThoughtReply('{"situation": "", "thought": ""}')).toBeNull();
    expect((parseThoughtReply('{"situation": "x", "emotion": "bored"}') as any).emotion).toBeNull();
    expect(parseThoughtReply('{"situation": "x", "thought": "I want to kill myself"}')).toBe("crisis");
  });

  it("without a model his words go in the situation", () => {
    expect(plainThought("Boss moved the meeting")).toEqual({ situation: "Boss moved the meeting", thought: "", emotion: null, tags: [], balanced: "" });
  });

  it("trap counts are labels only, most common first", () => {
    expect(tagCounts([{ distortion_tags: '["should","mind_reading"]' }, { distortion_tags: '["mind_reading"]' }, { distortion_tags: "bad" }, { distortion_tags: null }]))
      .toEqual([{ key: "mind_reading", label: "Mind reading", count: 2 }, { key: "should", label: "Should", count: 1 }]);
  });

  it("the job prompt: coach not therapist, no diagnosis, no toxic positivity, crisis rule", () => {
    expect(THOUGHT_JOB).toMatch(/not a therapist/);
    expect(THOUGHT_JOB).toMatch(/Never diagnose/);
    expect(THOUGHT_JOB).toMatch(/Not toxic positivity/);
    expect(THOUGHT_JOB).toMatch(/"crisis": true/);
  });

  it("the coach can offer it as one action", () => {
    expect(parseReply("Write it down.\nACTION: thought", new Set())).toEqual({ text: "Write it down.", action: { kind: "thought" } });
    expect(actionFromKey("thought")).toEqual({ kind: "thought" });
  });
});

describe("thought record API", () => {
  it("Sonnet drafts with the coach rules first; the draft saves nothing", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let sent: any = null;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init!.body));
      return Response.json({ content: [{ type: "text", text: '{"crisis": false, "situation": "Boss moved the 1:1.", "thought": "He will let me go.", "emotion": "anxious", "tags": ["catastrophizing"], "balanced": "I do not know why yet. I can ask."}' }], usage: { input_tokens: 90, output_tokens: 60 } });
    }) as typeof fetch;
    const r = await call(e, "/api/thought", { text: "Boss moved our 1:1, he is going to let me go" }, f);
    expect(r.body.source).toBe("coach");
    expect(r.body.draft.tags).toEqual(["catastrophizing"]);
    expect(sent.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(sent.system)).toMatch(/988/);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM thought_records`).first<{ n: number }>())!.n).toBe(0);
  });

  it("no key: a plain draft, quietly", async () => {
    const r = await call(env(), "/api/thought", { text: "Boss moved the meeting" });
    expect(r.body).toEqual({ draft: plainThought("Boss moved the meeting"), source: "plain", notice: null });
  });

  it("crisis words stop before any model call, in the draft and in the save", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY });
    let called = false;
    const r = await call(e, "/api/thought", { text: "I want to end my life" }, (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
    expect((await call(e, "/api/thought/save", { ...rec, balanced: "I should kill myself" })).body.crisis).toBeTruthy();
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM thought_records`).first<{ n: number }>())!.n).toBe(0);
  });

  it("save: every field encrypted, only trap labels plain; counts come back on GET", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await call(e, "/api/thought/save", rec);
    expect(r.body).toMatchObject({ ok: true, saved: true, line: "Down from 8 to 4. The skill did that." });
    const row = await e.DB.prepare(`SELECT * FROM thought_records`).first<Record<string, string>>();
    expect(JSON.stringify(row)).not.toMatch(/boss|let me go|Anxious|common/i);
    expect(row!.distortion_tags).toBe('["mind_reading","catastrophizing"]');
    const k = await importKey(KEY);
    expect(await decryptField(k, row!.automatic_thought_enc!)).toBe("He is going to let me go.");
    expect(await decryptField(k, row!.emotion_enc!)).toBe("Anxious");
    expect(await decryptField(k, row!.intensity_after_enc!)).toBe("4");
    const g = await call(e, "/api/thought");
    expect(g.body).toEqual({ traps: [{ key: "mind_reading", label: "Mind reading", count: 1 }, { key: "catastrophizing", label: "Worst case", count: 1 }], stored: true });
  });

  it("the second rating is optional", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await call(e, "/api/thought/save", { ...rec, after: undefined });
    expect(r.body).toMatchObject({ ok: true, saved: true, line: null });
    expect((await e.DB.prepare(`SELECT intensity_after_enc FROM thought_records`).first<{ intensity_after_enc: string | null }>())!.intensity_after_enc).toBeNull();
  });

  it("without a key nothing is stored", async () => {
    const e = env();
    expect((await call(e, "/api/thought/save", rec)).body).toEqual({ ok: true, saved: false, line: "Down from 8 to 4. The skill did that." });
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM thought_records`).first<{ n: number }>())!.n).toBe(0);
    expect((await call(e, "/api/thought")).body.stored).toBe(false);
  });

  it("bad input is refused", async () => {
    const e = env();
    expect((await call(e, "/api/thought", { text: " " })).status).toBe(400);
    expect((await call(e, "/api/thought/save", { ...rec, thought: "" })).status).toBe(400);
    expect((await call(e, "/api/thought/save", { ...rec, emotion: "bored" })).status).toBe(400);
    expect((await call(e, "/api/thought/save", { ...rec, before: 0 })).status).toBe(400);
    expect((await call(e, "/api/thought/save", { ...rec, after: 12 })).status).toBe(400);
    expect((await handleThought(new Request("https://x/api/thought", { method: "PUT" }), e, new URL("https://x/api/thought")))!.status).toBe(405);
  });
});
