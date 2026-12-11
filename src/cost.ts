// Monthly model cost for the Settings "Model cost" card (M10 item 5). Pure, so the shape is unit-tested.
import { BUDGET_STOP_FRACTION } from "./llm";

export interface CostSummary {
  month_to_date_usd: number;
  cap_usd: number | null;
  stop_at_usd: number | null;
  /** Cap minus spend, never below 0. Null when no cap is set. */
  remaining_usd: number | null;
  /** True when spend reached the 80% stop: paid model calls stop until the next month. */
  stopped: boolean;
  /** The UTC month the spend counts in, "YYYY-MM". */
  month: string;
}

export function costSummary(spent: number, cap: number | null, now: Date = new Date()): CostSummary {
  const stopAt = cap === null ? null : cap * BUDGET_STOP_FRACTION;
  return {
    month_to_date_usd: spent,
    cap_usd: cap,
    stop_at_usd: stopAt,
    remaining_usd: cap === null ? null : Math.max(0, cap - spent),
    stopped: stopAt !== null && spent >= stopAt,
    month: now.toISOString().slice(0, 7),
  };
}
