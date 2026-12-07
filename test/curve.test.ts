import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleCurve } from "../src/curve";
import { buildCurve, curveLine, CURVE_WEEKS, weekStart } from "../src/shared/curve";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z"); // Monday 2026-12-07 in New York
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const get = async (e: Env) => (await (await handleCurve(new Request("https://x/api/curve"), e, new URL("https://x/api/curve"), { now: () => NOW }))!.json()) as any;

describe("Compounding Curve rules", () => {
  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
  });

  it("cumulative by week; a week with nothing stays flat, never drops", () => {
    const c = buildCurve(["2026-11-16", "2026-11-17", "2026-12-01", "2026-12-07"], "2026-12-07");
    expect(c.points).toEqual([
      { week: "2026-11-16", total: 2 }, { week: "2026-11-23", total: 2 }, { week: "2026-11-30", total: 3 }, { week: "2026-12-07", total: 4 },
    ]);
    expect(c.total).toBe(4);
    expect(c.this_week).toBe(1);
  });

  it("the highest total ever shown is a floor, so a deleted row never makes it drop", () => {
    const c = buildCurve(["2026-12-01"], "2026-12-07", 5);
    expect(c.total).toBe(5);
    for (let i = 1; i < c.points.length; i++) expect(c.points[i]!.total).toBeGreaterThanOrEqual(c.points[i - 1]!.total);
  });

  it("shows at most 26 weeks; older outcomes are in the first point", () => {
    const old = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 5 + i * 7)).toISOString().slice(0, 10));
    const c = buildCurve(old, "2026-12-07");
    expect(c.points).toHaveLength(CURVE_WEEKS);
    expect(c.total).toBe(40);
    expect(c.points[0]!.total).toBeGreaterThan(1);
  });

  it("no data: one flat point at zero; future dates do not count", () => {
    expect(buildCurve(["2027-01-01"], "2026-12-07")).toEqual({ points: [{ week: "2026-12-07", total: 0 }], total: 0, this_week: 0 });
  });

  it("plain words, no streak", () => {
    expect(curveLine(1, 0)).toBe("1 outcome so far.");
    expect(curveLine(42, 3)).toBe("42 outcomes so far, 3 added this week.");
    expect(curveLine(42, 3)).not.toMatch(/streak|day in a row|points/i);
  });
});

describe("Compounding Curve API", () => {
  it("counts check-ins, evening reviews, wins, closed threads and Snap kit catches; skips and merges do not count", async () => {
    const e = env();
    await e.DB.exec(`
      INSERT INTO checkins (type, date) VALUES ('morning', '2026-12-01'), ('morning', '2026-12-07');
      INSERT INTO checkins (type, date, skipped) VALUES ('morning', '2026-12-02', 1);
      INSERT INTO evening_reviews (date) VALUES ('2026-12-01');
      INSERT INTO evening_reviews (date, skipped) VALUES ('2026-12-02', 1);
      INSERT INTO wins (date, text) VALUES ('2026-12-03', 'Shipped');
      INSERT INTO snap_events (kind, created_at) VALUES ('about_to', '2026-12-04T15:00:00Z'), ('after', '2026-12-04T16:00:00Z');
    `);
    await e.DB.prepare(`UPDATE threads SET status = 'done', updated_at = '2026-12-05T12:00:00Z' WHERE id = (SELECT MIN(id) FROM threads WHERE domain != 'Self')`).run();
    const c = await get(e);
    expect(Object.fromEntries(c.kinds.map((k: any) => [k.key, k.count]))).toEqual({ checkins: 2, evenings: 1, wins: 1, closed: 1, catches: 1 });
    expect(c.total).toBe(6);
    expect(c.this_week).toBe(1);
    expect(c.line).toBe("6 outcomes so far, 1 added this week.");
  });

  it("never drops: removing a win keeps the total", async () => {
    const e = env();
    await e.DB.exec(`INSERT INTO wins (date, text) VALUES ('2026-12-03', 'a'), ('2026-12-04', 'b');`);
    expect((await get(e)).total).toBe(2);
    await e.DB.exec(`DELETE FROM wins WHERE text = 'b';`);
    expect((await get(e)).total).toBe(2);
  });
});
