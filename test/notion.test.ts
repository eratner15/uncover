import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { notionEvent, pageTitle, syncNotion } from "../src/notion";
import { cleanNotionUrl, notionPageId } from "../src/shared/restart";
import { handleRestart } from "../src/restart";
import { detectStalls } from "../src/stall";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T07:00:00Z");
const PAGE = "https://www.notion.so/eratner/Portico-plan-0123456789abcdef0123456789abcdef";
const PID = "01234567-89ab-cdef-0123-456789abcdef";

describe("Notion helpers", () => {
  it("finds the page id in notion.so and notion.site links, and refuses other hosts", () => {
    expect(notionPageId(PAGE)).toBe(PID);
    expect(notionPageId("https://evan.notion.site/0123456789abcdef0123456789abcdef?pvs=4")).toBe(PID);
    expect(notionPageId("https://www.notion.so/01234567-89ab-cdef-0123-456789abcdef")).toBe(PID);
    expect(notionPageId("https://evil.example/0123456789abcdef0123456789abcdef")).toBeNull();
    expect(notionPageId("https://www.notion.so/no-id-here")).toBeNull();
    expect(() => cleanNotionUrl("https://example.com/0123456789abcdef0123456789abcdef")).toThrow(/notion\.so/);
    expect(cleanNotionUrl("")).toBeNull();
  });
  it("reads the title only, plain and safe", () => {
    expect(pageTitle({ properties: { Name: { type: "title", title: [{ plain_text: "Portico " }, { plain_text: "— plan" }] } } })).toBe("Portico, plan");
    expect(pageTitle({ properties: {} })).toBeNull();
    expect(notionEvent(null)).toBe("Notion page edited.");
  });
});

function fakeNotion(pages: Record<string, { status?: number; body?: unknown }>) {
  const calls: Array<{ url: string; headers: Headers }> = [];
  const f = (async (u: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(u), headers: new Headers(init?.headers) });
    const id = String(u).split("/").pop()!;
    const p = pages[id];
    if (!p) return new Response("{}", { status: 404 });
    return Response.json(p.body ?? {}, { status: p.status ?? 200 });
  }) as typeof fetch;
  return { f, calls };
}

describe("syncNotion", () => {
  const setup = async (slug = "portico") => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local", NOTION_TOKEN: "secret_test" };
    const id = (await env.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;
    await env.DB.prepare(`UPDATE threads SET status = 'stalled', stalled_by = 'detector', stalled_at = '2026-11-20T00:00:00Z', last_activity_at = '2026-11-01T00:00:00Z' WHERE id = ?`).bind(id).run();
    const save = await handleRestart(new Request(`https://x/api/restart/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ notion_url: PAGE }) }), env, new URL(`https://x/api/restart/${id}`));
    expect(save!.status).toBe(200);
    return { env, id };
  };
  const page = (edited: string, title = "Portico plan") => ({ body: { last_edited_time: edited, properties: { Name: { type: "title", title: [{ plain_text: title }] } } } });

  it("skips cleanly without a token", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    expect(await syncNotion(env)).toEqual({ pages: 0, events: 0 });
    expect(await env.DB.prepare(`SELECT status FROM run_log WHERE job = 'notion_ingest'`).first("status")).toBe("skipped_config");
  });

  it("first read sets a baseline; a later edit becomes activity and revives a detector stall", async () => {
    const { env, id } = await setup();
    let n = fakeNotion({ [PID]: page("2026-11-15T10:00:00.000Z") });
    expect(await syncNotion(env, n.f, () => NOW)).toEqual({ pages: 1, events: 0 });
    expect(n.calls[0]!.headers.get("notion-version")).toBe("2022-06-28");
    expect(n.calls[0]!.headers.get("authorization")).toBe("Bearer secret_test");
    n = fakeNotion({ [PID]: page("2026-12-05T18:00:00.000Z") });
    expect(await syncNotion(env, n.f, () => NOW)).toEqual({ pages: 1, events: 1 });
    expect(await env.DB.prepare(`SELECT summary, occurred_at FROM thread_events WHERE source = 'notion'`).first()).toEqual({ summary: "Notion page edited: Portico plan", occurred_at: "2026-12-05T18:00:00.000Z" });
    expect(await env.DB.prepare(`SELECT last_activity_at FROM threads WHERE id = ?`).bind(id).first("last_activity_at")).toBe("2026-12-05T18:00:00.000Z");
    // Same edit again: nothing new.
    expect((await syncNotion(env, n.f, () => NOW)).events).toBe(0);
    await detectStalls(env, NOW);
    expect(await env.DB.prepare(`SELECT status FROM threads WHERE id = ?`).bind(id).first("status")).toBe("active");
    expect(await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'notion'`).first("status")).toBe("ok");
  });

  it("LCS pages log the edit without the title", async () => {
    const { env } = await setup("levy");
    await syncNotion(env, fakeNotion({ [PID]: page("2026-11-15T10:00:00.000Z") }).f, () => NOW);
    await syncNotion(env, fakeNotion({ [PID]: page("2026-12-05T18:00:00.000Z", "ACME client notes") }).f, () => NOW);
    expect(await env.DB.prepare(`SELECT summary FROM thread_events WHERE source = 'notion'`).first("summary")).toBe("Notion page edited.");
  });

  it("an unshared page fails twice into failing health; changing the link resets the baseline", async () => {
    const { env, id } = await setup();
    const none = fakeNotion({});
    await syncNotion(env, none.f, () => NOW);
    await syncNotion(env, none.f, () => NOW);
    expect(await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'notion'`).first("status")).toBe("failing");
    expect(await env.DB.prepare(`SELECT error FROM run_log WHERE job = 'notion_ingest' ORDER BY id DESC LIMIT 1`).first("error")).toMatch(/not shared with the integration/);
    await env.DB.prepare(`UPDATE restart_kits SET notion_edited_at = '2026-12-01T00:00:00Z' WHERE thread_id = ?`).bind(id).run();
    await handleRestart(new Request(`https://x/api/restart/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ notion_url: "https://www.notion.so/ffffffffffffffffffffffffffffffff" }) }), env, new URL(`https://x/api/restart/${id}`));
    expect(await env.DB.prepare(`SELECT notion_edited_at FROM restart_kits WHERE thread_id = ?`).bind(id).first("notion_edited_at")).toBeNull();
  });

  it("the kit refuses a link that is not Notion", async () => {
    const { env, id } = await setup();
    const r = await handleRestart(new Request(`https://x/api/restart/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ notion_url: "https://example.com/0123456789abcdef0123456789abcdef" }) }), env, new URL(`https://x/api/restart/${id}`));
    expect(r!.status).toBe(400);
  });
});
