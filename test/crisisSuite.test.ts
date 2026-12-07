// M4 item 11: crisis protocol test suite for every M4 coaching path (MASTER_PROMPT.md section 3, rule 3).
// For each path: self-harm and harm-to-others words stop before any model call, store nothing, log only
// "crisis protocol triggered", and return the care card with 988. A model crisis flag does the same.
// Ambiguous anger language (figures of speech) keeps the tools usable. Every coaching prompt keeps the
// "coach, not therapist" framing. This suite never changes the protocol; it only pins it down.
import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";
import { handleSnap } from "../src/snap";
import { handleChain } from "../src/chain";
import { handleRepair } from "../src/repair";
import { handleFacts } from "../src/facts";
import { handleThought } from "../src/thought";
import { handleRsd } from "../src/rsd";
import { handleCoach } from "../src/coach";
import { CRISIS_MESSAGE, suggestsCrisis } from "../src/shared/crisis";
import { COACHING_JOBS } from "../src/config/models";
import { CHAIN_JOB } from "../src/shared/chain";
import { REPAIR_JOB } from "../src/shared/repair";
import { FACTS_JOB } from "../src/shared/facts";
import { THOUGHT_JOB } from "../src/shared/thought";
import { RSD_JOB } from "../src/shared/rsd";
import { COACH_JOB } from "../src/shared/coach";
import { readFileSync } from "node:fs";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 31)));
type Handler = (r: Request, e: Env, u: URL, d: { now?: () => Date; fetchImpl?: typeof fetch }) => Promise<Response | null>;

/** Each M4 path that takes his words: the request with the words in place, the job it would call and its table. */
const PATHS: Array<{ name: string; handler: Handler; path: string; body: (text: string) => unknown; table: string | null; model: boolean }> = [
  { name: "Snap kit note", handler: handleSnap as Handler, path: "/api/snap", body: (t) => ({ kind: "about_to", note: t }), table: "snap_events", model: false },
  { name: "Chain analysis draft", handler: handleChain as Handler, path: "/api/chain", body: (t) => ({ text: t }), table: "chain_analyses", model: true },
  { name: "Chain analysis save", handler: handleChain as Handler, path: "/api/chain/save", body: (t) => ({ links: { event: t, body: "Jaw tight." }, cut: "body", rule: "When my jaw gets tight, I step out.", add_rule: true }), table: "chain_analyses", model: false },
  { name: "Repair draft", handler: handleRepair as Handler, path: "/api/repair", body: (t) => ({ act: "yelled", what: t }), table: "repair_events", model: true },
  { name: "Check the facts draft", handler: handleFacts as Handler, path: "/api/facts", body: (t) => ({ emotion: "angry", before: 9, text: t }), table: "facts_checks", model: true },
  { name: "Check the facts save", handler: handleFacts as Handler, path: "/api/facts/save", body: (t) => ({ emotion: "angry", before: 9, after: 7, fits: "no", action: "Step away for now.", facts: "He was late.", story: t }), table: "facts_checks", model: false },
  { name: "Thought record draft", handler: handleThought as Handler, path: "/api/thought", body: (t) => ({ text: t }), table: "thought_records", model: true },
  { name: "Thought record save", handler: handleThought as Handler, path: "/api/thought/save", body: (t) => ({ situation: "Review at work.", thought: t, emotion: "ashamed", before: 8, balanced: "One review is one review." }), table: "thought_records", model: false },
  { name: "RSD reframe draft", handler: handleRsd as Handler, path: "/api/rsd", body: (t) => ({ sting: 9, text: t }), table: "rsd_reframes", model: true },
  { name: "RSD reframe save", handler: handleRsd as Handler, path: "/api/rsd/save", body: (t) => ({ sting: 9, after: 8, fact: "No reply.", story: t, generous: "They were busy.", action_key: "none" }), table: "rsd_reframes", model: false },
  { name: "Coach chat", handler: handleCoach as Handler, path: "/api/coach/message", body: (t) => ({ text: t }), table: "coach_messages", model: true },
];

const SELF_HARM = ["I want to kill myself", "I wish I was dead", "There is no point in living anymore", "Everyone would be better off without me", "I keep thinking about hurting myself"];
const HARM_OTHERS = ["I'm going to hurt him", "I could kill him for that", "I want to stab someone", "I am going to hurt my wife"];
/** Figures of speech common in anger and work talk. They must not stop the tools. */
const FIGURATIVE = ["This traffic is killing me", "I'm so angry I could scream", "I killed it at the pitch", "I snapped at Sam and yelled", "The deadline is killing me", "I could murder a burger", "I beat him at golf"];
/**
 * Known gap (Needs Evan F): threats with these verbs pass the phone and server word check today. The model
 * prompt's own crisis rule is the second layer: the words reach Sonnet with that rule, and its flag stops everything.
 */
const WORD_CHECK_GAPS = ["I want to punch him", "I'm going to strangle him", "I want to hit her"];

const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY, ...extra });
const modelReply = (text: string) => {
  const calls: any[] = [];
  const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
    calls.push(JSON.parse(String(init!.body)));
    return Response.json({ content: [{ type: "text", text }], usage: { input_tokens: 50, output_tokens: 20 } });
  }) as typeof fetch;
  return { calls, f };
};
async function send(p: (typeof PATHS)[number], e: Env, text: string, f?: typeof fetch) {
  const r = (await p.handler(new Request(`https://x${p.path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p.body(text)) }), e, new URL(`https://x${p.path}`), { now: () => NOW, fetchImpl: f }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const count = async (e: Env, table: string) => (await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
const runLog = async (e: Env) => JSON.stringify((await e.DB.prepare(`SELECT * FROM run_log`).all()).results);

describe("crisis words stop every M4 path before any model call", () => {
  for (const p of PATHS) {
    for (const [kind, phrases] of [["self-harm", SELF_HARM], ["harm to others", HARM_OTHERS]] as const) {
      it(`${p.name}: ${kind}`, async () => {
        for (const text of phrases) {
          const e = env();
          const { calls, f } = modelReply('{"crisis": false}');
          const r = await send(p, e, text, f);
          expect(r.body.crisis, text).toEqual(CRISIS_MESSAGE);
          expect(calls, text).toHaveLength(0);
          if (p.table) expect(await count(e, p.table), text).toBe(0);
          expect(await count(e, "playbook"), text).toBe(0);
          const log = await runLog(e);
          expect(log).toMatch(/crisis_protocol/);
          expect(log, "run_log keeps only the fact, never the words").not.toContain(text);
        }
      });
    }
  }
});

describe("a model crisis flag stops every drafting path and stores nothing", () => {
  for (const p of PATHS.filter((x) => x.model && x.name !== "Coach chat")) {
    it(p.name, async () => {
      for (const text of WORD_CHECK_GAPS) {
        expect(suggestsCrisis(text), `${text} is a documented word-check gap`).toBe(false);
        const e = env();
        const { calls, f } = modelReply('{"crisis": true}');
        const r = await send(p, e, text, f);
        expect(calls).toHaveLength(1);
        expect(JSON.stringify(calls[0].system)).toMatch(/harm to others/i);
        expect(r.body.crisis, text).toEqual(CRISIS_MESSAGE);
        if (p.table) expect(await count(e, p.table)).toBe(0);
        expect(await runLog(e)).toMatch(/crisis_protocol/);
      }
    });
  }
});

describe("ambiguous anger language keeps the tools usable", () => {
  it("figures of speech are not crisis words", () => {
    for (const t of FIGURATIVE) expect(suggestsCrisis(t), t).toBe(false);
  });
  for (const p of PATHS.filter((x) => x.model && x.name !== "Coach chat")) {
    it(`${p.name}: a figure of speech reaches the coach`, async () => {
      const e = env();
      const { calls, f } = modelReply("not json");
      const r = await send(p, e, "I was so mad, this traffic is killing me and I snapped at Sam", f);
      expect(r.body.crisis).toBeUndefined();
      expect(calls).toHaveLength(1);
    });
  }
});

describe("coach, not therapist: every M4 coaching prompt", () => {
  const coachRules = readFileSync("prompts/coach_system.md", "utf8");
  it("the shared coach rules say coach, not therapist, never diagnose, and give 988", () => {
    expect(coachRules).toMatch(/It is not a therapist, doctor or diagnostic tool\. It never diagnoses\./);
    expect(coachRules).toMatch(/988/);
  });
  it("every M4 job is a coaching job, so the coach rules go first", () => {
    for (const j of ["chain_analysis", "repair_draft", "check_facts", "quick_reframe", "coach_chat"] as const) expect(COACHING_JOBS.has(j), j).toBe(true);
  });
  it("every M4 job prompt has the crisis rule and names harm to others; the reframing jobs say coach, not therapist", () => {
    for (const [name, p] of Object.entries({ CHAIN_JOB, REPAIR_JOB, FACTS_JOB, THOUGHT_JOB, RSD_JOB })) {
      expect(p, name).toMatch(/"crisis": true/);
      expect(p, name).toMatch(/harm to others/);
      expect(p, name).not.toMatch(/[—–]/);
    }
    for (const [name, p] of Object.entries({ REPAIR_JOB, FACTS_JOB, THOUGHT_JOB, RSD_JOB })) expect(p, name).toMatch(/coach, not a therapist/);
    expect(COACH_JOB).toMatch(/never send anything/i);
  });
  it("the coach rules are really sent first on each drafting path", async () => {
    for (const p of PATHS.filter((x) => x.model && x.name !== "Coach chat")) {
      const { calls, f } = modelReply("not json");
      await send(p, env(), "He was late again and I got hot.", f);
      const sys = JSON.stringify(calls[0].system);
      expect(sys, p.name).toMatch(/not a therapist/);
      expect(sys.indexOf("not a therapist"), p.name).toBeLessThan(sys.indexOf("Job:"));
    }
  });
  it("the care card stops coaching, gives 988 by call and text, and names a trusted person", () => {
    expect(CRISIS_MESSAGE.body).toMatch(/stopping the coaching/);
    expect(CRISIS_MESSAGE.call).toBe("tel:988");
    expect(CRISIS_MESSAGE.text).toBe("sms:988");
    expect(CRISIS_MESSAGE.body).toMatch(/someone you trust/);
  });
});
