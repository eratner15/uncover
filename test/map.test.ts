import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { handleMap, MAP_JOB } from "../src/map";
import { activeSeven, cleanLine, iThink, layout, parseSynthesis, simpleSynthesis, starSize, starState, SKY, type MapThread } from "../src/shared/map";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-05T15:00:00Z");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50", ...extra });

async function call(e: Env, method: string, path: string, deps: Parameters<typeof handleMap>[3] = { now: () => NOW }) {
  const init: RequestInit = method === "POST" ? { method, headers: { "content-type": "application/json" }, body: "{}" } : { method };
  const req = new Request(`https://x${path}`, init);
  const r = (await handleMap(req, e, new URL(req.url), deps))!;
  return { status: r.status, body: (await r.json()) as any };
}

const t = (id: number, over: Partial<MapThread> = {}): MapThread => ({
  id, name: `T${id}`, domain: "LCS", status: "unknown", sweep_rating: null, rescued: 0, rank_position: null,
  next_step: null, why_it_matters: null, definition_of_done: null, stall_reason: null, last_heard: null, ...over,
});

/** After First Uncover: a sweep, a cull, a ranking and some deep answers. */
async function seed(e: Env): Promise<void> {
  const db = e.DB;
  await db.prepare(`UPDATE threads SET sweep_rating = 'parked', status = 'parked' WHERE domain != 'Self'`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'alive', status = 'active', rank_position = 2, next_step = 'Write the intro', why_it_matters = 'Revenue' WHERE id = 3`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'stuck', status = 'stalled', rank_position = 1, stall_reason = 'The next step is unclear', why_it_matters = 'Revenue' WHERE id = 5`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'stuck', status = 'stalled', rank_position = 3, stall_reason = 'The next step is unclear' WHERE id = 8`).run();
  await db.prepare(`UPDATE threads SET sweep_rating = 'dead', status = 'killed' WHERE id IN (10, 11)`).run();
}

const opusReply = (body: unknown) =>
  (async () => new Response(JSON.stringify({ content: [{ type: "text", text: typeof body === "string" ? body : JSON.stringify(body) }], usage: { input_tokens: 100, output_tokens: 50 } }), { status: 200 })) as unknown as typeof fetch;

describe("map rules (pure)", () => {
  it("maps statuses to stars: closed fade small, rescued dead counts as stalled, unswept is dim", () => {
    expect(starState(t(1, { status: "killed", sweep_rating: "dead" }))).toBe("closed");
    expect(starState(t(1, { sweep_rating: "dead", rescued: 1 }))).toBe("stalled");
    expect(starState(t(1, { sweep_rating: "alive" }))).toBe("active");
    expect(starState(t(1))).toBe("unswept");
    expect(starState(t(1, { sweep_rating: "unsure" }))).toBe("unsure");
    expect(starSize("closed", null)).toBeLessThan(starSize("parked", null));
    expect(starSize("active", 1)).toBeGreaterThan(starSize("active", 9));
  });

  it("lays out every thread inside the sky, clustered by domain, labels only the active 7", () => {
    const list = Array.from({ length: 37 }, (_, i) => t(i + 1, { domain: ["LCS", "Cafecito", "Joy+Revenue", "Personal"][i % 4]!, sweep_rating: "alive", status: "active", rank_position: i + 1 }));
    const stars = layout(list);
    expect(stars).toHaveLength(37);
    for (const s of stars) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThanOrEqual(SKY);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThanOrEqual(SKY);
    }
    expect(stars.filter((s) => s.label)).toHaveLength(7);
    // Same input, same sky.
    expect(layout(list)).toEqual(stars);
    // LCS stars sit in a different quarter from Personal stars.
    const avg = (d: string) => stars.filter((s) => s.domain === d).reduce((a, s) => a + s.x, 0) / stars.filter((s) => s.domain === d).length;
    expect(avg("LCS")).toBeGreaterThan(avg("Personal"));
  });

  it("active 7 is open threads in rank order, never parked or closed", () => {
    const list = [t(1, { status: "parked", rank_position: 1 }), t(2, { status: "stalled", rank_position: 3 }), t(3, { status: "active", rank_position: 2 }), t(4, { status: "killed", rank_position: 4 })];
    expect(activeSeven(list).map((x) => x.id)).toEqual([3, 2]);
  });

  it("every inferred line starts with I think, with no em dashes", () => {
    expect(iThink("you stall at the finish")).toBe("I think you stall at the finish");
    expect(iThink("i think you stall")).toBe("I think you stall");
    expect(cleanLine("a — b")).toBe("a, b");
    expect(cleanLine("x".repeat(400)).length).toBeLessThanOrEqual(280);
  });

  it("parses the model contract, caps lists, maps thread names, and rejects junk", () => {
    const threads = [{ id: 5, name: "Portico" }];
    const p = parseSynthesis(
      `Here: {"patterns":[{"text":"You stall — late","evidence":"e"},{"text":"b"},{"text":"c"},{"text":"d"}],"stalls":[{"thread":"portico","reason":"costs most"}],"experiment":{"text":"try one thing","measure":"days"}}`,
      threads,
    );
    expect(p && !p.crisis && p.synthesis.patterns).toHaveLength(3);
    if (!p || p.crisis) throw new Error("expected synthesis");
    expect(p.synthesis.patterns[0]!.text).toBe("I think you stall, late");
    expect(p.synthesis.stalls[0]).toEqual({ thread_id: 5, thread: "Portico", reason: "I think costs most" });
    expect(p.synthesis.experiment.text.startsWith("I think")).toBe(true);
    expect(parseSynthesis("no json", threads)).toBeNull();
    expect(parseSynthesis(`{"patterns":[]}`, threads)).toBeNull();
    expect(parseSynthesis(`{"crisis":true}`, threads)).toEqual({ crisis: true });
  });

  it("builds a plain synthesis from his answers, all lines I think, one experiment", () => {
    expect(simpleSynthesis([t(1)])).toBeNull();
    const s = simpleSynthesis([
      t(1, { sweep_rating: "stuck", status: "stalled", rank_position: 1, stall_reason: "The next step is unclear" }),
      t(2, { sweep_rating: "stuck", status: "stalled", rank_position: 2, stall_reason: "The next step is unclear" }),
      t(3, { sweep_rating: "alive", status: "active", rank_position: 3, why_it_matters: "Revenue" }),
      t(4, { sweep_rating: "dead", status: "killed" }),
    ])!;
    expect(s.patterns.length).toBeGreaterThan(0);
    expect(s.patterns.length).toBeLessThanOrEqual(3);
    for (const line of [...s.patterns.map((p) => p.text), ...s.stalls.map((x) => x.reason), s.experiment.text]) {
      expect(line.startsWith("I think")).toBe(true);
      expect(line).not.toMatch(/[—–]/);
    }
    expect(s.stalls.map((x) => x.thread)).toEqual(["T1", "T2"]);
    expect(s.experiment.text).toContain("T1");
    expect(s.experiment.measure).toBeTruthy();
  });

  it("the job prompt asks for I think, exactly 3 patterns and 3 stalls, one experiment and the crisis flag", () => {
    expect(MAP_JOB).toMatch(/starts with "I think"/);
    expect(MAP_JOB).toMatch(/patterns: exactly 3/);
    expect(MAP_JOB).toMatch(/stalls: exactly 3/);
    expect(MAP_JOB).toMatch(/one only/);
    expect(MAP_JOB).toMatch(/"crisis": true/);
    expect(MAP_JOB).not.toMatch(/[—]/);
  });
});

describe("map API", () => {
  it("before the sweep: all 37 unswept stars, no synthesis, no deeper read", async () => {
    const e = env();
    const r = await call(e, "GET", "/api/map");
    expect(r.status).toBe(200);
    expect(r.body.stars).toHaveLength(37);
    expect(r.body.counts.unswept).toBe(37);
    expect(r.body.synthesis).toBeNull();
    expect(r.body.can_deepen).toBe(false);
    expect((await call(e, "POST", "/api/map/synthesize")).status).toBe(409);
  });

  it("after First Uncover: active 7 in rank order, closed stars, and the plain synthesis", async () => {
    const e = env();
    await seed(e);
    const r = await call(e, "GET", "/api/map");
    expect(r.body.active_seven.map((x: any) => x.id)).toEqual([5, 3, 8]);
    expect(r.body.active_seven[0].state).toBe("stalled");
    expect(r.body.counts.closed).toBe(2);
    expect(r.body.synthesis.source).toBe("simple");
    expect(r.body.synthesis.patterns[0].text).toMatch(/^I think/);
    expect(r.body.can_deepen).toBe(true);
  });

  it("deeper read: Opus with max effort and the coach rules, saved, then shown", async () => {
    const e = env({ ANTHROPIC_API_KEY: "k" });
    await seed(e);
    const name5 = (await e.DB.prepare(`SELECT name FROM threads WHERE id = 5`).first<{ name: string }>())!.name;
    let sent: any;
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return opusReply({ crisis: false, patterns: [{ text: "You stall when steps blur", evidence: "Two threads" }], stalls: [{ thread: name5, reason: "It ranks first" }], experiment: { text: "Write the next step", measure: "Days" } })("", {});
    }) as unknown as typeof fetch;
    const r = await call(e, "POST", "/api/map/synthesize", { now: () => NOW, fetchImpl });
    expect(r.body.ok).toBe(true);
    expect(sent.model).toBe("claude-opus-5-5");
    expect(sent.output_config.effort).toBe("max");
    expect(sent.system[0].text).toMatch(/Crisis protocol/);
    expect(sent.system[1].text).toBe(MAP_JOB);
    expect(sent.system[2].text).toContain(name5);
    expect(r.body.map.synthesis.source).toBe("opus");
    expect(r.body.map.synthesis.stalls[0]).toEqual({ thread_id: 5, thread: name5, reason: "I think it ranks first" });
    expect((await call(e, "GET", "/api/map")).body.synthesis.source).toBe("opus");
    const log = await e.DB.prepare(`SELECT job, status FROM run_log ORDER BY id DESC LIMIT 1`).first<{ job: string; status: string }>();
    expect(log).toEqual({ job: "map_synthesis", status: "ok" });
  });

  it("no key: the plain map stays and the screen gets a plain reason", async () => {
    const e = env();
    await seed(e);
    const r = await call(e, "POST", "/api/map/synthesize");
    expect(r.body.ok).toBe(false);
    expect(r.body.reason).toMatch(/not available/);
    expect(r.body.map.synthesis.source).toBe("simple");
    expect(r.body.map.running).toBe(false);
  });

  it("a bad reply keeps the old map", async () => {
    const e = env({ ANTHROPIC_API_KEY: "k" });
    await seed(e);
    const r = await call(e, "POST", "/api/map/synthesize", { now: () => NOW, fetchImpl: opusReply("I cannot do JSON today") });
    expect(r.body.ok).toBe(false);
    expect(r.body.map.synthesis.source).toBe("simple");
  });

  it("crisis flag from the model: care and 988, nothing saved, only crisis_protocol logged", async () => {
    const e = env({ ANTHROPIC_API_KEY: "k" });
    await seed(e);
    const r = await call(e, "POST", "/api/map/synthesize", { now: () => NOW, fetchImpl: opusReply({ crisis: true }) });
    expect(r.body.crisis).toBe(true);
    expect(r.body.call).toBe("tel:988");
    const saved = await e.DB.prepare(`SELECT COUNT(*) AS n FROM map_syntheses WHERE body IS NOT NULL`).first<{ n: number }>();
    expect(saved!.n).toBe(0);
    const log = await e.DB.prepare(`SELECT job FROM run_log ORDER BY id DESC LIMIT 1`).first<{ job: string }>();
    expect(log!.job).toBe("crisis_protocol");
  });

  it("one run at a time; a lost run frees up after 10 minutes", async () => {
    const e = env({ ANTHROPIC_API_KEY: "k" });
    await seed(e);
    await e.DB.prepare(`INSERT INTO map_syntheses (status, source, created_at) VALUES ('running', 'opus', ?)`).bind(new Date(NOW.getTime() - 60_000).toISOString()).run();
    expect((await call(e, "POST", "/api/map/synthesize")).body.error).toBe("busy");
    const later = new Date(NOW.getTime() + 11 * 60_000);
    const r = await call(e, "POST", "/api/map/synthesize", { now: () => later, fetchImpl: opusReply({ patterns: [{ text: "x" }], experiment: { text: "y" } }) });
    expect(r.body.ok).toBe(true);
  });

  it("is behind sign-in and takes JSON only", async () => {
    const e = env();
    const r = await handle(new Request("https://x/api/map"), { ...e, ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
    const bad = await handleMap(new Request("https://x/api/map/synthesize", { method: "POST", body: "x" }), e, new URL("https://x/api/map/synthesize"));
    expect(bad!.status).toBe(415);
    expect((await call(e, "GET", "/api/map/nope")).status).toBe(404);
  });
});
