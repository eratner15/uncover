// M1 item 8: crisis protocol on every free-text path that stores text.
import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import { crisisCheck } from "../src/evening/parse";
import { suggestsCrisis } from "../src/shared/crisis";
import type { Env } from "../src/env";

const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const post = async (e: Env, path: string, body: unknown) =>
  (await handle(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e)).json() as Promise<any>;
const CRISIS = "honestly I want to die";

describe("crisis protocol (item 8)", () => {
  it("First Uncover: a correction with crisis words is not stored, the card stays, care and 988 come back", async () => {
    const e = env();
    const s = await post(e, "/api/onboarding", { action: "arrive" });
    const id = s.belief.id;
    const r = await post(e, "/api/onboarding", { action: "belief", id, answer: "not_quite", text: CRISIS });
    expect(r.crisis.call).toBe("tel:988");
    expect(r.belief.id).toBe(id);
    const row = await e.DB.prepare(`SELECT status, evidence FROM beliefs WHERE id = ?`).bind(id).first<{ status: string; evidence: string }>();
    expect(row!.status).toBe("unconfirmed");
    expect(row!.evidence).not.toContain("die");
    const log = await e.DB.prepare(`SELECT job, error FROM run_log WHERE job = 'crisis_protocol'`).all();
    expect(log.results).toEqual([{ job: "crisis_protocol", error: null }]);
  });

  it("Feedback: a crisis note is not stored", async () => {
    const e = env();
    const r = await post(e, "/api/feedback", { kind: "bug", text: CRISIS, screen: "home", context: {} });
    expect(r.crisis.text).toBe("sms:988");
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM app_feedback`).first<{ n: number }>())!.n).toBe(0);
  });

  it("ordinary text still saves", async () => {
    const e = env();
    const s = await post(e, "/api/onboarding", { action: "arrive" });
    const r = await post(e, "/api/onboarding", { action: "belief", id: s.belief.id, answer: "not_quite", text: "Cafecito is less. This deadline is killing me." });
    expect(r.crisis).toBeUndefined();
    expect(r.belief.id).not.toBe(s.belief.id);
  });

  it("one word list: the evening check and the shared check agree", () => {
    for (const t of [CRISIS, "I'm going to die", "no point in living", "I want to end my life", "I don't want to be here", "plan the launch", "kill the feature"]) {
      expect(crisisCheck(t)).toBe(suggestsCrisis(t));
    }
    expect(suggestsCrisis("kill the feature")).toBe(false);
  });
});

describe("crisis protocol: focus park", () => {
  it("parks nothing", async () => {
    const e = env();
    const r = await post(e, "/api/focus/park", { text: "I want to end my life" });
    expect(r.crisis.call).toBe("tel:988");
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM idea_inbox`).first<{ n: number }>())!.n).toBe(0);
  });
});
