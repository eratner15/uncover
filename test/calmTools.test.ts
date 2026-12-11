import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { handle } from "../src/index";
import {
  BODY_ZONES, CARDS, ENERGY_AREAS, GROUNDING, GROUNDING_TOTAL, MEDITATIONS, MEDITATION_ORDER, PAUSE_CHOICES,
  calmHelps, calmHelpsLine, calmLabel, isHardThread, lowestEnergy, meditationAt, resolveMeditation, whyPrompt,
} from "../src/shared/calmTools";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const post = (body: unknown) =>
  new Request("https://x/api/calm/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Every line Evan reads in the v2 tools. */
function allCopy(): string[] {
  const out: string[] = [];
  for (const m of Object.values(MEDITATIONS)) out.push(m.intro, ...m.cues.map((c) => c.text));
  for (const g of GROUNDING) out.push(g.prompt, g.hint);
  for (const c of Object.values(CARDS)) out.push(c.when);
  for (const c of PAUSE_CHOICES) out.push(c.label, c.line);
  for (const a of ENERGY_AREAS) out.push(a.low);
  for (const z of BODY_ZONES) out.push(z.cue);
  return out;
}

describe("guided meditations", () => {
  it("match section 9.1 lengths: 90 s reset, 3 min settle, 5 min wind-down", () => {
    expect(MEDITATION_ORDER.map((id) => MEDITATIONS[id].totalSec)).toEqual([90, 180, 300]);
    for (const m of Object.values(MEDITATIONS)) {
      expect(m.cues[0]!.atSec).toBe(0);
      const at = m.cues.map((c) => c.atSec);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      expect(at[at.length - 1]!).toBeLessThan(m.totalSec);
    }
  });

  it("shows each cue from its time on and ends on time", () => {
    const m = MEDITATIONS.reset_90;
    expect(meditationAt(m, 0).text).toBe(m.cues[0]!.text);
    expect(meditationAt(m, 9_999).cueIndex).toBe(0);
    expect(meditationAt(m, 10_000).cueIndex).toBe(1);
    expect(meditationAt(m, 89_000)).toMatchObject({ done: false, remaining: 1 });
    expect(meditationAt(m, 90_000)).toMatchObject({ done: true, remaining: 0, progress: 1, text: "Finished." });
  });

  it("moves the circle in and out at the set pace without drift", () => {
    const m = MEDITATIONS.wind_down_5; // in 5, out 7
    expect(meditationAt(m, 0)).toMatchObject({ breath: "in", scale: 0.55 });
    expect(meditationAt(m, 4_999).breath).toBe("in");
    expect(meditationAt(m, 5_000).breath).toBe("out");
    expect(meditationAt(m, 5_000).scale).toBeCloseTo(1, 5);
    // 20 cycles later the phase is the same as in cycle 1.
    expect(meditationAt(m, 20 * 12_000 + 2_500).scale).toBeCloseTo(meditationAt(m, 2_500).scale, 6);
    for (let t = 0; t < 300_000; t += 777) {
      const s = meditationAt(m, t).scale;
      expect(s).toBeGreaterThanOrEqual(0.55 - 1e-9);
      expect(s).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it("resolves URL aliases", () => {
    expect(resolveMeditation("reset")?.id).toBe("reset_90");
    expect(resolveMeditation("settle")?.id).toBe("settle_3");
    expect(resolveMeditation("winddown")?.id).toBe("wind_down_5");
    expect(resolveMeditation("wind-down")?.id).toBe("wind_down_5");
    expect(resolveMeditation("yoga")).toBeNull();
  });
});

describe("grounding, cards and 5 Whys", () => {
  it("grounding is 5-4-3-2-1 across the five senses", () => {
    expect(GROUNDING.map((g) => g.count)).toEqual([5, 4, 3, 2, 1]);
    expect(GROUNDING.map((g) => g.sense)).toEqual(["See", "Touch", "Hear", "Smell", "Taste"]);
    expect(GROUNDING_TOTAL).toBe(15);
  });

  it("Energy Audit names the lowest area, and nothing when no area is 3 or less", () => {
    expect(lowestEnergy({ mind: 4, body: 2, heart: 3, people: 5 })?.key).toBe("body");
    expect(lowestEnergy({ mind: 2, body: 2, heart: 5, people: 5 })?.key).toBe("mind");
    expect(lowestEnergy({ mind: 4, body: 4, heart: 5, people: 4 })).toBeNull();
    expect(lowestEnergy({})).toBeNull();
  });

  it("Body Scan has 8 zones and 5 Whys asks about his last answer", () => {
    expect(BODY_ZONES).toHaveLength(8);
    expect(whyPrompt(0, "")).toBe("What is bothering you? One line.");
    expect(whyPrompt(1, "I am behind on Portico.")).toBe('Why does "I am behind on Portico" matter to you?');
    expect(whyPrompt(2, "x".repeat(200)).length).toBeLessThan(120);
  });

  it("all copy is plain: no em dashes, no cheerleading, 20 words or less per sentence", () => {
    for (const line of allCopy()) {
      expect(line).not.toMatch(/[—–]/);
      expect(line).not.toMatch(/!|amazing|awesome|great job|crush/i);
      for (const sentence of line.split(/(?<=[.?])\s+/)) expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20);
    }
  });
});

describe("smart trigger rules", () => {
  it("a hard thread is stalled or rated Stuck (section 9.2.6)", () => {
    expect(isHardThread({ status: "stalled", rating: "alive" })).toBe(true);
    expect(isHardThread({ status: "active", rating: "stuck" })).toBe(true);
    expect(isHardThread({ status: "active", rating: "alive" })).toBe(false);
    expect(isHardThread({ status: "unknown", rating: null })).toBe(false);
    expect(isHardThread({})).toBe(false);
  });
});

describe("which calm protocol helps most", () => {
  it("averages the mood lift per protocol, meditation and card", () => {
    const helps = calmHelps([
      { protocol: "physiological_sigh", variant: null, before: 2, after: 4 },
      { protocol: "physiological_sigh", variant: null, before: 3, after: 4 },
      { protocol: "meditation", variant: "settle_3", before: 2, after: 3 },
      { protocol: "meditation", variant: "settle_3", before: 3, after: 3 },
      { protocol: "box", variant: null, before: null, after: null },
      { protocol: "card", variant: "five_whys", before: null, after: null },
    ]);
    expect(helps[0]).toMatchObject({ key: "physiological_sigh", label: "Physiological sigh", sessions: 2, rated: 2, lift: 1.5 });
    expect(helps[1]).toMatchObject({ key: "meditation:settle_3", label: "3 min settle", lift: 0.5 });
    expect(helps.find((h) => h.key === "box")).toMatchObject({ sessions: 1, rated: 0, lift: null });
    expect(calmHelpsLine(helps)).toBe("Physiological sigh helps you most: mood up 1.5 on average over 2 rated sessions. Next: 3 min settle.");
  });

  it("says nothing with fewer than 2 rated sessions, and says so plainly when nothing lifts", () => {
    expect(calmHelpsLine(calmHelps([{ protocol: "box", variant: null, before: 2, after: 4 }]))).toBeNull();
    expect(calmHelpsLine([])).toBeNull();
    const flat = calmHelps([
      { protocol: "box", variant: null, before: 3, after: 3 },
      { protocol: "box", variant: null, before: 3, after: 2 },
    ]);
    expect(calmHelpsLine(flat)).toMatch(/^No calm tool lifted your mood on average yet/);
  });

  it("labels every kind", () => {
    expect(calmLabel("box", null)).toBe("Box breath");
    expect(calmLabel("grounding_54321", null)).toBe("Grounding 5-4-3-2-1");
    expect(calmLabel("meditation", "wind_down_5")).toBe("5 min wind-down");
    expect(calmLabel("card", "decision_pause")).toBe("Decision Pause");
  });
});

describe("calm sessions API v2", () => {
  it("logs grounding, a meditation and a card with its variant and the new triggers", async () => {
    const e = env();
    for (const body of [
      { protocol: "grounding_54321", duration_seconds: 61, trigger: "manual" },
      { protocol: "meditation", variant: "wind_down_5", duration_seconds: 300, trigger: "evening" },
      { protocol: "meditation", variant: "reset_90", duration_seconds: 90, trigger: "hard_thread" },
      { protocol: "card", variant: "five_whys", duration_seconds: 140 },
    ]) expect((await handle(post(body), e)).status).toBe(201);
    const rows = (await e.DB.prepare(`SELECT protocol, variant, trigger FROM calm_sessions ORDER BY id`).all()).results;
    expect(rows).toEqual([
      { protocol: "grounding_54321", variant: null, trigger: "manual" },
      { protocol: "meditation", variant: "wind_down_5", trigger: "evening" },
      { protocol: "meditation", variant: "reset_90", trigger: "hard_thread" },
      { protocol: "card", variant: "five_whys", trigger: "manual" },
    ]);
  });

  it("refuses a meditation or card without a known variant, and drops a variant on a breath", async () => {
    const e = env();
    expect((await handle(post({ protocol: "meditation", duration_seconds: 10 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "meditation", variant: "yoga", duration_seconds: 10 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "card", variant: "tarot", duration_seconds: 10 }), e)).status).toBe(400);
    expect((await handle(post({ protocol: "box", variant: "settle_3", duration_seconds: 10 }), e)).status).toBe(201);
    expect(await e.DB.prepare(`SELECT variant FROM calm_sessions`).first("variant")).toBeNull();
  });

  it("migration 0038 keeps old sessions and their encrypted moods", () => {
    const db = new DatabaseSync(":memory:");
    const dir = join(__dirname, "..", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files.filter((f) => f < "0038")) db.exec(readFileSync(join(dir, f), "utf8"));
    db.exec(`INSERT INTO calm_sessions (protocol, trigger, duration_seconds, mood_before_enc, mood_after_enc, created_at) VALUES ('coherent','manual',297,'v1:aa','v1:bb','2026-12-01T10:00:00.000Z')`);
    db.exec(readFileSync(join(dir, files.find((f) => f.startsWith("0038"))!), "utf8"));
    expect({ ...db.prepare(`SELECT protocol, variant, trigger, duration_seconds, mood_before_enc, mood_after_enc, created_at FROM calm_sessions`).get() }).toEqual({
      protocol: "coherent", variant: null, trigger: "manual", duration_seconds: 297, mood_before_enc: "v1:aa", mood_after_enc: "v1:bb", created_at: "2026-12-01T10:00:00.000Z",
    });
    expect(() => db.exec(`INSERT INTO calm_sessions (protocol, trigger) VALUES ('yoga','manual')`)).toThrow();
  });
});
