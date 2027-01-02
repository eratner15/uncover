import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleSpeak, speakable, ttsCost, TTS_MODEL } from "../src/speak";
import { handle } from "../src/index";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z");
const mp3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0]);
const ai = (out: unknown | (() => unknown)) => {
  const calls: Array<{ model: string; input: Record<string, unknown>; options?: Record<string, unknown> }> = [];
  return {
    calls,
    binding: { run: async (model: string, input: Record<string, unknown>, options?: Record<string, unknown>) => {
      calls.push({ model, input, options });
      if (typeof out === "function") return (out as () => unknown)();
      return out;
    } },
  };
};
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "preview", MONTHLY_BUDGET_USD: "50", ...extra });
const speak = (e: Env, body: unknown, method = "POST") =>
  handleSpeak(new Request("https://x/api/coach/speak", { method, headers: { "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }),
    e, new URL("https://x/api/coach/speak"), NOW);
const logRows = (e: Env) => e.DB.prepare(`SELECT job, model, status, cost_usd FROM run_log WHERE job = 'tts_coach'`).all<{ job: string; model: string; status: string; cost_usd: number | null }>().then((r) => r.results);

describe("coach voice (text to speech)", () => {
  it("turns markdown into plain words", () => {
    expect(speakable("**One step:** open the [deck](https://x.y/z).\n- Then breathe.\n# Done https://a.b")).toBe("One step: open the deck. Then breathe. Done");
    expect(speakable("x".repeat(3000))).toHaveLength(2000);
    expect(ttsCost(1000)).toBeCloseTo(0.03);
  });

  it("returns audio, asks for mp3, and logs the cost", async () => {
    const m = ai(new Response(mp3, { headers: { "content-type": "audio/mpeg" } }));
    const e = env({ AI: m.binding });
    const r = (await speak(e, { text: "Open the deck. Then breathe." }))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("audio/mpeg");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(mp3);
    expect(m.calls[0]).toMatchObject({ model: TTS_MODEL, input: { text: "Open the deck. Then breathe.", encoding: "mp3" }, options: { returnRawResponse: true } });
    const rows = await logRows(e);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ok", model: TTS_MODEL });
    expect(rows[0]!.cost_usd).toBeCloseTo(ttsCost(28));
  });

  it("accepts a stream or base64 audio from the binding", async () => {
    const stream = new Response(mp3).body!;
    let r = (await speak(env({ AI: ai(stream).binding }), { text: "Hi." }))!;
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(mp3);
    r = (await speak(env({ AI: ai({ audio: btoa(String.fromCharCode(...mp3)) }).binding }), { text: "Hi." }))!;
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(mp3);
  });

  it("stops at the budget, and fails closed with no cap outside local dev", async () => {
    const m = ai(new Response(mp3));
    const e = env({ AI: m.binding, MONTHLY_BUDGET_USD: "1" });
    await e.DB.prepare(`INSERT INTO run_log (job, model, status, cost_usd, started_at) VALUES ('coach_chat', 'x', 'ok', 0.9, ?)`).bind(NOW.toISOString()).run();
    expect((await speak(e, { text: "Hi." }))!.status).toBe(402);
    const e2 = env({ AI: m.binding, MONTHLY_BUDGET_USD: undefined });
    expect((await speak(e2, { text: "Hi." }))!.status).toBe(402);
    expect(m.calls).toHaveLength(0);
    expect((await logRows(e))[0]!.status).toBe("skipped_budget");
  });

  it("answers 503 without the AI binding, 502 on a model error, 400 on no text", async () => {
    expect((await speak(env(), { text: "Hi." }))!.status).toBe(503);
    const e = env({ AI: ai(() => { throw new Error("boom"); }).binding });
    expect((await speak(e, { text: "Hi." }))!.status).toBe(502);
    expect((await logRows(e))[0]!.status).toBe("error");
    expect((await speak(env({ AI: ai(new Response(mp3)).binding }), { text: "  **  " }))!.status).toBe(400);
    expect((await speak(env({ AI: ai(new Response(mp3)).binding }), null, "GET"))!.status).toBe(405);
  });

  it("is routed before the coach handler and needs sign-in", async () => {
    const e = env({ AI: ai(new Response(mp3)).binding, APP_PASSWORD: "pw" });
    const r = await handle(new Request("https://uncover.ratlinks.com/api/coach/speak", { method: "POST", body: JSON.stringify({ text: "Hi." }) }), e);
    expect(r.status).toBe(401);
    const local = { ...e, ENVIRONMENT: "local" };
    const r2 = await handle(new Request("http://localhost/api/coach/speak", { method: "POST", body: JSON.stringify({ text: "Hi." }) }), local);
    expect(r2.status).toBe(200);
  });
});

describe("coach talk mode replies", () => {
  it("asks for a short spoken reply only when voice is set", async () => {
    const { handleCoach, VOICE_STYLE } = await import("../src/coach");
    const sent: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ content: [{ type: "text", text: "Open the deck. What is the first slide?" }], usage: { input_tokens: 10, output_tokens: 10 } });
    }) as unknown as typeof fetch;
    const e = env({ ANTHROPIC_API_KEY: "test" });
    const noCal = (async () => "") as never;
    const post = (body: unknown) => handleCoach(new Request("https://x/api/coach/message", { method: "POST", body: JSON.stringify(body) }), e, new URL("https://x/api/coach/message"), { now: () => NOW, fetchImpl: f, calendarFetch: noCal });
    expect((await post({ text: "I am stuck", voice: true }))!.status).toBe(200);
    expect((await post({ text: "I am stuck" }))!.status).toBe(200);
    const sys = (b: any) => JSON.stringify(b.system);
    expect(sys(sent[0])).toContain("Talk mode: Evan is speaking");
    expect(sys(sent[1])).not.toContain("Talk mode");
    // Safety rules stay first.
    expect(sys(sent[0]).indexOf("Talk mode")).toBeGreaterThan(0);
    expect(VOICE_STYLE).not.toMatch(/—/);
  });
});
