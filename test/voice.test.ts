import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { callClaude, BudgetExceededError } from "../src/llm";
import { WHISPER_USD_PER_AUDIO_MINUTE, whisperCost } from "../src/config/models";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const fakeAI = (text: string | Error) => ({
  calls: 0,
  async run() {
    this.calls++;
    if (text instanceof Error) throw text;
    return { text };
  },
});
const env = (ai?: Env["AI"]): Env => ({ DB: makeD1(), ENVIRONMENT: "local", AI: ai });
const call = (e: Env, opts: { context?: string; type?: string; bytes?: number; method?: string } = {}) =>
  handle(
    new Request(`https://x/api/voice?context=${encodeURIComponent(opts.context ?? "onboarding:beliefs")}`, {
      method: opts.method ?? "POST",
      headers: { "content-type": opts.type ?? "audio/mp4" },
      body: opts.method === "GET" ? undefined : new Uint8Array(opts.bytes ?? 64),
    }),
    e,
  );
const tables = async (e: Env) =>
  (await e.DB.prepare(`SELECT COUNT(*) AS n FROM voice_notes`).first<{ n: number }>().catch(() => ({ n: 0 })))!.n;

describe("/api/voice (Say more)", () => {
  it("returns the transcript and stores nothing but a run log row", async () => {
    const e = env(fakeAI(" Cafecito is less. "));
    const r = await call(e);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ transcript: "Cafecito is less." });
    expect(await tables(e)).toBe(0);
    const log = await e.DB.prepare(`SELECT job, status FROM run_log`).all();
    expect(log.results).toEqual([{ job: "whisper_say_more", status: "ok" }]);
  });

  it("answers 503 without Workers AI, so the screen says to type", async () => {
    expect((await call(env())).status).toBe(503);
  });

  it("rejects bad input", async () => {
    const e = env(fakeAI("x"));
    expect((await call(e, { type: "application/json" })).status).toBe(415);
    expect((await call(e, { bytes: 0 })).status).toBe(400);
    expect((await call(e, { context: "../etc" })).status).toBe(400);
    expect((await call(e, { bytes: 10 * 1024 * 1024 + 1 })).status).toBe(413);
    expect((await call(e, { method: "GET" })).status).toBe(405);
  });

  it("says so when nothing was heard or the model fails", async () => {
    expect((await call(env(fakeAI("  ")))).status).toBe(422);
    const e = env(fakeAI(new Error("boom")));
    expect((await call(e)).status).toBe(502);
    expect((await e.DB.prepare(`SELECT status FROM run_log`).first())).toEqual({ status: "error" });
  });
});

describe("/api/voice context labels", () => {
  it("accepts every label the screens send", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]));
    const labels = files("web/src").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/context: [`"]([a-z:_${}.]+)[`"]/g)].map((m) => m[1]!));
    expect(labels).toContain("onboarding:deep:${q.key}");
    for (const raw of labels) {
      const label = raw.replace("${q.key}", "first_step");
      const r = await call(env(fakeAI("ok")), { context: label });
      expect([label, r.status]).toEqual([label, 200]);
    }
  });
});

describe("Whisper cost in run_log", () => {
  const aiWith = (out: Record<string, unknown>): Env["AI"] => ({ async run() { return out; } });
  const lastRow = async (e: Env) => (await e.DB.prepare(`SELECT job, status, cost_usd FROM run_log ORDER BY id DESC`).first<{ job: string; status: string; cost_usd: number }>())!;

  it("prices the audio length Whisper reports", async () => {
    expect(WHISPER_USD_PER_AUDIO_MINUTE).toBe(0.000513);
    const e = env(aiWith({ text: "hi", transcription_info: { duration: 120 } }));
    expect((await call(e)).status).toBe(200);
    const row = await lastRow(e);
    expect(row.job).toBe("whisper_say_more");
    expect(row.cost_usd).toBeCloseTo(2 * 0.000513, 9);
  });

  it("estimates from the upload size when no length is reported, and on failure", async () => {
    const e = env(aiWith({ text: "hi" }));
    await call(e, { bytes: 120_000 }); // 60 s at 2,000 bytes per second
    expect((await lastRow(e)).cost_usd).toBeCloseTo(0.000513, 9);
    const bad = env(fakeAI(new Error("boom")));
    await call(bad, { bytes: 120_000 });
    expect(await lastRow(bad)).toMatchObject({ status: "error" });
    expect((await lastRow(bad)).cost_usd).toBeCloseTo(0.000513, 9);
  });

  it("logs cost for the evening voice route too", async () => {
    const { transcribe } = await import("../src/evening/routes");
    const t = await transcribe(env(aiWith({ text: " ok ", transcription_info: { duration: 30 } })), new Uint8Array(10));
    expect(t).toEqual({ text: "ok", audioSeconds: 30, costUsd: whisperCost(30) });
  });

  it("counts toward the monthly total that the 80% stop reads", async () => {
    // Cap $10, stop at $8. Claude spend $7.999, then one Whisper call of 1 minute pushes it past the stop.
    const e: Env = { ...env(aiWith({ text: "hi", transcription_info: { duration: 60 } })), ANTHROPIC_API_KEY: "k", MONTHLY_BUDGET_USD: "10" };
    const now = new Date();
    await e.DB.prepare(`INSERT INTO run_log (job, cost_usd, status, started_at) VALUES ('x', 7.9999, 'ok', ?)`).bind(now.toISOString()).run();
    const f = async () => Response.json({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } });
    await expect(callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never })).resolves.toBeTruthy();
    expect((await call(e)).status).toBe(200);
    await expect(callClaude(e, { job: "classify", messages: [{ role: "user", content: "x" }], fetchImpl: f as never })).rejects.toBeInstanceOf(BudgetExceededError);
  });
});
