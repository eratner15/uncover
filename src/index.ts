// Uncover API Worker. Phase 1: health, read-only data endpoints, repo sync cron.
import { verifyAccess } from "./access";
import { budgetCap, BUDGET_STOP_FRACTION } from "./llm";
import { monthToDateCost } from "./runlog";
import { syncRepos } from "./repos";
import type { Env } from "./env";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  // Health is public and leaks nothing.
  if (url.pathname === "/health") return json({ ok: true, env: env.ENVIRONMENT });

  const access = await verifyAccess(request, env);
  if (!access.ok) return json({ error: "unauthorized", reason: access.reason }, 401);

  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  switch (url.pathname) {
    case "/api/threads": {
      const { results } = await env.DB.prepare(
        `SELECT id, slug, name, domain, status, description, last_heard, last_noted_at, next_step FROM threads ORDER BY domain, id`,
      ).all();
      return json({ threads: results });
    }
    case "/api/beliefs": {
      const { results } = await env.DB.prepare(
        `SELECT id, subject, statement, confidence, status, group_label, value_score FROM beliefs WHERE status != 'rejected' ORDER BY id`,
      ).all();
      return json({ beliefs: results });
    }
    case "/api/tools": {
      const { results } = await env.DB.prepare(`SELECT * FROM tools_registry ORDER BY id`).all();
      return json({ tools: results });
    }
    case "/api/cost": {
      const spent = await monthToDateCost(env.DB);
      const cap = budgetCap(env);
      return json({ month_to_date_usd: spent, cap_usd: cap, stop_at_usd: cap === null ? null : cap * BUDGET_STOP_FRACTION });
    }
    case "/api/connectors": {
      const { results } = await env.DB.prepare(`SELECT connector, status, consecutive_failures, last_success_at FROM connector_health ORDER BY id`).all();
      return json({ connectors: results });
    }
    default:
      return json({ error: "not_found" }, 404);
  }
}

export default {
  fetch: handle,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(syncRepos(env));
  },
} satisfies ExportedHandler<Env>;
