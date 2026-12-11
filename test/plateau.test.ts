import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { encryptField, importKey } from "../src/crypto";
import { handlePlateau, plateauWeeks } from "../src/plateau";
import { handleReview } from "../src/review";
import { coachContext } from "../src/coach";
import { runEveningPush } from "../src/push/evening";
import { detectPlateau, plateauContextLine, plateauWindows, windowOf, type PlateauWeek } from "../src/shared/plateau";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z"); // Monday 2026-12-07, 4 PM in New York
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 11)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = async (e: Env, path: string, body?: unknown) => {
  const req = new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const url = new URL(req.url);
  const res = (await handlePlateau(req, e, url, { now: () => NOW })) ?? (await handleReview(req, e, url, { now: () => NOW }));
  return (await res!.json()) as any;
};

const wk = (over: Partial<PlateauWeek> = {}): PlateauWeek => ({
  from: "2026-11-17", use: 8, uses: { mornings: 4, evenings: 2, focus: 0, calm: 2, resets: 0, snap: 0 }, calm_lift: 0.2, late: 6, closed: 0, catches: 0, ...over,
});

describe("plateau rules (section 1A.4)", () => {
  it("three 7-day windows end today", () => {
    expect(plateauWindows("2026-12-07")).toEqual(["2026-11-17", "2026-11-24", "2026-12-01"]);
    expect(windowOf("2026-11-16", "2026-12-07")).toBe(-1);
    expect(windowOf("2026-11-17", "2026-12-07")).toBe(0);
    expect(windowOf("2026-11-30", "2026-12-07")).toBe(1);
    expect(windowOf("2026-12-07", "2026-12-07")).toBe(2);
    expect(windowOf("2026-12-08", "2026-12-07")).toBe(-1);
  });

  it("steady use and flat benefit is a plateau, with a change and a rest proposal", () => {
    const p = detectPlateau([wk(), wk(), wk()]);
    expect(p.state).toBe("plateau");
    expect(p.line).toBe("You used the app steadily for 3 weeks, but the benefit is flat.");
    expect(p.signals).toEqual(["Calm breaks did not lift your mood more.", "Switches did not get more on time.", "No thread closed."]);
    expect(p.proposal!.change).toMatch(/^I think the morning launch/); // most used ritual
    expect(p.proposal!.rest).toMatch(/7 days. Nothing is lost/);
  });

  it("any benefit that moved is not a plateau", () => {
    expect(detectPlateau([wk({ calm_lift: 0.1 }), wk(), wk({ calm_lift: 0.8 })]).state).toBe("moving");
    expect(detectPlateau([wk({ late: 12 }), wk(), wk({ late: 4 })]).signals).toEqual(["Switches got about 8 minutes more on time."]);
    expect(detectPlateau([wk(), wk({ closed: 1 }), wk()]).signals).toEqual(["You closed a thread."]);
    expect(detectPlateau([wk({ catches: 1 }), wk(), wk({ catches: 3 })]).state).toBe("moving");
    // Calm breaks that still lift mood by 1 or more are working, even when the lift is flat.
    expect(detectPlateau([wk({ calm_lift: 1.5 }), wk({ calm_lift: 1.5 }), wk({ calm_lift: 1.5 })]).state).toBe("moving");
  });

  it("no plateau without steady use", () => {
    expect(detectPlateau([wk({ use: 0 }), wk({ use: 0 }), wk({ use: 0 })]).state).toBe("too_new");
    expect(detectPlateau([wk({ use: 2 }), wk(), wk()]).state).toBe("too_new");
    expect(detectPlateau([wk(), wk({ use: 1 }), wk()]).state).toBe("unsteady");
    expect(detectPlateau([wk({ use: 20 }), wk({ use: 6 }), wk({ use: 8 })]).state).toBe("unsteady");
  });

  it("plain words: no streak, no score, never shame", () => {
    const p = detectPlateau([wk(), wk(), wk()]);
    for (const s of [p.line, ...p.signals, p.proposal!.change, p.proposal!.rest]) {
      expect(s).not.toMatch(/streak|in a row|points|score|fail|lazy|should have/i);
      expect(s).not.toMatch(/—/);
    }
  });

  it("coach line: once before a choice, support after a change, quiet after keep", () => {
    const p = detectPlateau([wk(), wk(), wk()]);
    expect(plateauContextLine(p, null, null)).toMatch(/Say it plainly once.*Do not nag/);
    expect(plateauContextLine(p, { choice: "change", week: "2026-W49" }, null)).toMatch(/he chose a change/);
    expect(plateauContextLine(p, { choice: "keep", week: "2026-W49" }, null)).toBe("");
    expect(plateauContextLine(null, null, "2026-12-14")).toMatch(/Rest week until 2026-12-14/);
  });
});

async function seedPlateau(e: Env): Promise<void> {
  const k = await importKey(KEY);
  // 3 weeks, each: 3 mornings, 1 evening review, 1 calm break with a flat 0 lift, 1 switch 6 minutes late.
  for (const start of ["2026-11-18", "2026-11-25", "2026-12-02"]) {
    const d = new Date(`${start}T12:00:00Z`);
    for (let i = 0; i < 3; i++) {
      const day = new Date(d.getTime() + i * 86400000).toISOString().slice(0, 10);
      await e.DB.prepare(`INSERT INTO checkins (type, date) VALUES ('morning', ?)`).bind(day).run();
    }
    await e.DB.prepare(`INSERT INTO evening_reviews (date, rose) VALUES (?, 'ok')`).bind(start).run();
    await e.DB.prepare(`INSERT INTO calm_sessions (protocol, trigger, mood_before_enc, mood_after_enc, created_at) VALUES ('box', 'manual', ?, ?, ?)`)
      .bind(await encryptField(k, "3"), await encryptField(k, "3"), `${start}T15:00:00Z`).run();
    await e.DB.prepare(`INSERT INTO transitions (label, planned_at, delta_minutes) VALUES ('Calendar event', ?, 6)`).bind(`${start}T14:00:00Z`).run();
  }
}

describe("plateau API, review, coach and rest week", () => {
  it("reads weekly counts and decrypts calm moods only to average the lift", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seedPlateau(e);
    const w = await plateauWeeks(e, NOW);
    expect(w.map((x) => x.use)).toEqual([5, 5, 5]);
    expect(w.map((x) => x.calm_lift)).toEqual([0, 0, 0]);
    expect(w.map((x) => x.late)).toEqual([6, 6, 6]);
    const p = await call(e, "/api/plateau");
    expect(p.state).toBe("plateau");
    expect(p.choice).toBeNull();
  });

  it("the review shows it, the coach hears it, a rest choice pauses pings and Home can end it", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seedPlateau(e);
    const r = await call(e, "/api/review");
    expect(r.plateau).toMatchObject({ state: "plateau", ask: true });
    expect(r.plateau.weeks).toBeUndefined(); // weekly numbers stay on the server
    const { pack } = await coachContext(e, NOW);
    expect(pack).toMatch(/Plateau: You used the app steadily/);
    // Plain read without a key names it.
    const read = await call(e, "/api/review/read", {});
    expect(read.read.observations[2]).toMatch(/^I think it is time for a change or a rest/);
    const done = await call(e, "/api/review/done", { plateau: "rest" });
    expect(done.plateau).toBe("rest");
    expect(await e.DB.prepare(`SELECT week, state, choice FROM plateau_checks`).first()).toEqual({ week: "2026-W49", state: "plateau", choice: "rest" });
    expect((await call(e, "/api/plateau/rest")).rest_until).toBe("2026-12-14");
    expect((await call(e, "/api/review")).plateau.ask).toBe(false);
    expect((await coachContext(e, NOW)).pack).toMatch(/Rest week until 2026-12-14/);
    // Evening ping stays quiet during the rest week (NOW's evening, 9:10 PM New York).
    expect(await runEveningPush(e, new Date("2026-12-08T02:10:00Z"))).toBe("resting");
    expect((await call(e, "/api/plateau/end-rest", {})).ok).toBe(true);
    expect((await call(e, "/api/plateau/rest")).rest_until).toBeNull();
    expect(await runEveningPush(e, new Date("2026-12-08T02:10:00Z"))).not.toBe("resting");
  });

  it("a bad choice or a week with no plateau stores nothing", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seedPlateau(e);
    expect((await call(e, "/api/review/done", { plateau: "nap" })).plateau).toBeNull();
    const fresh = env();
    expect((await call(fresh, "/api/review/done", { plateau: "rest" })).plateau).toBeNull();
    expect(await fresh.DB.prepare(`SELECT COUNT(*) AS n FROM plateau_checks`).first()).toEqual({ n: 0 });
    expect((await call(fresh, "/api/plateau/rest")).rest_until).toBeNull();
  });
});
