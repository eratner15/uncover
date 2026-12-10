// First Uncover chapter 6 "What success looks like" (M9 item 1).
//   GET  /api/northstar         { stars }  the saved north stars
//   POST /api/northstar/draft   { answers: { lcs?, cafecito?, joy?, stop? } } -> { stars, source, notice } or { crisis }
//   POST /api/northstar/save    { stars: 1 to 5 strings } -> { stars }
// Answers are never stored: they go to the model (Opus, coach rules first) and come back as drafts. Saved stars are
// confirmed, stated `self` beliefs in the "North star" group, so the coach context reads them first.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { NORTH_GROUP, NORTH_JOB, NORTH_PROMPTS, cleanAnswers, cleanStars, parseNorthReply, plainStars } from "./shared/northstar";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function northStars(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT statement FROM beliefs WHERE subject = 'self' AND group_label = ? AND status = 'confirmed' ORDER BY id`)
    .bind(NORTH_GROUP).all<{ statement: string }>().catch(() => ({ results: [] as Array<{ statement: string }> }));
  return results.map((r) => r.statement);
}

export async function handleNorthStar(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/northstar(?:\/(draft|save))?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (!m[1]) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    return json({ stars: await northStars(env) });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  const now = (deps.now ?? (() => new Date()))();

  if (m[1] === "draft") {
    const answers = cleanAnswers(body.answers);
    const all = Object.values(answers).join("\n");
    if (!all) return json({ error: "bad_request", reason: "answer at least one prompt" }, 400);
    if (suggestsCrisis(all)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    const plain = plainStars(answers);
    let notice: string | null = null;
    try {
      const content = NORTH_PROMPTS.filter((p) => answers[p.key]).map((p) => `${p.prompt}\n${answers[p.key]}`).join("\n\n");
      const r = await callClaude(env, { job: "onboarding_interviewer", system: NORTH_JOB, messages: [{ role: "user", content }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parseNorthReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) return json({ stars: parsed, source: "coach", notice: null });
      notice = "Here is a plain draft from your words. Change anything.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Here is a plain draft from your words."
        : "The coach did not answer. Here is a plain draft from your words.";
    }
    return json({ stars: plain, source: "plain", notice });
  }

  const stars = cleanStars(body.stars);
  if (!stars) return json({ error: "bad_request", reason: "1 to 5 different statements, each 3 to 200 characters" }, 400);
  if (suggestsCrisis(stars.join("\n"))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const at = now.toISOString();
  await env.DB.batch([
    // Replace the whole set: north stars he removed are gone, not rejected.
    env.DB.prepare(`DELETE FROM beliefs WHERE subject = 'self' AND group_label = ?`).bind(NORTH_GROUP),
    ...stars.map((s) => env.DB.prepare(
      `INSERT INTO beliefs (subject, statement, confidence, status, group_label, value_score, last_confirmed_at, created_at, updated_at)
       VALUES ('self', ?, 'stated', 'confirmed', ?, 10, ?, ?, ?)
       ON CONFLICT(subject, statement) DO UPDATE SET confidence = 'stated', status = 'confirmed', group_label = excluded.group_label, value_score = 10, last_confirmed_at = excluded.last_confirmed_at, updated_at = excluded.updated_at`,
    ).bind(s, NORTH_GROUP, at, at, at)),
  ]);
  return json({ stars: await northStars(env) });
}
