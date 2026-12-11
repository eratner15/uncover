import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleNorthStar } from "../src/northstar";
import { coachContext } from "../src/coach";
import { cleanAnswers, cleanStars, parseNorthReply, plainStars } from "../src/shared/northstar";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = (e: Env, path: string, body?: unknown, fetchImpl?: typeof fetch) =>
  handleNorthStar(
    body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl },
  ).then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const model = (text: string) => {
  const sent: any[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ content: [{ type: "text", text }], usage: { input_tokens: 300, output_tokens: 80 } });
  }) as unknown as typeof fetch;
  return { f, sent };
};
const ANSWERS = {
  lcs: "Research.levincap.com has 200 paying readers and the Desk runs every morning without me.",
  cafecito: "Portico has 5 paying RIAs.",
  joy: "",
  stop: "Wired at night and behind all the time.",
};

describe("north star rules", () => {
  it("cleans answers and drafts plain statements from his own words", () => {
    const a = cleanAnswers({ ...ANSWERS, extra: "x", joy: "   " });
    expect(Object.keys(a)).toEqual(["lcs", "cafecito", "stop"]);
    expect(plainStars(a)).toEqual([
      "LCS in 12 months: Research.levincap.com has 200 paying readers and the Desk runs every morning without me.",
      "Cafecito in 12 months: Portico has 5 paying RIAs.",
      "Feel less of this: Wired at night and behind all the time.",
    ]);
  });
  it("accepts 1 to 5 different statements and strips em dashes", () => {
    expect(cleanStars(["Ship Portico — 5 RIAs pay."])).toEqual(["Ship Portico, 5 RIAs pay."]);
    expect(cleanStars([])).toBeNull();
    expect(cleanStars(["a", "b", "c", "d", "e", "f"].map((x) => `Goal ${x}`))).toBeNull();
    expect(cleanStars(["Same thing", "same thing"])).toBeNull();
    expect(cleanStars(["ok", 3])).toBeNull();
    expect(cleanStars(["x".repeat(201)])).toBeNull();
  });
  it("reads the model reply: 3 to 5 stars, crisis, or not usable", () => {
    expect(parseNorthReply('{"crisis": false, "stars": ["One", "Two two", "Three", "Four", "Five", "Six"]}')).toEqual(["One", "Two two", "Three", "Four", "Five"]);
    expect(parseNorthReply('{"stars": ["Ab", "Same one", "same one", "Third one"]}')).toBeNull(); // too short and a duplicate leave 2
    expect(parseNorthReply('{"crisis": true, "stars": []}')).toBe("crisis");
    expect(parseNorthReply('{"stars": ["Only one star"]}')).toBeNull();
    expect(parseNorthReply("no json")).toBeNull();
  });
});

describe("north star API", () => {
  it("drafts with the coach model, coach rules first, and stores none of his answers", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const m = model('{"crisis": false, "stars": ["Research.levincap.com has 200 paying readers.", "The Desk runs every morning without me.", "Portico has 5 paying RIAs.", "Finish the workday calm, not wired."]}');
    const r = await call(e, "/api/northstar/draft", { answers: ANSWERS }, m.f);
    expect(r.body).toMatchObject({ source: "coach", notice: null });
    expect(r.body.stars).toHaveLength(4);
    const system = JSON.stringify(m.sent[0].system);
    expect(system).toMatch(/988/); // coach rules with the crisis protocol come first
    expect(system).toMatch(/north star statements/);
    expect(m.sent[0].model).toBe("claude-opus-5-5");
    const dump = JSON.stringify((await e.DB.prepare(`SELECT * FROM beliefs WHERE group_label = 'North star'`).all()).results);
    expect(dump).toBe("[]"); // nothing saved by a draft
    const log = JSON.stringify((await e.DB.prepare(`SELECT * FROM run_log`).all()).results);
    expect(log).not.toMatch(/Wired at night|200 paying readers/);
  });

  it("falls back to a plain draft without a key, or on a bad reply", async () => {
    const r = await call(env(), "/api/northstar/draft", { answers: ANSWERS });
    expect(r.body).toMatchObject({ source: "plain", notice: null });
    expect(r.body.stars[1]).toBe("Cafecito in 12 months: Portico has 5 paying RIAs.");
    const bad = await call(env({ ANTHROPIC_API_KEY: "sk-ant-test" }), "/api/northstar/draft", { answers: ANSWERS }, model("I cannot do that").f);
    expect(bad.body).toMatchObject({ source: "plain", notice: "Here is a plain draft from your words. Change anything." });
  });

  it("crisis words stop before any model call; a model crisis flag stops too", async () => {
    const m = model('{"crisis": false, "stars": ["a b c", "d e f", "g h i"]}');
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const r = await call(e, "/api/northstar/draft", { answers: { stop: "I want to kill myself" } }, m.f);
    expect(r.body.crisis.title).toBe("I am glad you told me.");
    expect(m.sent).toHaveLength(0);
    const flagged = await call(e, "/api/northstar/draft", { answers: ANSWERS }, model('{"crisis": true, "stars": []}').f);
    expect(flagged.body.crisis).toBeTruthy();
    expect((await call(e, "/api/northstar/save", { stars: ["I want to end my life"] })).body.crisis).toBeTruthy();
    expect(await e.DB.prepare(`SELECT COUNT(*) n FROM beliefs WHERE group_label = 'North star'`).first("n")).toBe(0);
  });

  it("saves the set as confirmed stated beliefs, replaces it on change, and the coach reads them first", async () => {
    const e = env();
    expect((await call(e, "/api/northstar")).body.stars).toEqual([]);
    const s = await call(e, "/api/northstar/save", { stars: ["Portico has 5 paying RIAs.", "Finish the workday calm, not wired."] });
    expect(s.body.stars).toEqual(["Portico has 5 paying RIAs.", "Finish the workday calm, not wired."]);
    const rows = (await e.DB.prepare(`SELECT subject, confidence, status, group_label FROM beliefs WHERE group_label = 'North star'`).all()).results;
    expect(rows).toEqual([
      { subject: "self", confidence: "stated", status: "confirmed", group_label: "North star" },
      { subject: "self", confidence: "stated", status: "confirmed", group_label: "North star" },
    ]);
    await call(e, "/api/northstar/save", { stars: ["Portico has 10 paying RIAs."] });
    expect((await call(e, "/api/northstar")).body.stars).toEqual(["Portico has 10 paying RIAs."]);
    const noCal = (async () => "") as never;
    const pack = (await coachContext(e, NOW, noCal)).pack;
    expect(pack).toMatch(/- North star: Portico has 10 paying RIAs\./);
  });

  it("refuses bad input", async () => {
    const e = env();
    expect((await call(e, "/api/northstar/draft", { answers: {} })).status).toBe(400);
    expect((await call(e, "/api/northstar/draft", { answers: "x" })).status).toBe(400);
    expect((await call(e, "/api/northstar/save", { stars: [] })).status).toBe(400);
    expect((await call(e, "/api/northstar/save", [1])).status).toBe(400);
    const r = await handleNorthStar(new Request("https://x/api/northstar", { method: "DELETE" }), e, new URL("https://x/api/northstar"));
    expect(r!.status).toBe(405);
  });
});
