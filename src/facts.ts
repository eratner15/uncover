// Check the facts + opposite action API (M4 item 5).
//   POST /api/facts        { emotion, before, text } -> a draft { facts, story, fits, why, action }. Saves nothing.
//   POST /api/facts/save   { emotion, before, after, facts, story, fits, action, from } -> stored only encrypted
// Sonnet (job check_facts, coach rules first) drafts when it can; without a model his words go in "Story" and he sorts them.
// Crisis words stop before any model call (here and on the phone). The app never sends anything to anyone.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { encryptField, importKey } from "./crypto";
import {
  cleanFactLine, cleanLines, EMOTIONS, FACTS_ACTION_MAX, FACTS_JOB, FACTS_TEXT_MAX, factsText, intensityLine,
  isEmotion, isFits, isIntensity, parseFactsReply, plainFacts, type FactsDraft,
} from "./shared/facts";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleFacts(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/facts(\/save)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  if (!isEmotion(body.emotion)) return json({ error: "bad_request", reason: "pick a feeling" }, 400);
  if (!isIntensity(body.before)) return json({ error: "bad_request", reason: "rate it from 1 to 10" }, 400);
  const emotion = body.emotion;
  const before = body.before;
  const now = (deps.now ?? (() => new Date()))();

  if (!m[1]) {
    const text = typeof body.text === "string" ? body.text.slice(0, FACTS_TEXT_MAX).trim() : "";
    if (!text) return json({ error: "bad_request", reason: "say what happened first" }, 400);
    if (suggestsCrisis(text)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let draft: FactsDraft | null = null;
    let notice: string | null = null;
    try {
      const feeling = EMOTIONS.find((e) => e.key === emotion)!.label;
      const r = await callClaude(env, { job: "check_facts", system: FACTS_JOB, messages: [{ role: "user", content: `Feeling: ${feeling}, ${before} of 10.\nWhat happened, in his words:\n${text}` }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parseFactsReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) draft = parsed; else notice = "I could not read that well. Sort it yourself: move each line to Facts or Story.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Sort it yourself: what would a camera see?"
        : "The coach did not answer. Sort it yourself: what would a camera see?";
    }
    return json({ draft: draft ?? plainFacts(text), source: draft ? "coach" : "plain", notice });
  }

  if (!isIntensity(body.after)) return json({ error: "bad_request", reason: "rate it again from 1 to 10" }, 400);
  if (!isFits(body.fits)) return json({ error: "bad_request", reason: "say if it fits the facts" }, 400);
  const after = body.after;
  const facts = cleanLines(body.facts);
  const story = cleanLines(body.story);
  const action = cleanFactLine(body.action, FACTS_ACTION_MAX);
  if (!action) return json({ error: "bad_request", reason: "pick one action" }, 400);
  if (suggestsCrisis(factsText({ facts, story, action }))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const from = typeof body.from === "string" && /^[a-z0-9_-]{1,30}$/.test(body.from) ? body.from : "home";
  const line = intensityLine(before, after);

  if (!env.ENCRYPTION_KEY) return json({ ok: true, saved: false, line });
  const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), JSON.stringify({ emotion, before, after, facts, story, fits: body.fits, action }));
  await env.DB.prepare(`INSERT INTO facts_checks (check_enc, from_screen, created_at) VALUES (?, ?, ?)`).bind(enc, from, now.toISOString()).run();
  return json({ ok: true, saved: true, line });
}
