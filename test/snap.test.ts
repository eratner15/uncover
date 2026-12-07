import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleSnap } from "../src/snap";
import { catchLine, cleanSignals } from "../src/shared/snap";
import { actionFromKey, parseReply, STARTERS } from "../src/shared/coach";
import { decryptField, importKey } from "../src/crypto";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 11)));
const WED = new Date("2026-12-09T17:00:00Z"); // Wednesday noon in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ENCRYPTION_KEY: KEY, ...extra });
async function call(e: Env, body?: unknown, now = WED) {
  const req = body === undefined ? new Request("https://x/api/snap") : new Request("https://x/api/snap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleSnap(req, e, new URL("https://x/api/snap"), { now: () => now }))!;
  return { status: r.status, body: (await r.json()) as any };
}

describe("snap kit logic", () => {
  it("counts catches only, in plain words", () => {
    expect(catchLine(0)).toBe("Every pause counts.");
    expect(catchLine(1)).toBe("1 catch this week.");
    expect(catchLine(4)).toBe("4 catches this week.");
    expect(cleanSignals(["hot_face", "hot_face", "x", 3])).toEqual(["hot_face"]);
  });
  it("the coach can offer the Snap kit, and has a snap quick start", () => {
    expect(parseReply("Slow down first.\nACTION: snap", new Set()).action).toEqual({ kind: "snap" });
    expect(actionFromKey("snap")).toEqual({ kind: "snap" });
    expect(STARTERS.some((s) => s.key === "snap")).toBe(true);
  });
});

describe("snap kit API", () => {
  it("logs a catch with body signals and an encrypted note", async () => {
    const e = env();
    const r = await call(e, { kind: "about_to", signals: ["hot_face", "tight_jaw"], choice: "say_second", tipp: "cold_water", note: "Email from the vendor again", seconds: 48, from: "home" });
    expect(r.body).toMatchObject({ ok: true, note_saved: true, caught: 1, after: 0, line: "1 catch this week." });
    const row = await e.DB.prepare(`SELECT kind, signals, choice, tipp, note_enc, seconds, from_screen FROM snap_events`).first<any>();
    expect(row).toMatchObject({ kind: "about_to", signals: '["hot_face","tight_jaw"]', choice: "say_second", tipp: "cold_water", seconds: 48, from_screen: "home" });
    expect(row.note_enc).not.toContain("vendor");
    expect(await decryptField(await importKey(KEY), row.note_enc)).toBe("Email from the vendor again");
  });

  it("a use after a snap is logged but never counted as a catch or shown as a failure", async () => {
    const e = env();
    await call(e, { kind: "after", seconds: 30 });
    const g = await call(e);
    expect(g.body).toMatchObject({ caught: 0, after: 1, line: "Every pause counts.", stock_line: "Give me a second." });
  });

  it("counts from Monday in his time zone", async () => {
    const e = env();
    await call(e, { kind: "about_to", seconds: 20 }, new Date("2026-12-06T23:00:00Z")); // Sunday evening
    await call(e, { kind: "about_to", seconds: 20 }, new Date("2026-12-07T14:00:00Z")); // Monday morning
    expect((await call(e, undefined, WED)).body.caught).toBe(1);
  });

  it("no key: the note is dropped, the catch still counts", async () => {
    const e = env({ ENCRYPTION_KEY: undefined });
    const r = await call(e, { kind: "about_to", note: "He cut me off", seconds: 10 });
    expect(r.body).toMatchObject({ note_saved: false, caught: 1 });
    expect((await e.DB.prepare(`SELECT note_enc FROM snap_events`).first<any>()).note_enc).toBeNull();
  });

  it("crisis words in the note (harm to self or others): care card, nothing stored", async () => {
    for (const note of ["I want to hurt him", "I could kill myself"]) {
      const e = env();
      const r = await call(e, { kind: "about_to", note, seconds: 10 });
      expect(r.body.crisis).toBeTruthy();
      expect(await e.DB.prepare(`SELECT * FROM snap_events`).first()).toBeNull();
    }
  });

  it("refuses bad input", async () => {
    const e = env();
    expect((await call(e, { kind: "angry" })).status).toBe(400);
    expect((await call(e, { kind: "about_to", choice: "yell" })).status).toBe(400);
    expect((await call(e, { kind: "about_to", tipp: "punch" })).status).toBe(400);
    expect((await call(e, { kind: "about_to", seconds: -1 })).status).toBe(400);
  });
});
