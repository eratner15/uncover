// Stall detection (M3 item 1, MASTER_PROMPT.md Phase 7) and the Stall Heatmap API (section 8.3).
//   detectStalls(env)   daily cron and before every read: stall idle active threads, revive moving ones
//   GET /api/stalls     the heatmap: stalled threads by stage and domain, with one plain line
// Never touches his own blocker answer (stall_reason) or a stage he set. Logs one run_log row per run.
import type { Env } from "./env";
import { writeRunLog } from "./runlog";
import { DOMAINS } from "./shared/map";
import { decideStall, heatLine, heatmap, idleDays, inferStage, REVIVE_TEXT, stallEventText, STAGES, type StallThread } from "./shared/stall";

/** Thread event sources that are real work (not answers about the work). */
export const WORK_SOURCES = ["github", "notion", "focus", "frozen", "restart_kit", "transition", "paste"] as const;

type Row = StallThread & { id: number; stall_reason: string | null; definition_of_done: string | null; stall_stage: string | null; stall_stage_source: string | null };

export async function detectStalls(env: Env, now: Date = new Date()): Promise<{ stalled: number; revived: number }> {
  const startedAt = now.toISOString();
  try {
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.status, t.domain, t.merged_into, t.last_activity_at, t.created_at, t.stalled_by, t.stalled_at,
              t.stall_reason, t.definition_of_done, t.stall_stage, t.stall_stage_source
       FROM threads t WHERE t.status IN ('active','stalled') OR t.stalled_by IS NOT NULL`,
    ).all<Row>();
    const placeholders = WORK_SOURCES.map(() => "?").join(",");
    const work = new Map<number, number>();
    const ev = await env.DB.prepare(`SELECT thread_id, COUNT(*) AS n FROM thread_events WHERE source IN (${placeholders}) GROUP BY thread_id`).bind(...WORK_SOURCES).all<{ thread_id: number; n: number }>();
    for (const r of ev.results) work.set(r.thread_id, (work.get(r.thread_id) ?? 0) + r.n);

    const stamp = now.toISOString();
    const stmts: D1PreparedStatement[] = [];
    let stalled = 0;
    let revived = 0;
    for (const t of results) {
      const action = decideStall(t, now);
      const stage = inferStage({ goal: t.definition_of_done, blocker: t.stall_reason, work: work.get(t.id) ?? 0 });
      const mayStage = t.stall_stage_source !== "evan";
      if (action === "stall") {
        stalled++;
        stmts.push(
          env.DB.prepare(`UPDATE threads SET status = 'stalled', stalled_by = 'detector', stalled_at = ?,
                            stall_stage = CASE WHEN ? THEN ? ELSE stall_stage END,
                            stall_stage_source = CASE WHEN ? THEN 'detector' ELSE stall_stage_source END, updated_at = ? WHERE id = ?`)
            .bind(stamp, mayStage ? 1 : 0, stage, mayStage ? 1 : 0, stamp, t.id),
          env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'stall_detector', ?, ?)`).bind(t.id, stallEventText(idleDays(t, now)), stamp),
        );
      } else if (action === "revive") {
        revived++;
        stmts.push(
          env.DB.prepare(`UPDATE threads SET status = 'active', stalled_by = NULL, stalled_at = NULL, updated_at = ? WHERE id = ?`).bind(stamp, t.id),
          env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'stall_detector', ?, ?)`).bind(t.id, REVIVE_TEXT, stamp),
        );
      } else if (t.status === "stalled") {
        // A stall from his own answers (sweep "Stuck", a rescued dead thread) is his, and gets a stage guess.
        if (t.stalled_by == null || (mayStage && t.stall_stage !== stage)) {
          stmts.push(env.DB.prepare(`UPDATE threads SET stalled_by = COALESCE(stalled_by, 'evan'), stalled_at = COALESCE(stalled_at, last_activity_at, ?),
                                       stall_stage = CASE WHEN ? THEN ? ELSE stall_stage END,
                                       stall_stage_source = CASE WHEN ? THEN 'detector' ELSE stall_stage_source END WHERE id = ?`)
            .bind(stamp, mayStage ? 1 : 0, stage, mayStage ? 1 : 0, t.id));
        }
      } else if (t.stalled_by != null) {
        // Moved out of stalled some other way (triage, merge, park): the stall marks go.
        stmts.push(env.DB.prepare(`UPDATE threads SET stalled_by = NULL, stalled_at = NULL WHERE id = ?`).bind(t.id));
      }
    }
    if (stmts.length) await env.DB.batch(stmts);
    await writeRunLog(env.DB, { job: "stall_detect", status: "ok", startedAt, finishedAt: new Date().toISOString() });
    return { stalled, revived };
  } catch (err) {
    await writeRunLog(env.DB, { job: "stall_detect", status: "error", error: String(err), startedAt }).catch(() => undefined);
    return { stalled: 0, revived: 0 };
  }
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function stallMap(env: Env, now: Date) {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, stall_stage, stalled_by, last_activity_at, created_at FROM threads WHERE status = 'stalled' AND domain != 'Self' AND merged_into IS NULL`,
  ).all<{ id: number; name: string; domain: string; stall_stage: string | null; stalled_by: string | null; last_activity_at: string | null; created_at: string }>();
  const threads = results.map((t) => ({ ...t, idle_days: idleDays(t, now) }));
  const map = heatmap(threads, DOMAINS);
  return { stages: STAGES, domains: DOMAINS, ...map, line: heatLine(map.byStage, map.total) };
}

export async function handleStalls(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (url.pathname !== "/api/stalls") return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  const now = (deps.now ?? (() => new Date()))();
  await detectStalls(env, now);
  return json(await stallMap(env, now));
}
