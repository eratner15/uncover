// GitHub activity and STATUS.md (M3 item 2, MASTER_PROMPT.md section 11.1). Read only.
// Runs daily after the repo sync and match, before stall detection, so new commits move a stalled thread.
// For each repo tied to an open thread that was pushed since the last check:
//   1. New commits on the default branch -> one thread event ("3 commits on main. Latest: ...") and activity.
//   2. The repo's STATUS.md -> the restart kit's "Last status", unless Evan wrote that line himself.
// LCS threads: commit count only, no messages, no STATUS.md (section 3.5, no LCS client data).
import type { Env } from "./env";
import { writeRunLog } from "./runlog";
import { markConnector } from "./repos";
import { commitEvent, commitLine, sinceFor, statusSummary } from "./shared/github";

const MAX_REPOS = 40;
const gh = (token: string, accept = "application/vnd.github+json") => ({
  authorization: `Bearer ${token}`,
  accept,
  "user-agent": "uncover-repo-activity",
  "x-github-api-version": "2022-11-28",
});

type Commit = { sha: string; commit: { message: string; committer?: { date?: string } | null; author?: { date?: string } | null } };
type Row = { id: number; full_name: string; html_url: string | null; default_branch: string | null; pushed_at: string | null; activity_checked_at: string | null; last_commit_sha: string | null; thread_id: number; domain: string };

class RateLimited extends Error {}

async function commitsSince(token: string, repo: Row, since: string, fetchImpl: typeof fetch): Promise<Commit[]> {
  const branch = encodeURIComponent(repo.default_branch || "main");
  const res = await fetchImpl(`https://api.github.com/repos/${repo.full_name}/commits?sha=${branch}&since=${encodeURIComponent(since)}&per_page=100`, { headers: gh(token) });
  if (res.status === 409) return []; // empty repo
  if (res.status === 403 || res.status === 429) throw new RateLimited(`GitHub ${res.status}`);
  if (!res.ok) throw new Error(`GitHub ${res.status} on commits for ${repo.full_name}`);
  return (await res.json()) as Commit[];
}

async function statusFile(token: string, repo: Row, fetchImpl: typeof fetch): Promise<string | null> {
  const ref = encodeURIComponent(repo.default_branch || "main");
  const res = await fetchImpl(`https://api.github.com/repos/${repo.full_name}/contents/STATUS.md?ref=${ref}`, { headers: gh(token, "application/vnd.github.raw") });
  if (res.status === 404) return null;
  if (res.status === 403 || res.status === 429) throw new RateLimited(`GitHub ${res.status}`);
  if (!res.ok) throw new Error(`GitHub ${res.status} on STATUS.md for ${repo.full_name}`);
  return (await res.text()).slice(0, 20000);
}

export async function syncRepoActivity(env: Env, fetchImpl: typeof fetch = fetch, now: () => Date = () => new Date()): Promise<{ repos: number; events: number; statuses: number }> {
  const startedAt = now().toISOString();
  const none = { repos: 0, events: 0, statuses: 0 };
  if (!env.GITHUB_TOKEN) {
    await writeRunLog(env.DB, { job: "repo_activity", status: "skipped_config", error: "GITHUB_TOKEN is not set", startedAt });
    return none;
  }
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.full_name, r.html_url, r.default_branch, r.pushed_at, r.activity_checked_at, r.last_commit_sha, r.thread_id, t.domain
     FROM repos r JOIN threads t ON t.id = r.thread_id
     WHERE r.is_archived = 0 AND t.status NOT IN ('killed','done')
       AND (r.activity_checked_at IS NULL OR (r.pushed_at IS NOT NULL AND r.pushed_at > r.activity_checked_at))
     ORDER BY COALESCE(r.pushed_at, '') DESC LIMIT ?`,
  ).bind(MAX_REPOS).all<Row>();

  const out = { ...none };
  const errors: string[] = [];
  for (const repo of results) {
    const stamp = now().toISOString();
    const lcs = repo.domain === "LCS";
    try {
      const commits = (await commitsSince(env.GITHUB_TOKEN, repo, sinceFor(repo.activity_checked_at, now()), fetchImpl))
        .filter((c) => c.sha !== repo.last_commit_sha);
      const stmts: D1PreparedStatement[] = [];
      if (commits.length) {
        const newest = commits[0]!;
        const at = newest.commit.committer?.date ?? newest.commit.author?.date ?? stamp;
        const text = commitEvent(commits.length, repo.default_branch || "main", lcs ? null : commitLine(newest.commit.message), lcs);
        stmts.push(
          env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'github', ?, ?)`).bind(repo.thread_id, text, at),
          env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = 'github', updated_at = ? WHERE id = ? AND (last_activity_at IS NULL OR last_activity_at < ?)`)
            .bind(at, stamp, repo.thread_id, at),
        );
        out.events++;
      }
      if (!lcs) {
        const md = await statusFile(env.GITHUB_TOKEN, repo, fetchImpl);
        const note = md ? statusSummary(md) : null;
        if (note) {
          stmts.push(env.DB.prepare(
            `INSERT INTO restart_kits (thread_id, repo_url, status_note, status_source, status_at, updated_at) VALUES (?, ?, ?, 'github', ?, ?)
             ON CONFLICT(thread_id) DO UPDATE SET status_note = excluded.status_note, status_source = 'github', status_at = excluded.status_at,
               repo_url = COALESCE(restart_kits.repo_url, excluded.repo_url), updated_at = excluded.updated_at
             WHERE restart_kits.status_source IS NULL OR restart_kits.status_source = 'github'`,
          ).bind(repo.thread_id, repo.html_url, note, stamp, stamp));
          out.statuses++;
        }
      }
      stmts.push(env.DB.prepare(`UPDATE repos SET activity_checked_at = ?, last_commit_sha = COALESCE(?, last_commit_sha), updated_at = ? WHERE id = ?`)
        .bind(stamp, commits[0]?.sha ?? null, stamp, repo.id));
      await env.DB.batch(stmts);
      out.repos++;
    } catch (err) {
      errors.push(String(err));
      if (err instanceof RateLimited) break;
    }
  }
  const finishedAt = now().toISOString();
  await markConnector(env.DB, errors.length === 0, finishedAt, errors[0]);
  await writeRunLog(env.DB, { job: "repo_activity", status: errors.length ? "error" : "ok", error: errors.length ? errors.slice(0, 3).join("; ") : null, startedAt, finishedAt });
  return out;
}
