// RSD reframe API (M4 item 7).
//   POST /api/rsd        { sting, text } -> a draft { fact, story, generous, action }. Saves nothing.
//   POST /api/rsd/save   { sting, after, fact, story, generous, action_key, action } -> stored only encrypted
// Sonnet (job quick_reframe, coach rules first) drafts when it can; without a model his words go in the fact.
// Crisis words stop before any model call (here and on the phone). The app never sends anything to anyone.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { encryptField, importKey } from "./crypto";
import { cleanFactLine, cleanLines, isIntensity } from "./shared/facts";
import { isRsdAction, parseRsdReply, plainRsd, RSD_ACTIONS, RSD_JOB, RSD_LINE_MAX, RSD_TEXT_MAX, rsdText, stingLine, type RsdDraft } from "./shared/rsd";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleRsd(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/rsd(\/save)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  if (!isIntensity(body.sting)) return json({ error: "bad_request", reason: "rate the sting from 1 to 10" }, 400);
  const sting = body.sting;
  const now = (deps.now ?? (() => new Date()))();

  if (!m[1]) {
    const text = typeof body.text === "string" ? body.text.slice(0, RSD_TEXT_MAX).trim() : "";
    if (!text) return json({ error: "bad_request", reason: "say what happened first" }, 400);
    if (suggestsCrisis(text)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let draft: RsdDraft | null = null;
    let notice: string | null = null;
    try {
      const r = await callClaude(env, { job: "quick_reframe", system: RSD_JOB, messages: [{ role: "user", content: `How much it stings: ${sting} of 10.\nWhat happened, in his words:\n${text}` }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parseRsdReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) draft = parsed; else notice = "I could not read that well. Write the story yourself, then pick a reading.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Write the story yourself, then pick a reading."
        : "The coach did not answer. Write the story yourself, then pick a reading.";
    }
    return json({ draft: draft ?? plainRsd(text), source: draft ? "coach" : "plain", notice });
  }

  if (!isIntensity(body.after)) return json({ error: "bad_request", reason: "rate the sting again from 1 to 10" }, 400);
  if (!isRsdAction(body.action_key)) return json({ error: "bad_request", reason: "pick one action, or no action" }, 400);
  const after = body.after;
  const actionKey = body.action_key;
  const fact = cleanLines(body.fact);
  const story = cleanLines(body.story);
  const generous = cleanFactLine(body.generous, RSD_LINE_MAX);
  const action = cleanFactLine(body.action, RSD_LINE_MAX) ?? RSD_ACTIONS.find((a) => a.key === actionKey)?.label ?? null;
  if (!action) return json({ error: "bad_request", reason: "write your action" }, 400);
  if (suggestsCrisis(rsdText({ fact, story, generous, action }))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const line = stingLine(sting, after);

  if (!env.ENCRYPTION_KEY) return json({ ok: true, saved: false, line });
  const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), JSON.stringify({ sting, after, fact, story, generous, action }));
  await env.DB.prepare(`INSERT INTO rsd_reframes (reframe_enc, action_key, created_at) VALUES (?, ?, ?)`).bind(enc, actionKey, now.toISOString()).run();
  return json({ ok: true, saved: true, line });
}
