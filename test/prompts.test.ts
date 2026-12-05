import { describe, expect, it } from "vitest";
import { COACH_RULES, renderContextPack, CONTEXT_PACK_KEYS } from "../src/prompts";
import { COACH_SYSTEM_TEMPLATE } from "../src/generated/prompts";

describe("coach system prompt", () => {
  it("contains every section 3 safety rule", () => {
    for (const needle of [
      "never diagnoses",
      "medication doses",
      "formal ADHD evaluation",
      "988",
      "trusted person",
      "Draft only",
      "No investment advice",
      "LCS client data",
      "No flattery",
      "screener, not a diagnosis",
    ]) expect(COACH_RULES).toContain(needle);
  });

  it("follows the copy rules: no em dashes", () => {
    expect(COACH_SYSTEM_TEMPLATE).not.toContain("—");
  });

  it("keeps every context pack placeholder in the template", () => {
    for (const k of CONTEXT_PACK_KEYS) expect(COACH_SYSTEM_TEMPLATE).toContain(`{{${k}}}`);
  });

  it("renders missing context sections as '(none yet)'", () => {
    const out = renderContextPack({ active_threads: "Portico" });
    expect(out).toContain("## active_threads\nPortico");
    expect(out).toContain("## stalled_threads\n(none yet)");
    expect(COACH_RULES).not.toContain("{{");
  });
});
