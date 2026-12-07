import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleCatch } from "../src/catchlog";
import { handleSnap } from "../src/snap";
import { weekStats } from "../src/review";
import { catchSummary } from "../src/shared/snap";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 21)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ENCRYPTION_KEY: KEY, ...extra });
const at = (iso: string) => new Date(iso);
async function tap(e: Env, day: unknown, now: Date) {
  const r = (await handleCatch(new Request("https://x/api/catch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day }) }), e, new URL("https://x/api/catch"), { now: () => now }))!;
  return { status: r.status, body: (await r.json()) as any };
}

describe("daily catch log", () => {
  it("plain summary: catches first, no score, no streak", () => {
    expect(catchSummary({ caught: 2, caught_early: 1, snapped: 1, calm: 3, kit_catches: 2 })).toBe("3 days you caught it (1 early), 2 catches with the Snap kit, 3 calm days, 1 day you snapped.");
    expect(catchSummary({ caught: 1, caught_early: 0, snapped: 0, calm: 0, kit_catches: 0 })).toBe("1 day you caught it.");
    expect(catchSummary({ caught: 0, caught_early: 0, snapped: 2, calm: 0, kit_catches: 0 })).not.toMatch(/streak|%|score|fail/i);
  });

  it("saves one encrypted tap per evening; a redo replaces it", async () => {
    const e = env();
    const night = at("2026-12-08T02:30:00Z"); // 9:30 PM Monday in New York
    expect((await tap(e, "snapped", night)).body).toMatchObject({ ok: true, saved: true, date: "2026-12-07" });
    await tap(e, "caught", night);
    const rows = (await e.DB.prepare(`SELECT date, day_enc FROM catch_log`).all<any>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0].day_enc).not.toContain("caught");
  });

  it("no key: nothing stored, and the reply says so", async () => {
    const e = env({ ENCRYPTION_KEY: undefined });
    expect((await tap(e, "calm", at("2026-12-08T02:30:00Z"))).body).toMatchObject({ ok: true, saved: false });
    expect(await e.DB.prepare(`SELECT * FROM catch_log`).first()).toBeNull();
  });

  it("refuses an unknown value", async () => {
    expect((await tap(env(), "furious", at("2026-12-08T02:30:00Z"))).status).toBe(400);
  });

  it("weekly review counts evening taps and Snap kit catches as plain counts", async () => {
    const e = env();
    await tap(e, "caught_early", at("2026-12-04T02:30:00Z"));
    await tap(e, "caught", at("2026-12-05T02:30:00Z"));
    await tap(e, "snapped", at("2026-12-06T02:30:00Z"));
    await tap(e, "calm", at("2026-12-07T02:30:00Z"));
    await handleSnap(new Request("https://x/api/snap", { method: "POST", body: JSON.stringify({ kind: "about_to", seconds: 30 }) }), e, new URL("https://x/api/snap"), { now: () => at("2026-12-06T15:00:00Z") });
    const s = await weekStats(e, at("2026-12-07T15:00:00Z"));
    expect(s.catches).toMatchObject({ caught: 1, caught_early: 1, snapped: 1, calm: 1, kit_catches: 1 });
    expect(s.catches.line).toBe("2 days you caught it (1 early), 1 catch with the Snap kit, 1 calm day, 1 day you snapped.");
  });
});
