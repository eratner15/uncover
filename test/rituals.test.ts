import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleRituals } from "../src/rituals";
import { handleReview } from "../src/review";
import { getMorning } from "../src/morning";
import { coachContext } from "../src/coach";
import { runEveningPush } from "../src/push/evening";
import { ritualSplit, servingDoneLine, servingDue, useLine, RITUALS } from "../src/shared/rituals";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z"); // Monday 2026-12-07, 4 PM in New York
const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local" });
const call = async (e: Env, body?: unknown, now = NOW) => {
  const req = new Request("https://x/api/rituals", body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const res = (await handleRituals(req, e, new URL(req.url), { now: () => now }))!;
  return { status: res.status, body: (await res.json()) as any };
};
const setting = (e: Env, key: string) => e.DB.prepare(`SELECT value FROM app_settings WHERE key = ?`).bind(key).first<{ value: string }>().then((r) => r?.value ?? null);
const off = { morning_off: false, evening_off: false, evening_push_off: false, transition_push_off: false, skill_off: false, skill_current: false };

describe("still serving you? rules (section 1A.5)", () => {
  it("due every 28 days, from the first use before the first check; Not now waits", () => {
    expect(servingDue("2026-12-07", null, null, null)).toBe(false);
    expect(servingDue("2026-12-07", null, "2026-11-10", null)).toBe(false);
    expect(servingDue("2026-12-07", null, "2026-11-09", null)).toBe(true);
    expect(servingDue("2026-12-07", "2026-11-20", "2026-01-01", null)).toBe(false);
    expect(servingDue("2026-12-07", "2026-11-09", "2026-01-01", "2026-12-10")).toBe(false);
    expect(servingDue("2026-12-10", "2026-11-09", "2026-01-01", "2026-12-10")).toBe(true);
  });

  it("active and dropped rituals; the ping only with the review; the skill only while one runs", () => {
    expect(ritualSplit(off)).toEqual({ active: ["morning", "evening", "evening_ping", "transitions"], dropped: [] });
    expect(ritualSplit({ ...off, skill_current: true }).active).toContain("skill");
    expect(ritualSplit({ ...off, evening_off: true, evening_push_off: true })).toEqual({ active: ["morning", "transitions"], dropped: ["evening"] });
    expect(ritualSplit({ ...off, evening_push_off: true, skill_off: true }).dropped).toEqual(["evening_ping", "skill"]);
  });

  it("plain words; dropping is a win; no streak or score", () => {
    expect(servingDoneLine({ morning: "drop", evening: "change" })).toBe("You dropped Morning launch. Less app is success. The coach will help you change Evening review.");
    expect(servingDoneLine({ morning: "keep" })).toBe("Everything stays. Next check in 4 weeks.");
    expect(useLine("evening", { used: 12, skipped: 1 })).toBe("12 reviews in 4 weeks, 1 skip.");
    expect(useLine("morning", { used: 0 })).toBe("Not launched in 4 weeks.");
    for (const r of RITUALS) for (const s of [r.label, r.what, r.drop]) { expect(s).not.toMatch(/streak|in a row|points|badge|lose|lost/i); expect(s).not.toMatch(/—/); }
  });
});

describe("still serving you? API", () => {
  it("not due on a new app; due 28 days after the first use", async () => {
    const e = env();
    expect((await call(e)).body.due).toBe(false);
    await e.DB.exec(`INSERT INTO checkins (type, date, completion_seconds) VALUES ('morning', '2026-11-09', 40), ('morning', '2026-12-01', 30);
                     INSERT INTO evening_reviews (date, skipped) VALUES ('2026-12-01', 0), ('2026-12-02', 1);`);
    const s = (await call(e)).body;
    expect(s.due).toBe(true);
    expect(s.active.map((a: any) => a.key)).toEqual(["morning", "evening", "evening_ping", "transitions"]);
    expect(s.active[0].line).toBe("Launched 1 morning in 4 weeks.");
    expect(s.active[1].line).toBe("1 review in 4 weeks, 1 skip.");
  });

  it("drop turns rituals off in the app and is no longer due; back turns them on", async () => {
    const e = env();
    await e.DB.exec(`INSERT INTO checkins (type, date) VALUES ('morning', '2026-11-01');
                     INSERT INTO skill_weeks (week, skill_key, started_at) VALUES ('2026-W49', 'facts', '2026-12-01T12:00:00Z');`);
    expect((await call(e)).body.active.map((a: any) => a.key)).toContain("skill");
    const r = await call(e, { answers: { morning: "drop", evening: "keep", evening_ping: "drop", transitions: "change", skill: "drop" } });
    expect(r.body.line).toBe("You dropped Morning launch, Evening ping and Skill of the week. Less app is success. The coach will help you change Switch pings.");
    expect(await setting(e, "ritual_morning")).toBe("off");
    expect(await setting(e, "evening_push")).toBe("off");
    expect(await setting(e, "ritual_skill")).toBe("off");
    expect(await setting(e, "transition_push")).toBeNull();
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM skill_weeks WHERE ended_at IS NULL`).first()).toEqual({ n: 0 });
    // The app follows: no morning card, no skill card, no evening ping.
    expect((await getMorning(e, NOW)).ritual_off).toBe(true);
    const rv = await handleReview(new Request("https://x/api/review"), e, new URL("https://x/api/review"), { now: () => NOW });
    expect(((await rv!.json()) as any).skill).toBeNull();
    expect(await runEveningPush(e, new Date("2026-12-08T02:10:00Z"))).toBe("off");
    // The coach knows: change once, dropped is a win.
    const { pack } = await coachContext(e, NOW);
    expect(pack).toMatch(/He wants to change: Switch pings\. Ask once/);
    expect(pack).toMatch(/He dropped: Morning launch, Evening ping, Skill of the week\. That is a win/);
    const s = (await call(e)).body;
    expect(s.due).toBe(false);
    expect(s.dropped.map((d: any) => d.key)).toEqual(["morning", "evening_ping", "skill"]);
    // Four weeks later: bring the morning launch back.
    const later = new Date("2027-01-05T21:00:00Z");
    expect((await call(e, undefined, later)).body.due).toBe(true);
    const b = await call(e, { answers: { evening: "keep" }, back: ["morning", "evening_ping"] }, later);
    expect(b.body.line).toBe("Everything stays. Next check in 4 weeks. Back on: Morning launch, Evening ping.");
    expect(await setting(e, "ritual_morning")).toBeNull();
    expect(await setting(e, "evening_push")).toBe("on");
  });

  it("dropping the evening review turns its ping off too", async () => {
    const e = env();
    await e.DB.exec(`INSERT INTO checkins (type, date) VALUES ('morning', '2026-11-01');`);
    await call(e, { answers: { evening: "drop" } });
    expect(await setting(e, "evening_push")).toBe("off");
    const s = (await call(e)).body;
    expect(s.active.map((a: any) => a.key)).toEqual(["morning", "transitions"]);
    expect(s.dropped.map((d: any) => d.key)).toEqual(["evening"]);
  });

  it("Not now waits 7 days; bad answers are refused and change nothing", async () => {
    const e = env();
    await e.DB.exec(`INSERT INTO checkins (type, date) VALUES ('morning', '2026-11-01');`);
    expect((await call(e, { snooze: true })).body.line).toBe("Fine. I will ask again in 7 days.");
    expect((await call(e)).body.due).toBe(false);
    expect((await call(e, undefined, new Date("2026-12-14T21:00:00Z"))).body.due).toBe(true);
    expect((await call(e, { answers: { morning: "maybe" } })).status).toBe(400);
    expect((await call(e, { answers: { skill: "drop" } })).status).toBe(400); // no skill runs
    expect((await call(e, { back: ["morning"] })).status).toBe(400); // not dropped
    expect((await call(e, { answers: {} })).status).toBe(400);
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM ritual_checks`).first()).toEqual({ n: 0 });
  });
});
