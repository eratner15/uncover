import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handlePaste } from "../src/paste";
import { cleanField, parsePasteReply, pasteEvent, plainDraft } from "../src/shared/paste";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T07:00:00Z");
const STATUS = `# STATUS\n\nLast updated: 2026-12-04. Sample report is drafted.\n\n## Next\n- [ ] Send the sample to one RIA\n\n## Blockers\n- Waiting on Ana for the logo\n`;

describe("paste parse rules", () => {
  it("plain draft finds status, next step and blocker", () => {
    expect(plainDraft(STATUS)).toEqual({
      status: "Last updated: 2026-12-04. Sample report is drafted.",
      next_step: "Send the sample to one RIA",
      blocker: "Waiting on Ana for the logo",
    });
    expect(plainDraft("We built the voice layer.\nNext: wire note import.\nBlocked by: Outlook auth.")).toEqual({
      status: "We built the voice layer. Next: wire note import.",
      next_step: "Wire note import.",
      blocker: "Outlook auth.",
    });
    expect(plainDraft("just a line")).toEqual({ status: "Just a line", next_step: null, blocker: null });
  });
  it("cleans fields", () => {
    expect(cleanField("- [ ] Next: ship it — today")).toBe("Ship it, today");
    expect(cleanField("none")).toBeNull();
    expect(cleanField("x".repeat(400))!.length).toBe(280);
  });
  it("reads the model reply, with crisis and bad replies", () => {
    expect(parsePasteReply('ok {"crisis": false, "status": "Drafted.", "next_step": "send it", "blocker": null}')).toEqual({ status: "Drafted.", next_step: "Send it", blocker: null });
    expect(parsePasteReply('{"crisis": true}')).toBe("crisis");
    expect(parsePasteReply("no json")).toBeNull();
    expect(parsePasteReply('{"status": null, "next_step": "", "blocker": "none"}')).toBeNull();
    expect(parsePasteReply('{"status": "I want to kill myself"}')).toBe("crisis");
  });
  it("event text", () => {
    expect(pasteEvent({ status: "Drafted.", next_step: "Send it", blocker: null })).toBe("Pasted status: Drafted. Next step: Send it");
    expect(pasteEvent({ status: null, next_step: null, blocker: "Auth" })).toBe("Pasted a status. In the way: Auth");
  });
});

describe("paste API", () => {
  const setup = async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    const id = (await env.DB.prepare(`SELECT id FROM threads WHERE slug = 'portico'`).first<{ id: number }>())!.id;
    return { env, id };
  };
  const post = (env: Env, path: string, body: unknown, fetchImpl?: typeof fetch) =>
    handlePaste(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, new URL(`https://x${path}`), { now: () => NOW, fetchImpl })
      .then(async (r) => ({ status: r!.status, body: (await r!.json()) as any }));

  it("drafts with the plain parser when there is no key, and stores nothing", async () => {
    const { env, id } = await setup();
    const r = await post(env, `/api/restart/${id}/paste`, { text: STATUS });
    expect(r.status).toBe(200);
    expect(r.body.source).toBe("plain");
    expect(r.body.draft.next_step).toBe("Send the sample to one RIA");
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM thread_events WHERE source = 'paste'`).first("n")).toBe(0);
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM restart_kits`).first("n")).toBe(0);
  });

  it("uses Haiku when it can, with the coach rules first", async () => {
    const { env, id } = await setup();
    env.ANTHROPIC_API_KEY = "sk-ant-test";
    let sent: any = null;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init!.body));
      return Response.json({ content: [{ type: "text", text: '{"crisis": false, "status": "Report drafted.", "next_step": "Send it to one RIA", "blocker": "Logo from Ana"}' }], usage: { input_tokens: 100, output_tokens: 30 } });
    }) as typeof fetch;
    const r = await post(env, `/api/restart/${id}/paste`, { text: STATUS }, f);
    expect(r.body).toMatchObject({ source: "coach", draft: { status: "Report drafted.", next_step: "Send it to one RIA", blocker: "Logo from Ana" } });
    expect(sent.model).toBe("claude-haiku-5-5");
    expect(JSON.stringify(sent.system)).toMatch(/988/);
    expect(JSON.stringify(sent.system)).toMatch(/Never copy names of clients/);
  });

  it("crisis words stop before any model call and store nothing", async () => {
    const { env, id } = await setup();
    env.ANTHROPIC_API_KEY = "sk-ant-test";
    let called = false;
    const f = (async () => { called = true; return Response.json({}); }) as unknown as typeof fetch;
    const r = await post(env, `/api/restart/${id}/paste`, { text: "Status: I want to end my life" }, f);
    expect(r.body.crisis).toBeTruthy();
    expect(called).toBe(false);
    expect(await env.DB.prepare(`SELECT job FROM run_log ORDER BY id DESC LIMIT 1`).first("job")).toBe("crisis_protocol");
  });

  it("save writes the kit status, next step, activity and one event", async () => {
    const { env, id } = await setup();
    const r = await post(env, `/api/restart/${id}/paste/save`, { status: "Report drafted.", next_step: "Send it to one RIA", blocker: "" });
    expect(r.body).toEqual({ ok: true, saved: { status: "Report drafted.", next_step: "Send it to one RIA", blocker: null } });
    const t = await env.DB.prepare(`SELECT next_step, last_activity_at, activity_source FROM threads WHERE id = ?`).bind(id).first<any>();
    expect(t).toEqual({ next_step: "Send it to one RIA", last_activity_at: NOW.toISOString(), activity_source: "paste" });
    const k = await env.DB.prepare(`SELECT status_note, status_source FROM restart_kits WHERE thread_id = ?`).bind(id).first<any>();
    expect(k).toEqual({ status_note: "Report drafted.", status_source: "paste" });
    expect(await env.DB.prepare(`SELECT summary FROM thread_events WHERE source = 'paste'`).first("summary")).toBe("Pasted status: Report drafted. Next step: Send it to one RIA");
  });

  it("refuses empty input, unknown threads and GET", async () => {
    const { env, id } = await setup();
    expect((await post(env, `/api/restart/${id}/paste`, { text: "  " })).status).toBe(400);
    expect((await post(env, `/api/restart/${id}/paste/save`, { status: "", next_step: null })).status).toBe(400);
    expect((await post(env, `/api/restart/99999/paste`, { text: "x" })).status).toBe(404);
    const g = await handlePaste(new Request(`https://x/api/restart/${id}/paste`), env, new URL(`https://x/api/restart/${id}/paste`));
    expect(g!.status).toBe(405);
  });
});
