import { describe, expect, it } from "vitest";
import { costSummary } from "../src/cost";

const now = new Date("2026-12-11T10:00:00Z");

describe("costSummary (Settings model cost card)", () => {
  it("keeps the old fields and adds what is left, the stop flag and the month", () => {
    expect(costSummary(5, 25, now)).toEqual({
      month_to_date_usd: 5, cap_usd: 25, stop_at_usd: 20, remaining_usd: 20, stopped: false, month: "2026-12",
    });
  });

  it("flags the stop at 80% of the cap", () => {
    expect(costSummary(19.99, 25, now).stopped).toBe(false);
    expect(costSummary(20, 25, now).stopped).toBe(true);
  });

  it("never shows less than zero left", () => {
    expect(costSummary(30, 25, now).remaining_usd).toBe(0);
  });

  it("has no cap, stop or remainder when MONTHLY_BUDGET_USD is not set", () => {
    expect(costSummary(1.5, null, now)).toMatchObject({ cap_usd: null, stop_at_usd: null, remaining_usd: null, stopped: false });
  });
});
