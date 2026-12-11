import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleSummary } from "../src/summary";
import { handleFacts } from "../src/facts";
import { handleThought } from "../src/thought";
import { handleRsd } from "../src/rsd";
import { handleChain } from "../src/chain";
import { encryptField, importKey } from "../src/crypto";
import { buildSummary, top, type SummaryInput } from "../src/shared/summary";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 29)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const get = async (e: Env, q = "") => {
  const r = (await handleSummary(new Request(`https://x/api/summary${q}`), e, new URL(`https://x/api/summary${q}`), { now: () => NOW }))!;
  return { status: r.status, body: (await r.json()) as any };
};
const post = async (fn: typeof handleFacts, e: Env, path: string, body: unknown) =>
  fn(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL(`https://x${path}`), { now: () => NOW });

const empty: SummaryInput = {
  days: 30,
  catches: { caught: 0, caught_early: 0, snapped: 0, calm: 0, logged: false },
  snapKit: { about_to: 0, after: 0, signals: {} }, chains: { count: 0, cuts: {} }, repairs: 0,
  facts: { count: 0, emotions: {}, fits: {}, avg_drop: null }, thoughts: { count: 0, traps: {} }, rsd: { count: 0, actions: {} },
  sleep: { nights: 0, avg: null, short: 0 }, mood: { days: 0, avg: null, low: 0, logged: false },
  snapSleep: { snapped_days: 0, with_sleep: 0, after_short: 0 },
  load: { focus_sessions: 0, focus_minutes: 0, switches: 0, open_threads: 0 }, activation: { offered: 0, done: 0 }, skills: { current: null, graduated: [] },
};

describe("clinician summary rules", () => {
  it("top labels, most first, known keys only", () => {
    expect(top({ hot_face: 3, tight_jaw: 5, bogus: 9, fists: 0 }, [{ key: "hot_face", label: "Hot face" }, { key: "tight_jaw", label: "Tight jaw" }, { key: "fists", label: "Tight hands" }]))
      .toEqual(["Tight jaw (5)", "Hot face (3)"]);
  });

  it("an empty period says so plainly, in three sections", () => {
    const s = buildSummary(empty);
    expect(s.map((x) => x.title)).toEqual(["Anger: snaps and catches", "Sleep, mood and load", "CBT and DBT skills"]);
    expect(s[0]!.lines).toEqual(["No anger data in this period."]);
    expect(s[2]!.lines).toEqual(["No CBT or DBT skill use in this period."]);
  });

  it("patterns in plain words: catches first, sleep links, traps; no score, no streak, no em dash", () => {
    const s = buildSummary({ ...empty,
      catches: { caught: 5, caught_early: 2, snapped: 3, calm: 4, logged: true },
      snapKit: { about_to: 4, after: 2, signals: { hot_face: 4, tight_jaw: 2 } },
      chains: { count: 2, cuts: { body: 2 } }, repairs: 1,
      facts: { count: 3, emotions: { angry: 2, hurt: 1 }, fits: { no: 2, yes: 1 }, avg_drop: 2.3 },
      thoughts: { count: 2, traps: { mind_reading: 2, should: 1 } }, rsd: { count: 1, actions: { none: 1 } },
      sleep: { nights: 20, avg: 6.4, short: 6 }, mood: { days: 20, avg: 3.1, low: 4, logged: true },
      snapSleep: { snapped_days: 3, with_sleep: 3, after_short: 2 },
      load: { focus_sessions: 12, focus_minutes: 300, switches: 9, open_threads: 14 }, activation: { offered: 2, done: 1 },
      skills: { current: "Check the facts", graduated: ["Stop before you snap"] } });
    const all = s.flatMap((x) => x.lines).join("\n");
    expect(all).toMatch(/Evening catch log: 7 days he caught it \(2 early\), 3 days he snapped, 4 calm days\./);
    expect(all).toMatch(/Most common body signals: Hot face \(4\), Tight jaw \(2\)\./);
    expect(all).toMatch(/The link he most often chose to cut: Body \(2\)\./);
    expect(all).toMatch(/Of 3 days he snapped and logged sleep, 2 came after a night under 6 hours\./);
    expect(all).toMatch(/Average change in intensity: down 2.3 \(of 10\)\./);
    expect(all).toMatch(/Thinking traps he named most: Mind reading \(2\), Should \(1\)\. \(Contents not included\.\)/);
    expect(all).toMatch(/What he chose: let it pass \(1\)\./);
    expect(all).toMatch(/Skills that are automatic now: Stop before you snap\./);
    expect(all).not.toMatch(/streak|score|points|badge|%|[—–]|diagnos/i);
  });
});

describe("clinician summary API", () => {
  it("counts patterns from encrypted rows but never returns a word he wrote", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const k = await importKey(KEY);
    await post(handleFacts, e, "/api/facts/save", { emotion: "angry", before: 8, after: 4, fits: "no", action: "Speak slower and softer than you want to.", facts: "Sam was late to dinner.", story: "Sam never respects my time.", from: "home" });
    await post(handleThought as typeof handleFacts, e, "/api/thought/save", { situation: "Quarterly memo got edits from Priya.", thought: "Priya thinks I am a fraud.", emotion: "ashamed", before: 7, tags: ["mind_reading", "labeling"], balanced: "Edits are normal in a memo.", after: 4 });
    await post(handleRsd as typeof handleFacts, e, "/api/rsd/save", { sting: 7, after: 4, fact: "No reply from the investor.", story: "Nobody wants Zenith.", generous: "They were busy or tired, and it came out short.", action_key: "wait" });
    await post(handleChain as typeof handleFacts, e, "/api/chain/save", { links: { event: "Kids fought over the iPad.", body: "Jaw tight.", action: "I yelled." }, cut: "body", rule: "When my jaw gets tight, I step out.", add_rule: false });
    await e.DB.prepare(`INSERT INTO snap_events (kind, signals, created_at) VALUES ('about_to', '["hot_face","fists"]', ?)`).bind(NOW.toISOString()).run();
    await e.DB.prepare(`INSERT INTO catch_log (date, day_enc) VALUES ('2026-12-06', ?), ('2026-12-05', ?)`).bind(await encryptField(k, "snapped"), await encryptField(k, "caught_early")).run();
    await e.DB.prepare(`INSERT INTO checkins (type, date, sleep_hours, mood_enc) VALUES ('morning', '2026-12-06', 5, ?), ('morning', '2026-12-05', 7.5, ?)`).bind(await encryptField(k, "2"), await encryptField(k, "4")).run();

    const r = await get(e);
    expect(r.body).toMatchObject({ from: "2026-11-08", to: "2026-12-07", days: 30, complete: true });
    const text = JSON.stringify(r.body);
    for (const w of ["Sam", "dinner", "Priya", "fraud", "memo", "investor", "Zenith", "iPad", "Jaw tight", "yelled", "step out"]) expect(text).not.toContain(w);
    const all = r.body.sections.flatMap((s: any) => s.lines).join("\n");
    expect(all).toMatch(/1 day he caught it \(1 early\), 1 day he snapped/);
    expect(all).toMatch(/Of 1 day he snapped and logged sleep, 1 came after a night under 6 hours/);
    expect(all).toMatch(/Feelings: Angry \(1\)\. His call: story drives it \(1\)\. Average change in intensity: down 4/);
    expect(all).toMatch(/Thinking traps he named most: Labeling \(1\), Mind reading \(1\)/);
    expect(all).toMatch(/The link he most often chose to cut: Body \(1\)/);
    expect(all).toMatch(/Morning mood \(1 to 5, 2 days\): average 3; 1 day at 1 or 2/);
    expect(r.body.note).toMatch(/Not a diagnosis/);
  });

  it("without a key it leaves the encrypted parts out and says so", async () => {
    const e = env();
    await e.DB.prepare(`INSERT INTO thought_records (situation_enc, automatic_thought_enc, distortion_tags, created_at) VALUES ('x', 'y', '["should"]', ?)`).bind(NOW.toISOString()).run();
    const r = await get(e, "?days=90");
    expect(r.body.complete).toBe(false);
    expect(r.body.days).toBe(90);
    expect(JSON.stringify(r.body.sections)).toMatch(/Should \(1\)/);
  });

  it("only 30 or 90 days, GET only", async () => {
    expect((await get(env(), "?days=365")).status).toBe(400);
    const e = env();
    expect((await handleSummary(new Request("https://x/api/summary", { method: "POST" }), e, new URL("https://x/api/summary")))!.status).toBe(405);
  });
});
