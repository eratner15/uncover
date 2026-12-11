import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { saveMorning } from "../src/morning";
import { frictionLine, frictionReview, type FrictionRow } from "../src/shared/review";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-04T22:00:00Z"); // Friday 5 PM in New York, local date 2026-12-04
const rows = (flow: string, dates: string[], skipped: boolean[], secs = 40): FrictionRow[] =>
  dates.map((date, i) => ({ flow, date, skipped: skipped[i] ? 1 : 0, completion_seconds: skipped[i] ? null : secs }));
const THIS = ["2026-11-28", "2026-11-30", "2026-12-02", "2026-12-04"];
const LAST = ["2026-11-21", "2026-11-23", "2026-11-25", "2026-11-27"];

describe("friction review rules", () => {
  it("flags a flow skipped more than 40% in both weeks", () => {
    const f = frictionReview([...rows("evening_review", THIS, [true, true, false, false]), ...rows("evening_review", LAST, [true, true, true, false])], "2026-12-04");
    expect(f[0]).toMatchObject({ flow: "evening_review", label: "Evening review", flagged: true, this_week: { runs: 4, skips: 2, rate: 0.5 }, last_week: { runs: 4, skips: 3, rate: 0.75 }, median_seconds: 40 });
    expect(frictionLine(f[0]!)).toBe("Evening review: skipped 2 of 4 (50%), about 40 s. Last week 75% too.");
  });
  it("does not flag one bad week, exactly 40%, or too few runs", () => {
    const oneWeek = frictionReview([...rows("frozen", THIS, [true, true, true, true]), ...rows("frozen", LAST, [false, false, false, false])], "2026-12-04");
    expect(oneWeek[0]!.flagged).toBe(false);
    const forty = frictionReview([...rows("focus", [...THIS, "2026-12-03"], [true, true, false, false, false]), ...rows("focus", [...LAST, "2026-11-26"], [true, true, false, false, false])], "2026-12-04");
    expect(forty[0]!.flagged).toBe(false);
    const few = frictionReview([...rows("focus", THIS.slice(0, 2), [true, true]), ...rows("focus", LAST.slice(0, 2), [true, true])], "2026-12-04");
    expect(few[0]!.flagged).toBe(false);
  });
  it("ignores rows older than 2 weeks and names unknown flows plainly", () => {
    const f = frictionReview([...rows("new_flow", ["2026-11-01"], [true]), ...rows("new_flow", ["2026-12-04"], [false], 200)], "2026-12-04");
    expect(f[0]).toMatchObject({ label: "New flow", this_week: { runs: 1 }, last_week: { runs: 0 } });
    expect(frictionLine(f[0]!)).toBe("New flow: 1 of 1 done, about 3 min.");
  });
});

describe("friction review in the weekly review API", () => {
  const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
  const call = async (e: Env, path: string, body?: unknown) => {
    const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const r = (await handleReview(req, e, new URL(`https://x${path}`), { now: () => NOW, calendarFetch: async () => "" }))!;
    return (await r.json()) as any;
  };
  const seed = async (e: Env, list: FrictionRow[]) => {
    for (const r of list) await e.DB.prepare(`INSERT INTO friction_metrics (flow, completion_seconds, skipped, date) VALUES (?, ?, ?, ?)`).bind(r.flow, r.completion_seconds, r.skipped, r.date).run();
  };

  it("lists flows, stores verdicts for flagged ones only, and cutting the evening review turns its ping off", async () => {
    const e = env();
    await seed(e, [
      ...rows("evening_review", THIS, [true, true, true, false]), ...rows("evening_review", LAST, [true, true, false, false]).map((r, i) => (i === 2 ? { ...r, skipped: 1 } : r)),
      ...rows("frozen", THIS, [false, false, false, false]),
    ]);
    const s = await call(e, "/api/review");
    expect(s.friction.map((f: any) => [f.flow, f.flagged])).toEqual([["evening_review", true], ["frozen", false]]);
    await call(e, "/api/review/read", {});
    const d = await call(e, "/api/review/done", { accept_experiment: false, friction: { evening_review: "cut", frozen: "cut", bogus: "keep" } });
    expect(d.cut).toEqual(["evening_review"]);
    const v = await e.DB.prepare(`SELECT week, flow, verdict, skip_rate FROM friction_verdicts`).all<any>();
    expect(v.results).toEqual([{ week: s.week, flow: "evening_review", verdict: "cut", skip_rate: 0.75 }]);
    expect(await e.DB.prepare(`SELECT value FROM app_settings WHERE key = 'evening_push'`).first("value")).toBe("off");
  });

  it("keep or change is stored and leaves the ping on; a bad verdict is ignored", async () => {
    const e = env();
    await seed(e, [...rows("evening_review", THIS, [true, true, true, true]), ...rows("evening_review", LAST, [true, true, true, true])]);
    await call(e, "/api/review/read", {});
    const d = await call(e, "/api/review/done", { friction: { evening_review: "change" } });
    expect(d.cut).toEqual([]);
    expect(await e.DB.prepare(`SELECT verdict FROM friction_verdicts`).first("verdict")).toBe("change");
    expect(await e.DB.prepare(`SELECT value FROM app_settings WHERE key = 'evening_push'`).first("value")).toBe("on");
    const e2 = env();
    await seed(e2, [...rows("evening_review", THIS, [true, true, true, true]), ...rows("evening_review", LAST, [true, true, true, true])]);
    await call(e2, "/api/review/read", {});
    await call(e2, "/api/review/done", { friction: { evening_review: "delete everything" } });
    expect(await e2.DB.prepare(`SELECT COUNT(*) AS n FROM friction_verdicts`).first("n")).toBe(0);
  });

  it("morning launch logs friction once a day", async () => {
    const e = env();
    await saveMorning(e, NOW, { energy: 3, top_three: ["a"], seconds: 42 });
    await saveMorning(e, new Date(NOW.getTime() + 60000), { energy: 4, top_three: ["a", "b"], seconds: 50 });
    const r = await e.DB.prepare(`SELECT flow, completion_seconds, skipped, date FROM friction_metrics`).all<any>();
    expect(r.results).toEqual([{ flow: "morning_launch", completion_seconds: 42, skipped: 0, date: "2026-12-04" }]);
  });
});
