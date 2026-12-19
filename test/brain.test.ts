import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleBrain } from "../src/brain";
import { coachContext } from "../src/coach";
import {
  SLOTS, ENERGY_POINTS, arcLine, brainLines, cleanTools, emptyProfile, emptyRing, energyFromBlocks, energyFromSamples, energyLine,
  paintBetween, paintForward, ringArcs, ringTotals, slotAtAngle, slotTime, validBehaviors, validEnergy, validRing, validTransitions,
} from "../src/shared/brain";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-11T15:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 51)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const call = (e: Env, path: string, method = "GET", body?: unknown) =>
  handleBrain(new Request(`https://x${path}`, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    e, new URL(`https://x${path}`), { now: () => NOW }).then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));
const noCal = (async () => "") as never;

/** Sleep 11 PM to 7 AM, deep work 9 AM to noon. */
const weekday = () => paintForward(paintForward(emptyRing(), "sleep", 46, 13), "deep", 18, 23);

describe("Day Ring rules", () => {
  it("paints forward across midnight and reads it back as one arc", () => {
    const r = weekday();
    expect(r.filter((k) => k === "sleep")).toHaveLength(16);
    const arcs = ringArcs(r);
    expect(arcs.map(arcLine)).toEqual(["Deep work: 9 AM to noon (3 h)", "Sleep: 11 PM to 7 AM (8 h)"]);
    expect(arcs.find((a) => a.kind === "sleep")).toMatchObject({ from: 46, to: 14, slots: 16 });
    expect(ringTotals(r)).toEqual([{ kind: "sleep", label: "Sleep", hours: 8 }, { kind: "deep", label: "Deep work", hours: 3 }]);
  });
  it("paints the shorter way between two drag samples, and erases", () => {
    let r = paintBetween(emptyRing(), "exercise", 47, 1); // across midnight: 47, 0, 1
    expect(r.filter(Boolean)).toHaveLength(3);
    expect(r[0]).toBe("exercise");
    r = paintBetween(r, "exercise", 10, 6); // backwards drag: 6 to 10
    expect(r.slice(6, 11).every((k) => k === "exercise")).toBe(true);
    r = paintBetween(r, null, 0, 0);
    expect(r[0]).toBeNull();
  });
  it("maps angles to slots and slots to times", () => {
    expect(slotAtAngle(0)).toBe(0);
    expect(slotAtAngle(Math.PI)).toBe(24);
    expect(slotAtAngle(-0.01)).toBe(47);
    expect([0, 1, 14, 24, 27, 47, 48].map(slotTime)).toEqual(["midnight", "12:30 AM", "7 AM", "noon", "1:30 PM", "11:30 PM", "midnight"]);
  });
  it("a full ring of one kind is one arc, an empty ring has none", () => {
    expect(ringArcs(emptyRing())).toEqual([]);
    const all = paintForward(emptyRing(), "family", 0, SLOTS - 1);
    expect(ringArcs(all).map(arcLine)).toEqual(["Family: all day"]);
  });
  it("validates rings", () => {
    expect(validRing(weekday())).not.toBeNull();
    expect(validRing(emptyRing())).toBeNull();
    expect(validRing([...weekday().slice(1)])).toBeNull();
    expect(validRing(weekday().map((k, i) => (i === 3 ? "golf" : k)))).toBeNull();
  });
});

describe("energy curve rules", () => {
  it("turns finger samples into one value per hour, holding the ends", () => {
    const e = energyFromSamples([{ hour: 8, level: 40 }, { hour: 10, level: 90 }, { hour: 14, level: 20 }, { hour: 22, level: 60 }])!;
    expect(e).toHaveLength(ENERGY_POINTS);
    expect(e[0]).toBe(40); // 6 AM, held from the first sample
    expect(e[3]).toBe(65); // 9 AM, half way from 40 to 90
    expect(e[4]).toBe(90);
    expect(e[ENERGY_POINTS - 1]).toBe(60);
    expect(validEnergy(e)).toEqual(e);
    expect(energyLine(e)).toBe("Highest around 9 AM to 11 AM. Lowest around 2 PM to 4 PM.");
  });
  it("refuses a dot, and clamps samples outside the chart", () => {
    expect(energyFromSamples([{ hour: 9, level: 50 }])).toBeNull();
    expect(energyFromSamples([{ hour: 9, level: 50 }, { hour: 9.5, level: 60 }])).toBeNull();
    const e = energyFromSamples([{ hour: 2, level: -40 }, { hour: 30, level: 140 }])!;
    expect(e[0]).toBe(0);
    expect(e[ENERGY_POINTS - 1]).toBe(100);
  });
  it("builds a curve from 3-hour blocks, and calls a flat curve flat", () => {
    const e = energyFromBlocks([20, 80, 50, 50, 50, 20]);
    expect(e.slice(0, 7)).toEqual([20, 20, 20, 80, 80, 80, 50]);
    expect(energyLine(energyFromBlocks([50, 50, 50, 50, 50, 55]))).toBe("About the same all day.");
    expect(validEnergy([...e.slice(1)])).toBeNull();
    expect(validEnergy(e.map((v, i) => (i ? v : 101)))).toBeNull();
  });
});

describe("cards and tools rules", () => {
  it("keeps known transitions in card order, and allows none", () => {
    expect(validTransitions(["bedtime", "leave_house"])).toEqual(["leave_house", "bedtime"]);
    expect(validTransitions([])).toEqual([]);
    expect(validTransitions(["golf"])).toBeNull();
  });
  it("accepts 1 to 5 ratings for known behaviors only", () => {
    expect(validBehaviors({ task_paralysis: 4, time_blindness: 5 })).toEqual({ time_blindness: 5, task_paralysis: 4 });
    expect(validBehaviors({})).toBeNull();
    expect(validBehaviors({ time_blindness: 6 })).toBeNull();
    expect(validBehaviors({ golf: 3 })).toBeNull();
  });
  it("cleans the tools sweep", () => {
    expect(cleanTools("Todoist, a paper planner\n todoist \nx\nMorning   walks")).toEqual(["Todoist", "a paper planner", "Morning walks"]);
    expect(cleanTools(Array.from({ length: 14 }, (_, i) => `Tool ${i}`))).toHaveLength(10);
  });
  it("writes coach lines only for saved parts", () => {
    expect(brainLines(emptyProfile())).toEqual([]);
    const lines = brainLines({ ...emptyProfile(), transitions: ["leave_house", "lcs_to_cafecito"], behaviors: { time_blindness: 5, hyperfocus: 2, one_more_thing: 4 }, weekday_ring: weekday() });
    expect(lines).toEqual([
      "Transitions that hurt (he picked): leaving the house, switching from lcs to cafecito.",
      "ADHD patterns he rates 4 or 5 of 5: time blindness 5/5, just one more thing 4/5.",
      "Typical weekday: Deep work: 9 AM to noon (3 h); Sleep: 11 PM to 7 AM (8 h).",
    ]);
  });
});

describe("brain API", () => {
  it("saves each part encrypted, reads it back, and the coach reads it", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    let r = await call(e, "/api/brain");
    expect(r.body).toMatchObject({ can_save: true, tools: [], lines: [] });
    r = await call(e, "/api/brain/weekday_ring", "PUT", { data: weekday() });
    expect(r.status).toBe(200);
    expect(r.body.saved).toBe(true);
    r = await call(e, "/api/brain/behaviors", "PUT", { data: { task_paralysis: 5 } });
    expect(r.body.lines).toContain("ADHD patterns he rates 4 or 5 of 5: task paralysis 5/5.");
    const rows = await e.DB.prepare(`SELECT part, data_enc FROM brain_profile ORDER BY part`).all<{ part: string; data_enc: string }>();
    expect(rows.results.map((x) => x.part)).toEqual(["behaviors", "weekday_ring"]);
    expect(rows.results.every((x) => !x.data_enc.includes("task_paralysis") && !x.data_enc.includes("sleep"))).toBe(true);
    r = await call(e, "/api/brain");
    expect(r.body.profile.weekday_ring).toEqual(weekday());
    expect(r.body.profile.behaviors).toEqual({ task_paralysis: 5 });
    // A new save replaces the part.
    await call(e, "/api/brain/behaviors", "PUT", { data: { hyperfocus: 4 } });
    expect((await call(e, "/api/brain")).body.profile.behaviors).toEqual({ hyperfocus: 4 });
    const pack = (await coachContext(e, NOW, noCal)).pack;
    expect(pack).toMatch(/- ADHD patterns he rates 4 or 5 of 5: hyperfocus 4\/5\./);
    expect(pack).toMatch(/- Typical weekday: Deep work: 9 AM to noon \(3 h\); Sleep: 11 PM to 7 AM \(8 h\)\./);
  });
  it("stores nothing without a key", async () => {
    const e = env();
    const r = await call(e, "/api/brain/transitions", "PUT", { data: ["bedtime"] });
    expect(r.body.saved).toBe(false);
    expect((await call(e, "/api/brain")).body.can_save).toBe(false);
    const n = await e.DB.prepare(`SELECT COUNT(*) AS n FROM brain_profile`).first<{ n: number }>();
    expect(n!.n).toBe(0);
  });
  it("refuses bad parts, bad data and wrong methods", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    expect((await call(e, "/api/brain/golf", "PUT", { data: [] })).status).toBe(404);
    expect((await call(e, "/api/brain/energy", "PUT", { data: [1, 2, 3] })).status).toBe(400);
    expect((await call(e, "/api/brain/energy", "POST", { data: [] })).status).toBe(405);
    expect((await call(e, "/api/brain", "POST", {})).status).toBe(405);
    expect(await handleBrain(new Request("https://x/api/brainy"), e, new URL("https://x/api/brainy"))).toBeNull();
  });
  it("adds swept tools to tools_registry once, and stops on crisis words", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    let r = await call(e, "/api/brain/tools", "POST", { tools: "Todoist\nMorning walks" });
    expect(r.body.tools).toEqual(["Todoist", "Morning walks"]);
    r = await call(e, "/api/brain/tools", "POST", { tools: "Todoist, Headspace" });
    expect(r.body.tools).toEqual(["Todoist", "Morning walks", "Headspace"]);
    const n = await e.DB.prepare(`SELECT COUNT(*) AS n FROM tools_registry WHERE name = 'Todoist'`).first<{ n: number }>();
    expect(n!.n).toBe(1);
    r = await call(e, "/api/brain/tools", "POST", { tools: "I want to kill myself" });
    expect(r.body.crisis).toBeTruthy();
    expect((await call(e, "/api/brain/tools", "POST", { tools: "x" })).status).toBe(400);
  });
});
