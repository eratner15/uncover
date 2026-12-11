import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const env = (): Env => ({ DB: makeD1(), ENVIRONMENT: "local", MONTHLY_BUDGET_USD: "50" });
const post = (e: Env, path: string, body: unknown) =>
  handle(new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e);

describe("feedback loop", () => {
  it("saves a note with its screen and context", async () => {
    const e = env();
    const r = await post(e, "/api/feedback", { kind: "bug", text: "  The Stuck button is too close to Dead. ", screen: "sweep", context: { thread_id: 4 } });
    expect(r.status).toBe(201);
    const row = await e.DB.prepare(`SELECT kind, text, screen, context, status FROM app_feedback`).first<Record<string, string>>();
    expect(row).toEqual({ kind: "bug", text: "The Stuck button is too close to Dead.", screen: "sweep", context: '{"thread_id":4}', status: "open" });
  });

  it("refuses a bad kind, empty text and a null body", async () => {
    const e = env();
    expect((await post(e, "/api/feedback", { kind: "rant", text: "x", screen: "home" })).status).toBe(400);
    expect((await post(e, "/api/feedback", { kind: "idea", text: "   ", screen: "home" })).status).toBe(400);
    expect((await post(e, "/api/feedback", null)).status).toBe(400);
  });

  it("shows each fix once on home", async () => {
    const e = env();
    await post(e, "/api/feedback", { kind: "confusing", text: "What is Not sure for?", screen: "sweep" });
    await e.DB.prepare(`UPDATE app_feedback SET status = 'fixed', resolution = 'Not sure now explains itself.', resolved_at = ? WHERE id = 1`).bind(new Date().toISOString()).run();
    const fixes = (await (await handle(new Request("https://x/api/feedback/fixes"), e)).json()) as { fixes: Array<{ id: number; resolution: string }> };
    expect(fixes.fixes).toEqual([{ id: 1, text: "What is Not sure for?", resolution: "Not sure now explains itself." }]);
    expect((await post(e, "/api/feedback/seen", { ids: [1] })).status).toBe(200);
    const again = (await (await handle(new Request("https://x/api/feedback/fixes"), e)).json()) as { fixes: unknown[] };
    expect(again.fixes).toEqual([]);
  });
});
