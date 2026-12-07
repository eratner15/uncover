// Repair helper API (M4 item 4).
//   POST /api/repair        { act, what? }  -> { lines: 3 drafts, source }. Saves nothing. "what" is never stored.
//   POST /api/repair/used   { act, mode: say | text } -> counts that he drafted a repair (no words stored)
// Draft only: the app never sends a message to anyone. He copies the line, or says it himself.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { isRepairAct, parseRepairReply, REPAIR_ACTS, REPAIR_JOB, REPAIR_WHAT_MAX, stockRepairs } from "./shared/repair";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleRepair(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/repair(\/used)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  if (!isRepairAct(body.act)) return json({ error: "bad_request", reason: "pick what you did" }, 400);
  const act = body.act;
  const now = (deps.now ?? (() => new Date()))();

  if (m[1]) {
    const mode = body.mode === "text" ? "text" : "say";
    await env.DB.prepare(`INSERT INTO repair_events (act, mode, created_at) VALUES (?, ?, ?)`).bind(act, mode, now.toISOString()).run();
    return json({ ok: true });
  }

  const what = typeof body.what === "string" ? body.what.slice(0, REPAIR_WHAT_MAX).trim() : "";
  if (suggestsCrisis(what)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const stock = stockRepairs(act);
  if (!what) return json({ lines: stock, source: "stock", notice: null });
  let notice: string | null = null;
  try {
    const did = REPAIR_ACTS.find((a) => a.key === act)!.label;
    const r = await callClaude(env, { job: "repair_draft", system: REPAIR_JOB, messages: [{ role: "user", content: `What he did: ${did}.\nWhat happened, in his words: ${what}` }], fetchImpl: deps.fetchImpl, now: deps.now });
    const parsed = parseRepairReply(r.text);
    if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    if (parsed) return json({ lines: parsed, source: "coach", notice: null });
    notice = "Here are plain lines. Change any word.";
  } catch (e) {
    notice = e instanceof ConfigError ? null
      : e instanceof BudgetExceededError ? "This month's API budget is used up. Here are plain lines."
      : "The coach did not answer. Here are plain lines.";
  }
  return json({ lines: stock, source: "stock", notice });
}
