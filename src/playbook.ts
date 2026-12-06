// Playbook API (M3 item 5, MASTER_PROMPT.md sections 1A.6 and 10.6.5).
//   GET  /api/playbook          live rules by category, graduated rules last, plus a kept experiment with no rule yet
//   POST /api/playbook          { rule, category, experiment_id? } add a rule (from a kept experiment or by hand)
//   POST /api/playbook/:id      { action: confirm | graduate | ungraduate | drop | edit, rule?, category? }
// "Graduate" means the habit is automatic: the app stops prompting for it (section 1A.6). Less app is success.
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis } from "./crisis";
import { cleanRule, grouped, guessCategory, isCategory, ruleFromExperiment, RuleError, type PlaybookRule } from "./shared/playbook";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const COLS = `id, category, rule, evidence_count, graduated, last_confirmed_at, graduated_at, source_experiment_id`;

/** A kept experiment that has no playbook rule yet: the review offers it as a rule. */
export async function pendingRule(env: Env): Promise<{ experiment_id: number; rule: string; category: string } | null> {
  const e = await env.DB.prepare(
    `SELECT e.id, e.hypothesis FROM experiments e WHERE e.verdict = 'keep'
       AND NOT EXISTS (SELECT 1 FROM playbook p WHERE p.source_experiment_id = e.id) ORDER BY e.id DESC LIMIT 1`,
  ).first<{ id: number; hypothesis: string }>();
  if (!e) return null;
  try {
    const rule = ruleFromExperiment(e.hypothesis);
    return { experiment_id: e.id, rule, category: guessCategory(rule) };
  } catch { return null; }
}

export async function addRule(env: Env, body: Record<string, unknown>, now: Date): Promise<number> {
  const rule = cleanRule(body.rule);
  const category = isCategory(body.category) ? body.category : guessCategory(rule);
  const expId = Number.isInteger(body.experiment_id) ? (body.experiment_id as number) : null;
  if (expId !== null && !(await env.DB.prepare(`SELECT id FROM experiments WHERE id = ?`).bind(expId).first())) throw new RuleError("unknown experiment");
  const stamp = now.toISOString();
  const r = await env.DB.prepare(`INSERT INTO playbook (category, rule, evidence_count, last_confirmed_at, source_experiment_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(category, rule, expId ? 1 : 0, expId ? stamp : null, expId, stamp).run();
  return Number(r.meta.last_row_id);
}

export async function playbookState(env: Env) {
  const { results } = await env.DB.prepare(`SELECT ${COLS} FROM playbook WHERE dropped_at IS NULL`).all<PlaybookRule>();
  return { groups: grouped(results), live: results.filter((r) => !r.graduated).length, graduated: results.filter((r) => r.graduated).length, pending: await pendingRule(env) };
}

export async function handlePlaybook(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  const m = /^\/api\/playbook(?:\/(\d+))?\/?$/.exec(url.pathname);
  if (!m) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET" && !m[1]) return json(await playbookState(env));
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  try {
    if (!m[1]) {
      await addRule(env, body, now);
      return json(await playbookState(env), 201);
    }
    const id = Number(m[1]);
    const row = await env.DB.prepare(`SELECT id FROM playbook WHERE id = ? AND dropped_at IS NULL`).bind(id).first();
    if (!row) return json({ error: "not_found" }, 404);
    const stamp = now.toISOString();
    switch (body.action) {
      case "confirm":
        await env.DB.prepare(`UPDATE playbook SET evidence_count = evidence_count + 1, last_confirmed_at = ?, updated_at = ? WHERE id = ?`).bind(stamp, stamp, id).run();
        break;
      case "graduate":
        await env.DB.prepare(`UPDATE playbook SET graduated = 1, graduated_at = ?, updated_at = ? WHERE id = ?`).bind(stamp, stamp, id).run();
        break;
      case "ungraduate":
        await env.DB.prepare(`UPDATE playbook SET graduated = 0, graduated_at = NULL, updated_at = ? WHERE id = ?`).bind(stamp, id).run();
        break;
      case "drop":
        await env.DB.prepare(`UPDATE playbook SET dropped_at = ?, updated_at = ? WHERE id = ?`).bind(stamp, stamp, id).run();
        break;
      case "edit": {
        const rule = cleanRule(body.rule);
        const category = isCategory(body.category) ? body.category : null;
        await env.DB.prepare(`UPDATE playbook SET rule = ?, category = COALESCE(?, category), updated_at = ? WHERE id = ?`).bind(rule, category, stamp, id).run();
        break;
      }
      default:
        return json({ error: "bad_request", reason: "action must be confirm, graduate, ungraduate, drop or edit" }, 400);
    }
    return json(await playbookState(env));
  } catch (e) {
    if (e instanceof RuleError) {
      if (e.message === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      return json({ error: "bad_request", reason: e.message }, 400);
    }
    throw e;
  }
}
