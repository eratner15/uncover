// GitHub repo inventory sync into the `repos` table (STATUS.md Phase 1 item 5).
// Read-only. Keeps any existing thread match; only refreshes repo metadata.
import type { Env } from "./env";
import { writeRunLog } from "./runlog";

export interface GhRepo {
  full_name: string;
  name: string;
  owner: { login: string };
  description: string | null;
  html_url: string;
  default_branch: string;
  private: boolean;
  archived: boolean;
  fork: boolean;
  pushed_at: string | null;
}

const PER_PAGE = 100;
const MAX_PAGES = 20;

/** Lists every repo the token can see (owned, org member, collaborator). Pages explicitly. */
export async function listRepos(token: string, fetchImpl: typeof fetch = fetch): Promise<GhRepo[]> {
  const all: GhRepo[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `https://api.github.com/user/repos?affiliation=owner,organization_member,collaborator&per_page=${PER_PAGE}&page=${page}&sort=pushed`;
    const res = await fetchImpl(url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "user-agent": "uncover-repo-sync",
        "x-github-api-version": "2022-11-28",
      },
    });
    if (!res.ok) throw new Error(`GitHub ${res.status} on page ${page}`);
    const batch = (await res.json()) as GhRepo[];
    all.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return all;
}

export function filterOwners(repos: GhRepo[], owners: string | undefined): GhRepo[] {
  const list = (owners ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return repos;
  return repos.filter((r) => list.includes(r.owner.login.toLowerCase()));
}

export async function upsertRepos(db: D1Database, repos: GhRepo[], nowIso: string): Promise<number> {
  const stmt = db.prepare(
    `INSERT INTO repos (full_name, owner, name, description, html_url, default_branch, is_private, is_archived, is_fork, pushed_at, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(full_name) DO UPDATE SET
       description = excluded.description,
       html_url = excluded.html_url,
       default_branch = excluded.default_branch,
       is_private = excluded.is_private,
       is_archived = excluded.is_archived,
       is_fork = excluded.is_fork,
       pushed_at = excluded.pushed_at,
       synced_at = excluded.synced_at,
       updated_at = excluded.synced_at`,
  );
  const batch = repos.map((r) =>
    stmt.bind(
      r.full_name,
      r.owner.login,
      r.name,
      r.description,
      r.html_url,
      r.default_branch,
      r.private ? 1 : 0,
      r.archived ? 1 : 0,
      r.fork ? 1 : 0,
      r.pushed_at,
      nowIso,
    ),
  );
  if (batch.length) await db.batch(batch);
  return batch.length;
}

export async function markConnector(db: D1Database, ok: boolean, nowIso: string, error?: string, connector = "github"): Promise<void> {
  if (ok) {
    await db
      .prepare(`UPDATE connector_health SET status='ok', consecutive_failures=0, last_success_at=?, last_error=NULL, updated_at=? WHERE connector=?`)
      .bind(nowIso, nowIso, connector)
      .run();
  } else {
    // Section 11: if a connector fails twice, log it and continue. Status flips to failing at 2.
    await db
      .prepare(
        `UPDATE connector_health SET consecutive_failures = consecutive_failures + 1,
           status = CASE WHEN consecutive_failures + 1 >= 2 THEN 'failing' ELSE status END,
           last_error = ?, updated_at = ? WHERE connector=?`,
      )
      .bind(error ?? "unknown", nowIso, connector)
      .run();
  }
}

export async function syncRepos(env: Env, fetchImpl: typeof fetch = fetch, now: () => Date = () => new Date()): Promise<{ synced: number }> {
  const startedAt = now().toISOString();
  if (!env.GITHUB_TOKEN) {
    await writeRunLog(env.DB, { job: "repo_sync", status: "skipped_config", error: "GITHUB_TOKEN is not set", startedAt });
    return { synced: 0 };
  }
  try {
    const repos = filterOwners(await listRepos(env.GITHUB_TOKEN, fetchImpl), env.GITHUB_OWNERS);
    const synced = await upsertRepos(env.DB, repos, startedAt);
    await markConnector(env.DB, true, startedAt);
    await writeRunLog(env.DB, { job: "repo_sync", status: "ok", startedAt });
    return { synced };
  } catch (err) {
    await markConnector(env.DB, false, startedAt, String(err));
    await writeRunLog(env.DB, { job: "repo_sync", status: "error", error: String(err), startedAt });
    return { synced: 0 };
  }
}
