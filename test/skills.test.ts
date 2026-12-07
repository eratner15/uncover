import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleReview } from "../src/review";
import { handleSkill, skillContextLine } from "../src/skills";
import { encryptField, importKey } from "../src/crypto";
import { graduationReady, SKILLS, suggestSkill, useLine } from "../src/shared/skills";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 23)));
const NOW = new Date("2026-12-04T22:00:00Z"); // Friday 5 PM in New York
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const zero = { caught: 0, caught_early: 0, snapped: 0, calm: 0, kit_catches: 0 };
async function review(e: Env, path: string, body?: unknown) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleReview(req, e, new URL(`https://x${path}`), { now: () => NOW, calendarFetch: async () => "" }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const skill = async (e: Env) => (await (await handleSkill(new Request("https://x/api/skill"), e, new URL("https://x/api/skill"), { now: () => NOW }))!.json()) as any;
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();

describe("skill of the week rules", () => {
  it("six skills from the M4 library, each opens its own screen", () => {
    expect(SKILLS.map((s) => s.key)).toEqual(["snap", "facts", "chain", "repair", "thought", "rsd"]);
    for (const s of SKILLS) expect(s.hash).toMatch(new RegExp(`^#${s.key}/`));
  });

  it("suggests the Snap kit while snaps show up, else the next open skill", () => {
    expect(suggestSkill({ ...zero, snapped: 1 }, new Set(), null)).toBe("snap");
    expect(suggestSkill(zero, new Set(), null)).toBe("snap");
    expect(suggestSkill(zero, new Set(["snap"]), null)).toBe("facts");
    expect(suggestSkill({ ...zero, snapped: 2 }, new Set(), "snap")).toBe("facts");
    expect(suggestSkill(zero, new Set(SKILLS.map((s) => s.key)), null)).toBeNull();
  });

  it("graduation needs use in both weeks; the Snap kit also needs the catch log to show it", () => {
    expect(graduationReady("facts", { this_week: 2, last_week: 2 })).toBe("I think it is automatic now: you used it 4 times in two weeks.");
    expect(graduationReady("facts", { this_week: 5, last_week: 1 })).toBeNull();
    expect(graduationReady("snap", { this_week: 3, last_week: 2 }, { ...zero, caught: 3, caught_early: 1, snapped: 1 })).toMatch(/^I think it is automatic now: 4 days you caught it in two weeks, 1 day you snapped\.$/);
    expect(graduationReady("snap", { this_week: 3, last_week: 2 }, { ...zero, caught: 5, snapped: 2 })).toBeNull();
    expect(graduationReady("snap", { this_week: 3, last_week: 2 }, { ...zero, caught: 3 })).toBeNull();
    expect(graduationReady("snap", { this_week: 3, last_week: 2 })).toBeNull();
  });

  it("use in plain words, no score", () => {
    expect(useLine({ this_week: 1, last_week: 3 })).toBe("Used 1 time this week, 3 times last week.");
    expect(useLine({ this_week: 0, last_week: 0 })).toMatch(/good start/);
  });
});

describe("skill of the week in the weekly review", () => {
  it("no skill yet: the review suggests one; closing the week starts it; Home and the coach see it", async () => {
    const e = env();
    const g = await review(e, "/api/review");
    expect(g.body.skill).toMatchObject({ current: null, suggested: "snap", graduated: [] });
    expect(g.body.skill.options).toHaveLength(6);
    const d = await review(e, "/api/review/done", { accept_experiment: false, skill: { action: "start", key: "facts" } });
    expect(d.body.skill).toEqual({ started: "facts", graduated: null });
    const k = await skill(e);
    expect(k.current).toMatchObject({ key: "facts", label: "Check the facts", hash: "#facts/skill", ready: null });
    expect(await skillContextLine(e, NOW)).toMatch(/Skill of the week: Check the facts.*Do not nag/);
  });

  it("uses count from the skill's own table; graduating ends it, starts the next and is never offered again", async () => {
    const e = env();
    await review(e, "/api/review/done", { skill: { action: "start", key: "facts" } });
    for (const d of [1, 2, 8, 9]) await e.DB.prepare(`INSERT INTO facts_checks (check_enc, created_at) VALUES ('x', ?)`).bind(daysAgo(d)).run();
    const k = await skill(e);
    expect(k.current.use).toEqual({ this_week: 2, last_week: 2 });
    expect(k.current.ready).toMatch(/^I think it is automatic now/);
    const d = await review(e, "/api/review/done", { skill: { action: "graduate", key: "thought" } });
    expect(d.body.skill).toEqual({ started: "thought", graduated: "facts" });
    const g = await review(e, "/api/review");
    expect(g.body.skill.current.key).toBe("thought");
    expect(g.body.skill.graduated).toEqual(["Check the facts"]);
    expect(g.body.skill.options.map((o: any) => o.key)).not.toContain("facts");
    expect(await skillContextLine(e, NOW)).toMatch(/Graduated skills \(automatic now, do not prompt for them\): Check the facts/);
  });

  it("the Snap kit graduates only when the catch log shows it", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await review(e, "/api/review/done", { skill: { action: "start", key: "snap" } });
    for (const d of [1, 2, 8, 9]) await e.DB.prepare(`INSERT INTO snap_events (kind, created_at) VALUES ('about_to', ?)`).bind(daysAgo(d)).run();
    expect((await skill(e)).current.ready).toBeNull();
    const key = await importKey(KEY);
    for (const [date, v] of [["2026-12-03", "caught"], ["2026-12-01", "caught_early"], ["2026-11-27", "caught"], ["2026-11-25", "caught"], ["2026-11-24", "snapped"]] as Array<[string, string]>) {
      await e.DB.prepare(`INSERT INTO catch_log (date, day_enc) VALUES (?, ?)`).bind(date, await encryptField(key, v)).run();
    }
    expect((await skill(e)).current.ready).toBe("I think it is automatic now: 4 days you caught it in two weeks, 1 day you snapped.");
  });

  it("keep and a switch to the same skill change nothing; a switch ends the old one without graduating it", async () => {
    const e = env();
    await review(e, "/api/review/done", { skill: { action: "start", key: "rsd" } });
    await review(e, "/api/review/done", { skill: { action: "keep" } });
    await review(e, "/api/review/done", { skill: { action: "switch", key: "rsd" } });
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM skill_weeks`).first<{ n: number }>())!.n).toBe(1);
    await review(e, "/api/review/done", { skill: { action: "switch", key: "chain" } });
    const rows = (await e.DB.prepare(`SELECT skill_key, ended_at IS NOT NULL AS ended, graduated_at FROM skill_weeks ORDER BY id`).all()).results;
    expect(rows).toEqual([{ skill_key: "rsd", ended: 1, graduated_at: null }, { skill_key: "chain", ended: 0, graduated_at: null }]);
  });

  it("a bad choice is refused before the week closes", async () => {
    const e = env();
    expect((await review(e, "/api/review/done", { skill: { action: "badge" } })).status).toBe(400);
    expect((await review(e, "/api/review/done", { skill: { action: "start", key: "yoga" } })).status).toBe(400);
    expect((await review(e, "/api/review/done", { skill: { action: "switch" } })).status).toBe(400);
    expect((await review(e, "/api/review")).body.done).toBe(false);
  });
});
