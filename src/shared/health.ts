// App health (production readiness, 2026-12-11): silent failures become visible on the settings screen.
// Pure summary of run_log rows. The SQL lives in src/index.ts (GET /api/health/jobs).
import { ago } from "./connectors";

/** Every job a cron trigger runs, with its run_log job name. Keep in step with scheduled() in src/index.ts. */
export const CRON_JOBS: ReadonlyArray<{ job: string; label: string }> = [
  { job: "repo_sync", label: "Repo sync" },
  { job: "repo_match", label: "Repo match" },
  { job: "repo_activity", label: "Repo activity" },
  { job: "notion_ingest", label: "Notion read" },
  { job: "stall_detect", label: "Stall check" },
  { job: "evening_push", label: "Evening ping" },
  { job: "transition_push", label: "Switch ping" },
];

/** run_log job name for a request that threw (top-level catch in src/index.ts). */
export const REQUEST_ERROR_JOB = "request_error";

export interface LastOkRow { job: string; last_ok_at: string | null }
export interface ErrorCountRow { job: string; errors: number }

export interface JobHealth { job: string; label: string; last_ok_at: string | null; errors_24h: number }
export interface HealthSummary { ok: boolean; jobs: JobHealth[]; request_errors_24h: number; lines: string[] }

const times = (n: number): string => (n === 1 ? "1 time" : `${n} times`);

/** Errors are counted over the last 24 hours ("today"). Last ok has no time limit. */
export function summarizeJobs(lastOk: LastOkRow[], errors: ErrorCountRow[], now: Date): HealthSummary {
  const okBy = new Map(lastOk.map((r) => [r.job, r.last_ok_at]));
  const errBy = new Map<string, number>();
  for (const r of errors) errBy.set(r.job, (errBy.get(r.job) ?? 0) + Math.max(0, Number(r.errors) || 0));

  const jobs: JobHealth[] = CRON_JOBS.map((j) => ({ job: j.job, label: j.label, last_ok_at: okBy.get(j.job) ?? null, errors_24h: errBy.get(j.job) ?? 0 }));
  const requestErrors = errBy.get(REQUEST_ERROR_JOB) ?? 0;

  const lines = jobs
    .filter((j) => j.errors_24h > 0)
    .map((j) => `${j.label} failed ${times(j.errors_24h)} today. Last worked ${ago(j.last_ok_at, now)}.`);
  if (requestErrors > 0) lines.push(`The app had a server error ${times(requestErrors)} today.`);
  const ok = lines.length === 0;
  return { ok, jobs, request_errors_24h: requestErrors, lines: ok ? ["All jobs ran."] : lines };
}
