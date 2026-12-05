import { describe, expect, it } from "vitest";
import { handleCoach } from "../src/coach";
import { cleanHistory, parseReply } from "../src/shared/coach";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 3)));
const NOW = () => new Date("2026-12-07T15:00:00Z");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ANTHROPIC_API_KEY: "sk-ant-test", ENCRYPTION_KEY: KEY, ...extra });
function fakeClaude(reply: string, status = 200) {
  const calls: any[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(status === 200 ? { content: [{ type: "text", text: reply }], usage: { input_tokens: 900, output_tokens: 80 } } : { error: { message: "nope" } }), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const call = async (e: Env, path: string, body?: unknown, fetchImpl?: typeof fetch) => {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleCoach(req, e, new URL(`https://x${path}`), { fetchImpl, now: NOW, calendarFetch: async () => "" }))!;
  return { status: r.status, body: (await r.json()) as any };
};

describe("coach in a box", () => {
  it("answers with the coach rules and his context, parses one action, stores the turn encrypted", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
    await e.DB.prepare(`UPDATE threads SET focus_slot = 1, name = 'Zenith', next_step = 'send the proposal', status = 'active' WHERE id = ?`).bind(id).run();
    const c = fakeClaude(`Pick Zenith. Send the proposal in 2 minutes.\nACTION: focus ${id}`);
    const r = await call(e, "/api/coach/message", { text: "Too many things today", starter: "too_many" }, c.fetchImpl);
    expect(r.status).toBe(200);
    expect(r.body.reply).toBe("Pick Zenith. Send the proposal in 2 minutes.");
    expect(r.body.action).toEqual({ kind: "focus", threadId: id });
    const sent = c.calls[0];
    expect(sent.model).toBe("claude-sonnet-5-5");
    const system = JSON.stringify(sent.system);
    expect(system).toContain("Crisis protocol");
    expect(system).toContain("Coach in a box");
    expect(system).toContain(`[${id}] Zenith`);
    expect(sent.messages).toEqual([{ role: "user", content: "Too many things today" }]);
    const rows = (await e.DB.prepare(`SELECT role, text_enc, action FROM coach_messages ORDER BY id`).all<any>()).results;
    expect(rows.map((x: any) => x.role)).toEqual(["user", "assistant"]);
    expect(rows.every((x: any) => x.text_enc.startsWith("v1:") && !x.text_enc.includes("Zenith"))).toBe(true);
    expect(rows[1].action).toBe(`focus:${id}`);
    const g = await call(e, "/api/coach");
    expect(g.body.conversation.messages.map((m: any) => m.text)).toEqual(["Too many things today", "Pick Zenith. Send the proposal in 2 minutes."]);
    expect(g.body.starters.length).toBeGreaterThan(3);
    // The next turn continues the same conversation and sends the history.
    const c2 = fakeClaude("What is the first line of the email?");
    const r2 = await call(e, "/api/coach/message", { text: "ok", conversation_id: r.body.conversation_id, history: g.body.conversation.messages }, c2.fetchImpl);
    expect(r2.body.conversation_id).toBe(r.body.conversation_id);
    expect(c2.calls[0].messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("crisis words stop before any model call and store nothing", async () => {
    const e = env();
    const c = fakeClaude("x");
    const r = await call(e, "/api/coach/message", { text: "I don't want to be here anymore" }, c.fetchImpl);
    expect(r.body.crisis.call).toBe("tel:988");
    expect(c.calls).toHaveLength(0);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM coach_messages`).first<any>()).n).toBe(0);
    expect((await e.DB.prepare(`SELECT job FROM run_log`).all<any>()).results).toEqual([{ job: "crisis_protocol" }]);
  });

  it("stores nothing without a key, and says why when the API is off or fails", async () => {
    const e = env({ ENCRYPTION_KEY: undefined });
    const r = await call(e, "/api/coach/message", { text: "hi" }, fakeClaude("Hello.").fetchImpl);
    expect([r.status, r.body.stored, r.body.conversation_id]).toEqual([200, false, null]);
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM coach_messages`).first<any>()).n).toBe(0);
    expect((await call(env({ ANTHROPIC_API_KEY: undefined }), "/api/coach/message", { text: "hi" })).status).toBe(503);
    expect((await call(env(), "/api/coach/message", { text: "hi" }, fakeClaude("", 500).fetchImpl)).status).toBe(502);
    expect((await call(env(), "/api/coach/message", { text: "" })).status).toBe(400);
  });
});

describe("coach reply parsing", () => {
  it("keeps only known actions and thread ids, strips em dashes", () => {
    expect(parseReply("Do it — now.\nACTION: reset", new Set())).toEqual({ text: "Do it, now.", action: { kind: "reset" } });
    expect(parseReply("Go.\nACTION: focus 99", new Set([1]))).toEqual({ text: "Go.", action: null });
    expect(parseReply("Go.\nACTION: launch rockets", new Set())).toEqual({ text: "Go.\nACTION: launch rockets".replace(/\nACTION.*/, ""), action: null });
  });
  it("cleans history so roles alternate and start with Evan", () => {
    expect(cleanHistory([{ role: "assistant", text: "hi" }, { role: "user", text: "a" }, { role: "user", text: "b" }, { role: "system", text: "x" }, { role: "assistant", text: "c" }]))
      .toEqual([{ role: "user", text: "a\n\nb" }, { role: "assistant", text: "c" }]);
  });
});
