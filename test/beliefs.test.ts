import { describe, expect, it } from "vitest";
import { applyAnswer, canRaise, isFact, nextUnknown, presentBelief, type Belief } from "../src/beliefs";

const base = (o: Partial<Belief>): Belief => ({ subject: "pattern", statement: "Travel days drop follow-through.", confidence: "inferred", evidence: [], status: "unconfirmed", ...o });
const NOW = "2026-12-05T12:00:00.000Z";

describe("belief confidence rules", () => {
  it("never treats an unconfirmed inferred belief as fact", () => {
    expect(isFact(base({}))).toBe(false);
    expect(isFact(base({ confidence: "unknown" }))).toBe(false);
  });

  it("treats stated and observed beliefs as fact unless rejected", () => {
    expect(isFact(base({ confidence: "stated" }))).toBe(true);
    expect(isFact(base({ confidence: "observed" }))).toBe(true);
    expect(isFact(base({ confidence: "stated", status: "rejected" }))).toBe(false);
  });

  it("always shows inferred beliefs as 'I think'", () => {
    expect(presentBelief(base({}))).toBe("I think: Travel days drop follow-through.");
    expect(presentBelief(base({ confidence: "stated" }))).toBe("Travel days drop follow-through.");
  });

  it("'Yes' confirms and stamps last_confirmed_at", () => {
    const b = applyAnswer(base({}), "yes", NOW);
    expect(b.status).toBe("confirmed");
    expect(b.last_confirmed_at).toBe(NOW);
    expect(isFact(b)).toBe(true);
    expect(presentBelief(b)).not.toMatch(/^I think/);
  });

  it("'Not quite' needs a correction and makes it stated", () => {
    expect(() => applyAnswer(base({}), "not_quite", NOW)).toThrow();
    const b = applyAnswer(base({}), "not_quite", NOW, "Only international travel days.");
    expect(b.statement).toBe("Only international travel days.");
    expect(b.confidence).toBe("stated");
    expect(b.status).toBe("corrected");
  });

  it("'No' rejects, and a rejected belief is not raised again without new evidence", () => {
    const b = applyAnswer(base({}), "no", NOW);
    expect(b.status).toBe("rejected");
    expect(canRaise(b)).toBe(false);
    expect(canRaise({ ...b, latest_evidence_at: "2026-12-01T00:00:00.000Z" })).toBe(false);
    expect(canRaise({ ...b, latest_evidence_at: "2026-12-06T00:00:00.000Z" })).toBe(true);
  });

  it("the interviewer picks the open unknown with the highest value", () => {
    const pick = nextUnknown([
      base({ confidence: "unknown", statement: "a", value_score: 0.5 }),
      base({ confidence: "unknown", statement: "b", value_score: 0.9 }),
      base({ confidence: "unknown", statement: "c", value_score: 0.99, status: "confirmed" }),
      base({ confidence: "inferred", statement: "d", value_score: 1 }),
    ]);
    expect(pick?.statement).toBe("b");
  });
});
