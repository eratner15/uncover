import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { encryptField, importKey } from "../src/crypto";
import { handleRetro, retroStats } from "../src/retro";
import { addMonths, parseRetro, plainRetro, retroMonth, retroMonths, RETRO_JOB, type RetroMonthStats } from "../src/shared/retro";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-03T21:00:00Z"); // Thursday 2026-12-03 in New York: the retro looks at November
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 41)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = async (e: Env, path: string, body?: unknown, extra: { now?: Date; fetchImpl?: typeof fetch } = {}) => {
  const req = new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const res = (await handleRetro(req, e, new URL(req.url), { now: () => extra.now ?? NOW, fetchImpl: extra.fetchImpl }))!;
  return { status: res.status, body: (await res.json()) as any };
};

const m = (month: string, counts: Partial<RetroMonthStats["counts"]> = {}, over: Partial<RetroMonthStats> = {}): RetroMonthStats => ({
  month, had_use: true,
  counts: { mornings: 10, evenings: 10, wins: 4, closed: 0, catches: 0, focus_minutes: 300, on_time: 2, ...counts },
  tools: { focus: 10, calm: 4, resets: 2, snap: 0, coach: 3, switches: 4 },
  calm_lift: null, late: null, flows: [], ...over,
});

describe("monthly retro rules (section 10.8)", () => {
  it("the first 7 days look at the month that ended; then this month so far", () => {
    expect(retroMonth("2026-12-03")).toBe("2026-11");
    expect(retroMonth("2026-12-08")).toBe("2026-12");
    expect(retroMonth("2027-01-02")).toBe("2026-12");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(retroMonths("2026-11")).toEqual(["2026-08", "2026-09", "2026-10", "2026-11"]);
  });

  it("what compounds, what leveled off and what to remove, from his numbers", () => {
    const months = [m("2026-08"), m("2026-09"), m("2026-10"), m("2026-11", { wins: 9, closed: 3 }, {
      tools: { focus: 10, calm: 4, resets: 0, snap: 0, coach: 3, switches: 4 },
      flows: [{ flow: "morning_launch", label: "Morning launch", runs: 10, skips: 6 }],
    })];
    const r = plainRetro(months, { partial: false });
    expect(r.compounds).toEqual(["I think wins compound: 9 this month, against about 4 a month before.", "I think threads closed compound: 3 this month, against about 0 a month before."]);
    expect(r.plateaued[0]).toBe("I think mornings launched have leveled off: about 10 a month, 10 this month.");
    expect(r.remove).toEqual([
      "I think morning launch costs more than it gives: skipped 6 of 10 times. Change it or cut it.",
      "I think you can let pause and reset go: no use this month, 6 in the months before. Less app is success.",
    ]);
    expect(r.one_change!.text).toMatch(/^I think the best change is to cut one thing/);
    for (const l of [...r.compounds, ...r.plateaued, ...r.remove, r.one_change!.text]) {
      expect(l).toMatch(/^I think /);
      expect(l).not.toMatch(/streak|in a row|points|badge|—/i);
    }
  });

  it("a month so far never says to remove an unused tool; one month of data does not compare", () => {
    const months = [m("2026-09"), m("2026-10"), m("2026-11"), m("2026-12", {}, { tools: { focus: 0, calm: 0, resets: 0, snap: 0, coach: 0, switches: 0 } })];
    expect(plainRetro(months, { partial: true }).remove).toEqual([]);
    const first = [m("2026-09", {}, { had_use: false }), m("2026-10", {}, { had_use: false }), m("2026-11", {}, { had_use: false }), m("2026-12")];
    const r = plainRetro(first, { partial: true });
    expect(r.compounds).toEqual(["I think mornings launched are the base to build on: 10 this month so far."]);
    expect(r.one_change!.text).toMatch(/too soon to compare/);
  });

  it("calm lift and switches count as benefit", () => {
    const months = [m("2026-08", {}, { calm_lift: 0.4, late: 9 }), m("2026-09", {}, { calm_lift: 0.5, late: 10 }), m("2026-10", {}, { calm_lift: 0.6, late: 8 }), m("2026-11", {}, { calm_lift: 1.2, late: 2 })];
    const r = plainRetro(months, { partial: false });
    expect(r.compounds).toContain("I think calm breaks help more now: mood goes up 1.2 on the 1 to 5 scale, against 0.5 before.");
    expect(r.compounds).toContain("I think switches compound: about 7 minutes more on time than before.");
  });

  it("parses the coach's reply: I think, no em dashes, at most 3; crisis flag; junk is null", () => {
    const r = parseRetro(`{"crisis":false,"compounds":["Wins grew — 9 against 4","a","b","c"],"plateaued":[],"remove":["Cut the morning launch"],"one_change":{"text":"Cut it","measure":"skips"},"notebook":"watch"}`);
    expect(r).not.toBe("crisis");
    const ok = r as Exclude<typeof r, "crisis" | null>;
    expect(ok.compounds).toHaveLength(3);
    expect(ok.compounds[0]).toBe("I think wins grew, 9 against 4");
    expect(ok.one_change).toEqual({ text: "I think cut it", measure: "skips" });
    expect(parseRetro(`{"crisis": true}`)).toBe("crisis");
    expect(parseRetro("no json")).toBeNull();
    expect(parseRetro(`{"compounds":[]}`)).toBeNull();
    expect(RETRO_JOB).toMatch(/harm to others/);
    expect(RETRO_JOB).toMatch(/Removing a feature counts as progress/);
  });
});

describe("monthly retro API", () => {
  async function seed(e: Env) {
    const k = await importKey(KEY);
    await e.DB.exec(`
      INSERT INTO checkins (type, date, completion_seconds) VALUES ('morning', '2026-10-05', 40), ('morning', '2026-11-03', 35), ('morning', '2026-11-04', 30);
      INSERT INTO checkins (type, date) VALUES ('morning', '2026-11-05');
      INSERT INTO evening_reviews (date, rose) VALUES ('2026-11-02', 'x');
      INSERT INTO evening_reviews (date, skipped) VALUES ('2026-11-03', 1);
      INSERT INTO wins (date, text) VALUES ('2026-11-10', 'Shipped'), ('2026-12-01', 'Later');
      INSERT INTO transitions (label, planned_at, delta_minutes) VALUES ('Calendar event', '2026-11-12T14:00:00Z', -2), ('Calendar event', '2026-11-13T14:00:00Z', 8);
      INSERT INTO friction_metrics (flow, date, skipped, completion_seconds) VALUES ('evening_review', '2026-11-02', 0, 30), ('evening_review', '2026-11-03', 1, 3);
    `);
    // Nov 1, 01:00 UTC is still Oct 31 in New York.
    await e.DB.prepare(`INSERT INTO calm_sessions (protocol, trigger, mood_before_enc, mood_after_enc, created_at) VALUES ('box', 'manual', ?, ?, '2026-11-01T01:00:00Z'), ('box', 'manual', ?, ?, '2026-11-20T15:00:00Z')`)
      .bind(await encryptField(k, "2"), await encryptField(k, "3"), await encryptField(k, "2"), await encryptField(k, "4")).run();
  }

  it("counts by local month, decrypts calm moods only to average", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await seed(e);
    const s = await retroStats(e, NOW, "2026-11");
    const nov = s[3]!, oct = s[2]!;
    expect(nov.counts).toMatchObject({ mornings: 2, evenings: 1, wins: 1, on_time: 1 });
    expect(oct.counts.mornings).toBe(1);
    expect(nov.calm_lift).toBe(2);
    expect(oct.calm_lift).toBe(1); // the late-night break counts for October
    expect(oct.tools.calm).toBe(1);
    expect(nov.late).toBe(3);
    expect(nov.flows).toEqual([{ flow: "evening_review", label: "Evening review", runs: 2, skips: 1 }]);
    expect(s[0]!.had_use).toBe(false);
  });

  it("Home: due in the first 7 days of a month until he opens it; the plain read works without a key", async () => {
    const e = env();
    await seed(e);
    expect((await call(e, "/api/retro/due")).body).toEqual({ due: true, month: "2026-11" });
    const r = await call(e, "/api/retro");
    expect(r.body.month).toBe("2026-11");
    expect(r.body.partial).toBe(false);
    expect(r.body.months).toHaveLength(4);
    expect(r.body.plain.compounds.length + r.body.plain.plateaued.length + r.body.plain.remove.length + (r.body.plain.one_change ? 1 : 0)).toBeGreaterThan(0);
    expect((await call(e, "/api/retro/due")).body.due).toBe(false);
    expect((await call(e, "/api/retro/due", undefined, { now: new Date("2026-12-09T21:00:00Z") })).body.due).toBe(false);
    const read = await call(e, "/api/retro/read", {});
    expect(read.body).toMatchObject({ source: "plain", notice: "The coach needs the Claude API key. Here is a plain read." });
    expect(await e.DB.prepare(`SELECT read FROM monthly_retros WHERE month = '2026-11'`).first()).toEqual({ read: null });
  });

  it("the coach's read is stored with its notebook line; a crisis flag stores nothing", async () => {
    const reply = (text: string) => (async () => new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 10 } }), { status: 200 })) as unknown as typeof fetch;
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    await seed(e);
    const ok = await call(e, "/api/retro/read", {}, { fetchImpl: reply(`{"crisis":false,"compounds":["I think wins grew"],"plateaued":[],"remove":["I think the morning launch can go"],"one_change":{"text":"I think cut it","measure":"skips"},"notebook":"Watch mornings."}`) });
    expect(ok.body.source).toBe("coach");
    expect((await call(e, "/api/retro")).body.read.remove).toEqual(["I think the morning launch can go"]);
    expect(await e.DB.prepare(`SELECT week, notes FROM coach_notebook`).first()).toEqual({ week: "2026-11", notes: "Monthly retro: Watch mornings." });
    const e2 = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    await seed(e2);
    const c = await call(e2, "/api/retro/read", {}, { fetchImpl: reply(`{"crisis": true}`) });
    expect(c.body.crisis).toBeTruthy();
    expect(await e2.DB.prepare(`SELECT COUNT(*) AS n FROM monthly_retros WHERE read IS NOT NULL`).first()).toEqual({ n: 0 });
    expect(await e2.DB.prepare(`SELECT job FROM run_log WHERE job = 'crisis_protocol'`).first()).toEqual({ job: "crisis_protocol" });
  });

  it("a month in the future or a bad month falls back to the default", async () => {
    const e = env();
    expect((await call(e, "/api/retro?month=2027-05")).body.month).toBe("2026-11");
    expect((await call(e, "/api/retro?month=junk")).body.month).toBe("2026-11");
    expect((await call(e, "/api/retro?month=2026-12")).body).toMatchObject({ month: "2026-12", partial: true });
  });
});
