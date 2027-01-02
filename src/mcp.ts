// Chat connection (chat-first week, Evan 2026-12-15: "Try chat first week").
// A small remote MCP server, so a Claude chat can read and update Uncover. Streamable HTTP, stateless, JSON only.
//   POST /mcp/<MCP_TOKEN>   JSON-RPC: initialize, tools/list, tools/call, ping
// Rules:
// - Off unless the MCP_TOKEN Worker secret is set. A wrong token gets 404, the same as no route.
// - Every tool calls the app's own API inside the Worker with a short internal session, so the same
//   checks run: input limits, the crisis check (care card, 988, nothing stored), encryption, the budget stop.
// - No tool sends a message to anyone. No tool reads encrypted health fields back out.
import { COOKIE, makeSession, same } from "./auth";
import type { Env } from "./env";
import { writeRunLog } from "./runlog";

type Json = Record<string, unknown>;
type Dispatch = (r: Request) => Promise<Response>;

export const MCP_PROTOCOL = "2025-06-18";
const MAX_TEXT = 24000;

export const MCP_INSTRUCTIONS = [
  "Uncover is Evan's personal ADHD and success coaching app. You are his coach in this chat; the app stores his threads, plan, ideas and reviews.",
  "Start a session with uncover_today. Keep replies short: one next step, not a list of ten.",
  "You coach; you are not a therapist and never diagnose.",
  "If a tool result has crisis: true, stop the task and show its message (988 call or text, a trusted person) before anything else.",
  "Uncover never sends messages to other people. Draft only.",
  "LCS (work) threads: talk about workload only, never client details.",
].join(" ");

interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  call: (args: Json) => { method: "GET" | "POST"; path: string; body?: Json };
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : undefined);

export const TOOLS: Tool[] = [
  {
    name: "uncover_today",
    description: "Today in Uncover: today's one thing, the next 2-minute step, the top three and their done state, energy and time, the active threads. Call this first.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/home" }),
  },
  {
    name: "uncover_map",
    description: "Evan's Map: every thread with its status (active, parked, unsure, closed), the chosen active 7, and recent activity.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/map" }),
  },
  {
    name: "uncover_plan_day",
    description: "Save today's morning plan: up to 3 top items (short strings, the first is the one thing). Energy and mood are optional, 1 to 5.",
    inputSchema: {
      type: "object",
      properties: {
        top_three: { type: "array", items: { type: "string" }, maxItems: 3 },
        energy: { type: "integer", minimum: 1, maximum: 5 },
        mood: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["top_three"],
    },
    call: (a) => ({ method: "POST", path: "/api/morning", body: { top_three: a.top_three, energy: int(a.energy) ?? null, mood: int(a.mood) ?? null } }),
  },
  {
    name: "uncover_mark_top",
    description: "Mark one of today's top three done or not done. index is 0, 1 or 2 (as uncover_today lists them).",
    inputSchema: { type: "object", properties: { index: { type: "integer", minimum: 0, maximum: 2 }, done: { type: "boolean" } }, required: ["index", "done"] },
    call: (a) => ({ method: "POST", path: "/api/home/top", body: { index: a.index, done: a.done } }),
  },
  {
    name: "uncover_capture",
    description: "Capture a thought or new idea to the idea inbox. It cools for 72 hours before it can become a thread. Use this for shiny new ideas instead of starting them.",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: 2000 } }, required: ["text"] },
    call: (a) => ({ method: "POST", path: "/api/home/capture", body: { text: str(a.text) ?? "" } }),
  },
  {
    name: "uncover_ideas",
    description: "The idea inbox: captured ideas, their cooling time, score and outcome.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/ideas" }),
  },
  {
    name: "uncover_evening_review",
    description: "Save tonight's evening review. At least one of rose, thorn, bud or biggest_win. Optional: grateful_for, tomorrow_first_step, ideas (new ideas go to the inbox), top_three_done (up to 3 booleans).",
    inputSchema: {
      type: "object",
      properties: {
        rose: { type: "string" },
        thorn: { type: "string" },
        bud: { type: "string" },
        biggest_win: { type: "string" },
        grateful_for: { type: "string" },
        tomorrow_first_step: { type: "string" },
        ideas: { type: "array", items: { type: "string" } },
        top_three_done: { type: "array", items: { type: "boolean" }, maxItems: 3 },
      },
    },
    call: (a) => ({
      method: "POST",
      path: "/api/evening",
      body: {
        fields: {
          rose: str(a.rose) ?? null,
          thorn: str(a.thorn) ?? null,
          bud: str(a.bud) ?? null,
          biggest_win: str(a.biggest_win) ?? null,
          grateful_for: str(a.grateful_for) ?? null,
          tomorrow_first_step: str(a.tomorrow_first_step) ?? null,
        },
        ideas: Array.isArray(a.ideas) ? a.ideas : [],
        top_three_done: Array.isArray(a.top_three_done) ? a.top_three_done : null,
      },
    }),
  },
  {
    name: "uncover_wins",
    description: "The Wins Wall: past wins by area.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/wins" }),
  },
  {
    name: "uncover_change_seven",
    description: "Change the active 7 on the Map: accept the current 7, add or remove a thread (thread_id), or swap (out_id, in_id). Thread ids come from uncover_map.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["accept", "add", "remove", "swap"] },
        thread_id: { type: "integer" },
        out_id: { type: "integer" },
        in_id: { type: "integer" },
      },
      required: ["action"],
    },
    call: (a) => ({ method: "POST", path: "/api/map/seven", body: { action: a.action, thread_id: a.thread_id, out_id: a.out_id, in_id: a.in_id } }),
  },
  {
    name: "uncover_close_thread",
    description: "Park a thread (it comes back later), kill it (closing is a win), or absorb it into another thread (into_id). Ask Evan before you kill or absorb.",
    inputSchema: {
      type: "object",
      properties: { thread_id: { type: "integer" }, action: { type: "string", enum: ["park", "kill", "absorb"] }, into_id: { type: "integer" } },
      required: ["thread_id", "action"],
    },
    call: (a) => ({ method: "POST", path: "/api/map/thread", body: { thread_id: a.thread_id, action: a.action, into_id: a.into_id } }),
  },
  {
    name: "uncover_weekly_review",
    description: "This week's review data: what moved, what stalled, patterns, the open experiment and north stars.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/review" }),
  },
  {
    name: "uncover_day_vs_plan",
    description: "Today against the plan: focus time logged so far against the typical weekday (Day Ring).",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/brain/today" }),
  },
  {
    name: "uncover_focus_start",
    description: "Start a focus session on one thread (thread_id from uncover_map or uncover_today) for 5 to 120 minutes. step is optional: the one small step for this session. Starting a new session ends a running one as switched. The result has active.id: keep it for uncover_focus_end.",
    inputSchema: {
      type: "object",
      properties: { thread_id: { type: "integer" }, minutes: { type: "integer", minimum: 5, maximum: 120 }, step: { type: "string", maxLength: 500 } },
      required: ["thread_id", "minutes"],
    },
    call: (a) => ({ method: "POST", path: "/api/focus/start", body: { thread_id: a.thread_id, minutes: a.minutes, step: str(a.step) ?? null } }),
  },
  {
    name: "uncover_focus_end",
    description: "End the running focus session. outcome is done, moved or stuck. next_step is optional and goes on the thread. Get session_id from uncover_focus_start or uncover_focus (active.id).",
    inputSchema: {
      type: "object",
      properties: { session_id: { type: "integer" }, outcome: { type: "string", enum: ["done", "moved", "stuck"] }, next_step: { type: "string", maxLength: 500 } },
      required: ["session_id", "outcome"],
    },
    call: (a) => ({ method: "POST", path: "/api/focus/end", body: { session_id: a.session_id, outcome: a.outcome, next_step: str(a.next_step) ?? null } }),
  },
  {
    name: "uncover_focus",
    description: "Focus now: the up-to-3 focus threads, the other threads, threads touched today, and the running session (active) if there is one.",
    inputSchema: { type: "object", properties: {} },
    call: () => ({ method: "GET", path: "/api/focus" }),
  },
];

const rpc = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** True when the path token matches MCP_TOKEN. Constant time. */
export function tokenOk(env: Env, pathname: string): boolean {
  const want = env.MCP_TOKEN?.trim();
  if (!want || want.length < 24) return false;
  const m = /^\/mcp\/([A-Za-z0-9_-]{24,128})\/?$/.exec(pathname);
  return !!m && same(m[1]!, want);
}

async function callTool(env: Env, origin: string, dispatch: Dispatch, name: string, args: Json): Promise<Json> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
  const { method, path, body } = tool.call(args ?? {});
  // Local dev signs in by itself and has no password to sign a session with.
  const headers: Record<string, string> = env.APP_PASSWORD ? { cookie: `${COOKIE}=${await makeSession(env)}` } : {};
  if (body) headers["content-type"] = "application/json";
  const res = await dispatch(new Request(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined }));
  // Count chat use for the chat-first week report: the tool name only, never the text.
  await writeRunLog(env.DB, { job: `mcp_${tool.name}`, status: res.status >= 400 ? "error" : "ok", error: res.status >= 400 ? `HTTP ${res.status}` : null, startedAt: new Date().toISOString() }).catch(() => {});
  let text = await res.text();
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) + "\n[cut: the result was longer]";
  return { content: [{ type: "text", text }], isError: res.status >= 400 };
}

async function answer(env: Env, origin: string, dispatch: Dispatch, msg: Json): Promise<Json | null> {
  const id = msg.id;
  const method = msg.method;
  if (typeof method !== "string") return rpcError(id, -32600, "invalid request");
  if (id === undefined || id === null) return null; // a notification: no reply
  const params = (msg.params ?? {}) as Json;
  switch (method) {
    case "initialize":
      return rpc(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : MCP_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "uncover", version: "1.0.0" },
        instructions: MCP_INSTRUCTIONS,
      });
    case "ping":
      return rpc(id, {});
    case "tools/list":
      return rpc(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call":
      return rpc(id, await callTool(env, origin, dispatch, String(params.name ?? ""), (params.arguments ?? {}) as Json));
    default:
      return rpcError(id, -32601, `method not found: ${method}`);
  }
}

/** Route /mcp/<token>. Returns null for any other path. */
export async function handleMcp(request: Request, env: Env, url: URL, dispatch: Dispatch): Promise<Response | null> {
  if (url.pathname !== "/mcp" && !url.pathname.startsWith("/mcp/")) return null;
  if (!tokenOk(env, url.pathname)) return new Response("not found", { status: 404 });
  const h = { "content-type": "application/json", "cache-control": "no-store" };
  if (request.method === "GET" || request.method === "DELETE") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  let msg: unknown;
  try {
    msg = await request.json();
  } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, "parse error")), { status: 400, headers: h });
  }
  const list = Array.isArray(msg) ? msg : [msg];
  const out: Json[] = [];
  for (const m of list) {
    const r = m && typeof m === "object" ? await answer(env, url.origin, dispatch, m as Json) : rpcError(null, -32600, "invalid request");
    if (r) out.push(r);
  }
  if (!out.length) return new Response(null, { status: 202 });
  return new Response(JSON.stringify(Array.isArray(msg) ? out : out[0]), { status: 200, headers: h });
}
