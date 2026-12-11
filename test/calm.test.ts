import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { validateCalmSession } from "../src/calm";
import { decryptField, importKey } from "../src/crypto";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const KEY = Buffer.from(new Uint8Array(32).map((_, i) => i * 7 + 1)).toString("base64");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const post = (body: unknown) =>
  new Request("https://x/api/calm/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

type Row = { protocol: string; trigger: string; duration_seconds: number; mood_before_enc: string | null; mood_after_enc: string | null };

describe("calm sessions API", () => {
  it("logs a session with encrypted mood before and after", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await handle(post({ protocol: "coherent", trigger: "manual", duration_seconds: 296.6, mood_before: 2, mood_after: 4 }), e);
    expect(r.status).toBe(201);
    const body = (await r.json()) as { ok: boolean; id: number; mood_saved: boolean };
    expect(body).toMatchObject({ ok: true, mood_saved: true });
    const row = (await e.DB.prepare(`SELECT * FROM calm_sessions WHERE id = ?`).bind(body.id).first()) as Row;
    expect(row).toMatchObject({ protocol: "coherent", trigger: "manual", duration_seconds: 297 });
    expect(row.mood_before_enc).toMatch(/^v1:/);
    const key = await importKey(KEY);
    expect(await decryptField(key, row.mood_before_enc!)).toBe("2");
    expect(await decryptField(key, row.mood_after_enc!)).toBe("4");
  });

  it("never stores mood in plain text when ENCRYPTION_KEY is missing", async () => {
    const e = env();
    const r = await handle(post({ protocol: "box", duration_seconds: 128, mood_before: 1, mood_after: 3 }), e);
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ mood_saved: false });
    const row = (await e.DB.prepare(`SELECT * FROM calm_sessions`).first()) as Row;
    expect(row).toMatchObject({ protocol: "box", trigger: "manual", mood_before_enc: null, mood_after_enc: null });
  });

  it("allows a session with no mood (skipped)", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await handle(post({ protocol: "physiological_sigh", trigger: "transition", duration_seconds: 40, mood_before: null }), e);
    expect(await r.json()).toMatchObject({ ok: true, mood_saved: false });
  });

  it("rejects bad input", async () => {
    const e = env();
    expect((await handle(post({ protocol: "yoga", duration_seconds: 1 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "box", duration_seconds: -1 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "box", duration_seconds: 10, mood_after: 9 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "box", duration_seconds: 10, trigger: "frozen" }), e)).status).toBe(400);
    const bad = new Request("https://x/api/calm/sessions", { method: "POST", body: "{" });
    expect((await handle(bad, e)).status).toBe(400);
    expect((await handle(new Request("https://x/api/calm/sessions"), e)).status).toBe(405);
  });

  it("requires Access outside local dev", async () => {
    const r = await handle(post({ protocol: "box", duration_seconds: 10 }), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
  });

  it("lists protocols with their total length", async () => {
    const r = await handle(new Request("https://x/api/calm/protocols"), env());
    const body = (await r.json()) as { protocols: Array<{ id: string; total_seconds: number }> };
    expect(body.protocols.map((p) => [p.id, p.total_seconds])).toEqual([
      ["box", 128], ["4-7-8", 57], ["physiological_sigh", 117], ["coherent", 297],
    ]);
  });

  it("defaults the trigger to manual", () => {
    const v = validateCalmSession({ protocol: "4-7-8", duration_seconds: 57 });
    expect(v).toEqual({ ok: true, value: { protocol: "4-7-8", variant: null, trigger: "manual", duration_seconds: 57, mood_before: null, mood_after: null } });
  });
});
