import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleBuild } from "../src/build";
import { parseMergeReply, plainGroups } from "../src/shared/merge";
import { masterPrompt, parsePlan } from "../src/shared/paths";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T15:00:00Z");
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
function fakeClaude(text: string) {
  const calls: any[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ content: [{ type: "text", text }], usage: { input_tokens: 3000, output_tokens: 400 } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
async function call(e: Env, path: string, body?: unknown, fetchImpl?: typeof fetch) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleBuild(req, e, new URL(`https://x${path}`), { now: () => NOW, fetchImpl, calendarFetch: async () => "" }))!;
  return { status: r.status, body: (await r.json()) as any };
}
const all = async (e: Env) => (await e.DB.prepare(`SELECT id, slug, name, domain, status, description, last_heard, next_step, rank_position FROM threads`).all<any>()).results;
const idOf = async (e: Env, slug: string) => (await e.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;

describe("merge finder logic", () => {
  it("plain finder ties the research tools together, and Nostalogic with the Family TV block", async () => {
    const ts = await all(env());
    const groups = plainGroups(ts);
    const names = (g: { members: number[] }) => g.members.map((id) => ts.find((t: any) => t.id === id).slug).sort();
    const research = groups.find((g) => g.name === "Research pipeline")!;
    expect(names(research)).toEqual(expect.arrayContaining(["lcs-research-outputs", "levy", "the-desk"]));
    expect(names(groups.find((g) => g.name === "Nostalgia revival")!)).toEqual(["family-tv-block", "nostalogic"]);
    const seen = groups.flatMap((g) => g.members);
    expect(new Set(seen).size).toBe(seen.length); // each thread in one group
    for (const g of groups) { expect(g.why).toMatch(/^I think /); expect(g.members).toContain(g.keep); }
  });
  it("model reply: only known open slugs, one group per thread, crisis flag", async () => {
    const ts = await all(env());
    const r = parseMergeReply(JSON.stringify({ groups: [
      { name: "Street lights", members: ["nostalogic", "family-tv-block", "nope"], keep: "family-tv-block", why: "Both revive old shows — same buyer.", shared: "brand", first_step: "Pick one name" },
      { name: "Dup", members: ["nostalogic", "levy"], keep: "levy", why: "x" },
    ] }), ts) as any[];
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: "Street lights", why: "I think both revive old shows, same buyer." });
    expect(parseMergeReply('{"crisis": true}', ts)).toBe("crisis");
    expect(parseMergeReply("nothing", ts)).toBeNull();
  });
});

describe("merge API", () => {
  it("suggest, accept with a new name and lead, then undo restores everything", async () => {
    const e = env();
    const nos = await idOf(e, "nostalogic"), tv = await idOf(e, "family-tv-block");
    await e.DB.prepare(`UPDATE threads SET focus_slot = 2, status = 'stalled' WHERE id = ?`).bind(nos).run();
    const s = await call(e, "/api/merge/suggest", {});
    expect(s.body.source).toBe("plain");
    const g = s.body.suggestions.find((x: any) => x.name === "Nostalgia revival");
    const a = await call(e, `/api/merge/${g.id}/accept`, { name: "Street lights", keep: tv });
    expect(a.body).toMatchObject({ ok: true, keep: tv, name: "Street lights" });
    const lead = await e.DB.prepare(`SELECT name, status FROM threads WHERE id = ?`).bind(tv).first<any>();
    expect(lead.name).toBe("Street lights");
    const child = await e.DB.prepare(`SELECT status, merged_into, focus_slot FROM threads WHERE id = ?`).bind(nos).first<any>();
    expect(child).toMatchObject({ status: "done", merged_into: tv, focus_slot: null });
    expect((await e.DB.prepare(`SELECT thread_id FROM repos WHERE full_name = 'eratner15/nostalogic'`).first<any>()).thread_id).toBe(tv);
    const ev = await e.DB.prepare(`SELECT summary FROM thread_events WHERE thread_id = ? AND source = 'merge'`).bind(tv).first<any>();
    expect(ev.summary).toMatch(/^Merged in: Nostalogic \(next step was: /);
    const v = await call(e, "/api/merge");
    expect(v.body.merged[0]).toMatchObject({ name: "Street lights" });
    expect(v.body.suggestions.some((x: any) => x.id === g.id)).toBe(false);
    // Paths see the merged thread once, with what was merged in.
    const p = await call(e, `/api/paths/thread/${tv}`);
    expect(p.body.prompt).toContain("- Merged in: Nostalogic");
    // Undo
    expect((await call(e, `/api/merge/${g.id}/undo`, {})).body.ok).toBe(true);
    expect((await e.DB.prepare(`SELECT name FROM threads WHERE id = ?`).bind(tv).first<any>()).name).toBe("Family TV block");
    expect(await e.DB.prepare(`SELECT status, merged_into, focus_slot FROM threads WHERE id = ?`).bind(nos).first<any>()).toMatchObject({ status: "stalled", merged_into: null, focus_slot: 2 });
    expect((await e.DB.prepare(`SELECT thread_id FROM repos WHERE full_name = 'eratner15/nostalogic'`).first<any>()).thread_id).toBe(nos);
  });

  it("refuses a merge of fewer than 2 threads, a crisis name, and a second accept", async () => {
    const e = env();
    const s = await call(e, "/api/merge/suggest", {});
    const g = s.body.suggestions[0];
    expect((await call(e, `/api/merge/${g.id}/accept`, { members: [g.members[0].id] })).status).toBe(400);
    expect((await call(e, `/api/merge/${g.id}/accept`, { name: "I want to kill myself" })).body.crisis).toBeTruthy();
    expect((await call(e, `/api/merge/${g.id}/accept`, {})).body.ok).toBe(true);
    expect((await call(e, `/api/merge/${g.id}/accept`, {})).status).toBe(400);
  });

  it("deep read uses the Opus merge job; no key falls back to plain with a notice", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const c = fakeClaude(JSON.stringify({ groups: [{ name: "LCS research desk", members: ["lcs-research-outputs", "the-desk", "levy"], keep: "lcs-research-outputs", why: "One research data flow.", shared: "notes", first_step: "List the shared inputs" }] }));
    const r = await call(e, "/api/merge/suggest", { deep: true }, c.fetchImpl);
    expect(c.calls[0].model).toBe("claude-opus-5-5");
    expect(r.body).toMatchObject({ source: "coach", notice: null });
    expect(r.body.suggestions).toHaveLength(1);
    const plain = await call(env(), "/api/merge/suggest", { deep: true });
    expect(plain.body.source).toBe("plain");
    expect(plain.body.notice).toMatch(/API key/);
  });
});

describe("paths and master prompts", () => {
  it("plain paths: 3 choices, each with a master prompt built from his own data and the rules", async () => {
    const e = env();
    await e.DB.prepare(`UPDATE threads SET rank_position = 1, status = 'active' WHERE slug = 'hyperlocal-hats'`).run();
    await call(e, "/api/merge/suggest", {});
    const r = await call(e, "/api/paths/generate", {});
    const plan = r.body.plan;
    expect(plan.source).toBe("plain");
    expect(plan.paths).toHaveLength(3);
    expect(plan.paths[0].name).toBe("Finish Hyperlocal hats");
    expect(plan.paths.some((p: any) => /^Merge into /.test(p.name))).toBe(true);
    for (const p of plan.paths) {
      expect(p.prompt).toMatch(/^# Master prompt: /);
      expect(p.prompt).toContain("Never Netlify");
      expect(p.prompt).toContain("update STATUS.md".replace("update", "updating"));
      expect(p.prompt).not.toContain("—");
    }
    expect(plan.paths[0].prompt).toContain("Miami neighborhood hats");
    expect((await call(e, "/api/paths")).body.plan.id).toBe(plan.id);
  });

  it("deep paths: Opus paths job, unknown slugs dropped, parked never includes a path thread", async () => {
    const e = env({ ANTHROPIC_API_KEY: "sk-ant-test" });
    const reply = { where: ["I think research is the center."], paths: [
      { name: "Research desk", why: "One pipeline.", threads: ["the-desk", "ghost"], steps: ["Map inputs", "Ship one brief", "Update STATUS.md"], park: ["the-desk", "betwaggle"], done: "One brief a day.", guard: "Risk: new tool. Guard: one brief first." },
      { name: "Hats", why: "Revenue.", threads: ["hyperlocal-hats"], steps: ["Run one ad"], park: [], done: "10 sales.", guard: "" },
    ] };
    const c = fakeClaude(JSON.stringify(reply));
    const r = await call(e, "/api/paths/generate", { deep: true }, c.fetchImpl);
    expect(c.calls[0].model).toBe("claude-opus-5-5");
    const p0 = r.body.plan.paths[0];
    expect(p0.threads.map((t: any) => t.name)).toEqual(["The Desk"]);
    expect(p0.park).toEqual(["BetWaggle"]);
    expect(p0.why).toBe("I think one pipeline.");
    expect(p0.prompt).toContain("### The Desk");
    expect(await call(env({ ANTHROPIC_API_KEY: "sk-ant-test" }), "/api/paths/generate", { deep: true }, fakeClaude('{"crisis": true}').fetchImpl)).toMatchObject({ body: { crisis: expect.anything() } });
  });

  it("parsePlan needs at least 2 usable paths", async () => {
    const ts = [{ id: 1, slug: "a", name: "A", domain: "LCS", status: "active", merged_names: [], kit: null }] as any;
    expect(parsePlan('{"paths":[{"name":"x","threads":["a"],"steps":["s"]}]}', ts)).toBeNull();
    expect(masterPrompt({ name: "A", why: "w", threads: [1], steps: ["s"], park: [], done: "", guard: "" }, ts)).toContain("1. s");
  });
});
