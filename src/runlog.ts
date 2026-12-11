// run_log writes. Every agent job writes one row (MASTER_PROMPT.md sections 5 and 16).

export type RunStatus = "ok" | "error" | "skipped_budget" | "skipped_config";

export interface RunLogEntry {
  job: string;
  model?: string | null;
  effort?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cacheWriteTokens?: number;
  cacheReadTokens?: number;
  costUsd?: number;
  status: RunStatus;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

export async function writeRunLog(db: D1Database, e: RunLogEntry): Promise<void> {
  const input = e.inputTokens ?? 0;
  const output = e.outputTokens ?? 0;
  const cw = e.cacheWriteTokens ?? 0;
  const cr = e.cacheReadTokens ?? 0;
  await db
    .prepare(
      `INSERT INTO run_log (job, model, effort, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, tokens, cost_usd, status, error, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      e.job,
      e.model ?? null,
      e.effort ?? null,
      input,
      output,
      cw,
      cr,
      input + output + cw + cr,
      e.costUsd ?? 0,
      e.status,
      e.error ? e.error.slice(0, 2000) : null,
      e.startedAt,
      e.finishedAt ?? new Date().toISOString(),
    )
    .run();
}

/** Sum of cost_usd for the calendar month (UTC) that contains `now`. */
export async function monthToDateCost(db: D1Database, now: Date = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const row = await db
    .prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS total FROM run_log WHERE started_at >= ?`)
    .bind(start)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

/** Short, one-line error text for run_log and logs: the error type and the start of its message. */
export function errorSummary(e: unknown, max = 200): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`.replace(/\s+/g, " ").slice(0, max);
  return `Thrown: ${typeof e}`;
}

/**
 * Runs one cron job. A failure never throws out of here: it goes to console.error and to a run_log
 * row with status "error", so the settings screen can show it (GET /api/health/jobs).
 */
export async function runCronJob(db: D1Database, job: string, fn: () => Promise<unknown>): Promise<void> {
  const startedAt = new Date().toISOString();
  try {
    await fn();
  } catch (e) {
    const error = errorSummary(e);
    console.error(JSON.stringify({ level: "error", event: "cron_job_failed", job, error }));
    await writeRunLog(db, { job, status: "error", error, startedAt }).catch((logErr) => {
      console.error(JSON.stringify({ level: "error", event: "run_log_write_failed", job, error: errorSummary(logErr) }));
    });
  }
}
