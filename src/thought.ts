// Thought record API (M4 item 6, CBT).
//   GET  /api/thought        -> { traps: trap label counts for the last 30 days, stored: can it be saved }
//   POST /api/thought        { text } -> a draft { situation, thought, emotion, tags, balanced }. Saves nothing.
//   POST /api/thought/save   { situation, thought, emotion, before, tags, balanced, after } -> stored only encrypted
// Sonnet (job quick_reframe, coach rules first) drafts when it can; without a model his words go in the situation.
// Crisis words stop before any model call (here and on the phone). Without ENCRYPTION_KEY nothing is stored.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { encryptField, importKey } from "./crypto";
import { EMOTIONS, intensityLine, isEmotion, isIntensity, cleanFactLine } from "./shared/facts";
import { cleanTags, parseThoughtReply, plainThought, tagCounts, THOUGHT_FIELD_MAX, THOUGHT_JOB, THOUGHT_TEXT_MAX, thoughtText, type ThoughtDraft } from "./shared/thought";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleThought(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/thought(\/save)?\/?$/.exec(url.pathname);
  if (!m) return null;
  const now = (deps.now ?? (() => new Date()))();

  if (request.method === "GET" && !m[1]) {
    const since = new Date(now.getTime() - 30 * 86400_000).toISOString();
    const rows = await env.DB.prepare(`SELECT distortion_tags FROM thought_records WHERE created_at >= ?`).bind(since).all<{ distortion_tags: string }>();
    return json({ traps: tagCounts(rows.results ?? []), stored: !!env.ENCRYPTION_KEY });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);

  if (!m[1]) {
    const text = typeof body.text === "string" ? body.text.slice(0, THOUGHT_TEXT_MAX).trim() : "";
    if (!text) return json({ error: "bad_request", reason: "say what happened first" }, 400);
    if (suggestsCrisis(text)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let draft: ThoughtDraft | null = null;
    let notice: string | null = null;
    try {
      const r = await callClaude(env, { job: "quick_reframe", system: THOUGHT_JOB, messages: [{ role: "user", content: `What he said:\n${text}` }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parseThoughtReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) draft = parsed; else notice = "I could not read that well. Fill in the thought yourself.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Fill in the thought yourself."
        : "The coach did not answer. Fill in the thought yourself.";
    }
    return json({ draft: draft ?? plainThought(text), source: draft ? "coach" : "plain", notice });
  }

  const situation = cleanFactLine(body.situation, THOUGHT_FIELD_MAX);
  const thought = cleanFactLine(body.thought, THOUGHT_FIELD_MAX);
  const balanced = cleanFactLine(body.balanced, THOUGHT_FIELD_MAX);
  if (!situation || !thought) return json({ error: "bad_request", reason: "fill in what happened and the thought" }, 400);
  if (!isEmotion(body.emotion)) return json({ error: "bad_request", reason: "pick a feeling" }, 400);
  if (!isIntensity(body.before)) return json({ error: "bad_request", reason: "rate it from 1 to 10" }, 400);
  if (body.after != null && !isIntensity(body.after)) return json({ error: "bad_request", reason: "rate it again from 1 to 10" }, 400);
  const before = body.before;
  const after = body.after == null ? null : (body.after as number);
  const tags = cleanTags(body.tags);
  if (suggestsCrisis(thoughtText({ situation, thought, balanced: balanced ?? "" }))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const line = after == null ? null : intensityLine(before, after);

  if (!env.ENCRYPTION_KEY) return json({ ok: true, saved: false, line });
  const key = await importKey(env.ENCRYPTION_KEY);
  const enc = (v: string | null) => (v == null ? Promise.resolve(null) : encryptField(key, v));
  const emotion = EMOTIONS.find((e) => e.key === body.emotion)!.label;
  const r = await env.DB.prepare(
    `INSERT INTO thought_records (situation_enc, automatic_thought_enc, emotion_enc, intensity_before_enc, distortion_tags, balanced_thought_enc, intensity_after_enc, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(await enc(situation), await enc(thought), await enc(emotion), await enc(String(before)), JSON.stringify(tags), await enc(balanced), await enc(after == null ? null : String(after)), now.toISOString()).run();
  return json({ ok: true, saved: true, id: r.meta.last_row_id, line });
}
