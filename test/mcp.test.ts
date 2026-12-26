import { describe, expect, it } from "vitest";
import { handleMcp, TOOLS, tokenOk } from "../src/mcp";
import type { Env } from "../src/env";

const TOKEN = "t".repeat(40);
const env = { MCP_TOKEN: TOKEN, APP_PASSWORD: "pw-for-test", ENVIRONMENT: "preview" } as unknown as Env;
const seen: Request[] = [];
const dispatch = async (r: Request) => {
  seen.push(r);
  return new Response(JSON.stringify({ path: new URL(r.url).pathname, method: r.method, body: r.method === "POST" ? await r.json() : null }), { status: 200 });
};
const post = (path: string, body: unknown) =>
  handleMcp(new Request("https://x.test" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, new URL("https://x.test" + path), dispatch);

describe("chat connection (MCP)", () => {
  it("is off without a token, and a wrong token gets 404", async () => {
    expect(tokenOk({} as Env, `/mcp/${TOKEN}`)).toBe(false);
    expect(tokenOk({ MCP_TOKEN: "short" } as unknown as Env, "/mcp/short")).toBe(false);
    expect((await post("/mcp/" + "x".repeat(40), { jsonrpc: "2.0", id: 1, method: "ping" }))!.status).toBe(404);
    expect((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "ping" }))!.status).toBe(404);
    expect(await handleMcp(new Request("https://x.test/api/home"), env, new URL("https://x.test/api/home"), dispatch)).toBeNull();
  });

  it("answers initialize, tools/list and notifications", async () => {
    const init = await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }))!.json() as any;
    expect(init.result.serverInfo.name).toBe("uncover");
    expect(init.result.instructions).toMatch(/988/);
    const list = await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 2, method: "tools/list" }))!.json() as any;
    expect(list.result.tools.map((t: any) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect((await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", method: "notifications/initialized" }))!.status).toBe(202);
  });

  it("calls the app API with an internal session and returns its answer", async () => {
    seen.length = 0;
    const r = await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "uncover_capture", arguments: { text: "an idea" } } }))!.json() as any;
    const out = JSON.parse(r.result.content[0].text);
    expect(out).toEqual({ path: "/api/home/capture", method: "POST", body: { text: "an idea" } });
    expect(seen[0]!.headers.get("cookie")).toMatch(/^uc_session=\d+\./);
    expect(r.result.isError).toBe(false);
  });

  it("starts and ends a focus session through the app's focus routes", async () => {
    seen.length = 0;
    const call = async (name: string, args: unknown) =>
      JSON.parse(((await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name, arguments: args } }))!.json()) as any).result.content[0].text);
    expect(await call("uncover_focus_start", { thread_id: 4, minutes: 25 })).toEqual({ path: "/api/focus/start", method: "POST", body: { thread_id: 4, minutes: 25, step: null } });
    expect(await call("uncover_focus_end", { session_id: 9, outcome: "moved", next_step: "Draft the outline" })).toEqual({
      path: "/api/focus/end", method: "POST", body: { session_id: 9, outcome: "moved", next_step: "Draft the outline" },
    });
    expect(await call("uncover_focus", {})).toEqual({ path: "/api/focus", method: "GET", body: null });
  });

  it("reports an unknown tool and an unknown method", async () => {
    const r = await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "send_email" } }))!.json() as any;
    expect(r.result.isError).toBe(true);
    const m = await (await post(`/mcp/${TOKEN}`, { jsonrpc: "2.0", id: 5, method: "resources/list" }))!.json() as any;
    expect(m.error.code).toBe(-32601);
  });

  it("has no tool that sends anything to other people", () => {
    for (const t of TOOLS) expect(t.name).not.toMatch(/send|email|message|post_to/);
  });
});
