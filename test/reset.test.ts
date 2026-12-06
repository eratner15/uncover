import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import { decryptField, importKey } from "../src/crypto";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1)));
const env = (key?: string): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ENCRYPTION_KEY: key });
const post = (e: Env, body: unknown) =>
  handle(new Request("https://x/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e);
const full = { spiral: "too_many", body_action: "water", next: "focus", loud_before: 4, loud_after: 2, seconds: 210, from: "home" };

describe("reset", () => {
  it("logs a reset and stores loudness only encrypted", async () => {
    const e = env(KEY);
    const r = await post(e, full);
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ loudness_saved: true });
    const row = await e.DB.prepare(`SELECT * FROM reset_sessions`).first<Record<string, string>>();
    expect(row).toMatchObject({ spiral: "too_many", body_action: "water", next: "focus", seconds: 210, from_screen: "home" });
    expect(row!.loud_before_enc).toMatch(/^v1:/);
    expect(await decryptField(await importKey(KEY), row!.loud_before_enc!)).toBe("4");
  });

  it("drops loudness, never stores it plain, when there is no key", async () => {
    const e = env();
    expect(await (await post(e, full)).json()).toMatchObject({ loudness_saved: false });
    const row = await e.DB.prepare(`SELECT loud_before_enc, loud_after_enc FROM reset_sessions`).first();
    expect(row).toEqual({ loud_before_enc: null, loud_after_enc: null });
  });

  it("has no column for what Evan says, and ignores extra fields", async () => {
    const e = env(KEY);
    await post(e, { ...full, text: "secret spiral words" });
    const cols = (await e.DB.prepare(`PRAGMA table_info(reset_sessions)`).all<{ name: string }>()).results.map((c) => c.name);
    expect(cols.some((c) => /text|note|words/.test(c))).toBe(false);
    const dump = JSON.stringify((await e.DB.prepare(`SELECT * FROM reset_sessions`).all()).results);
    expect(dump).not.toContain("secret spiral words");
  });

  it("refuses bad input", async () => {
    const e = env(KEY);
    expect((await post(e, { ...full, spiral: "doom" })).status).toBe(400);
    expect((await post(e, { ...full, seconds: -1 })).status).toBe(400);
    expect((await post(e, null)).status).toBe(400);
    expect((await post(e, { seconds: 30 })).status).toBe(201); // closed early: only time is known
  });
});
