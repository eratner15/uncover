// Haiku repo-to-thread matcher (job `repo_match`, STATUS.md Phase 1 item 4).
// Matches repos that the GitHub sync found with no thread. The same matcher takes
// project folders from the local finder later (MASTER_PROMPT.md section 7.4), so the
// input is a generic "candidate".
//
// Rules:
//  - The model only proposes. Matches are written as 'likely' or 'guess', never
//    'high' or 'confirmed'. Evan confirms in First Uncover.
//  - Only rows with no thread are written. A match Evan or the seed made is never replaced.
//  - Output is validated: unknown keys, unknown slugs and bad confidence values are dropped.
import { callClaude, ConfigError, BudgetExceededError } from "./llm";
import { REPO_MATCH_PROMPT } from "./generated/prompts";
import type { Env } from "./env";

export interface MatchThread {
  slug: string;
  name: string;
  domain: string;
  description: string | null;
}

export interface MatchCandidate {
  key: string;
  name: string;
  description?: string | null;
  notes?: string | null;
}

export type MatchConfidence = "likely" | "guess";

export interface MatchResult {
  key: string;
  threadSlug: string | null;
  confidence: MatchConfidence | null;
  newThread: string | null;
  reason: string;
}

/** Candidates per model call. Keeps each response short and each failure small. */
export const MATCH_BATCH_SIZE = 40;
/** Upper bound on candidates per run, so one run cannot spend much. */
export const MATCH_MAX_PER_RUN = 200;
const NOTES_MAX_CHARS = 600;

export function threadsBlock(threads: MatchThread[]): string {
  const lines = threads.map((t) => `- ${t.slug} | ${t.name} | ${t.domain} | ${t.description ?? ""}`.trimEnd());
  return `Threads (slug | name | domain | what it is):\n${lines.join("\n")}`;
}

export function candidatesBlock(cands: MatchCandidate[]): string {
  const items = cands.map((c) => ({
    key: c.key,
    name: c.name,
    description: c.description ?? null,
    notes: c.notes ? c.notes.slice(0, NOTES_MAX_CHARS) : null,
  }));
  return `Candidates (JSON):\n${JSON.stringify(items, null, 0)}`;
}

/** Pull the first JSON array out of the model text. Tolerates code fences and stray prose. */
export function extractJsonArray(text: string): unknown[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Validate the model output against the known keys and slugs. Drops anything that does not fit. */
export function parseMatches(text: string, keys: ReadonlySet<string>, slugs: ReadonlySet<string>): MatchResult[] {
  const arr = extractJsonArray(text);
  if (!arr) return [];
  const seen = new Set<string>();
  const out: MatchResult[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const key = typeof o.key === "string" ? o.key : null;
    if (!key || !keys.has(key) || seen.has(key)) continue;
    seen.add(key);
    let slug = typeof o.thread_slug === "string" && slugs.has(o.thread_slug) ? o.thread_slug : null;
    let confidence: MatchConfidence | null = o.confidence === "likely" || o.confidence === "guess" ? o.confidence : null;
    if (!slug || !confidence) {
      slug = null;
      confidence = null;
    }
    const newThread = !slug && typeof o.new_thread === "string" && o.new_thread.trim() ? o.new_thread.trim().slice(0, 80) : null;
    const reason = typeof o.reason === "string" ? o.reason.slice(0, 120) : "";
    out.push({ key, threadSlug: slug, confidence, newThread, reason });
  }
  return out;
}

/** One model call for one batch. Throws ConfigError / BudgetExceededError from llm.ts. */
export async function matchCandidates(
  env: Env,
  threads: MatchThread[],
  cands: MatchCandidate[],
  opts: { fetchImpl?: typeof fetch; now?: () => Date } = {},
): Promise<MatchResult[]> {
  if (!cands.length) return [];
  const res = await callClaude(env, {
    job: "repo_match",
    system: REPO_MATCH_PROMPT,
    // The thread list is stable across batches and runs, so it is cached.
    cachedContext: threadsBlock(threads),
    messages: [{ role: "user", content: candidatesBlock(cands) }],
    fetchImpl: opts.fetchImpl,
    now: opts.now,
  });
  return parseMatches(res.text, new Set(cands.map((c) => c.key)), new Set(threads.map((t) => t.slug)));
}

export interface RepoMatchSummary {
  status: "ok" | "skipped_config" | "skipped_budget" | "nothing_to_match" | "error";
  candidates: number;
  matched: number;
  newThreadHints: Array<{ repo: string; name: string }>;
  error?: string;
}

/** Match every unmatched, non-archived, non-fork repo. Writes 'likely' / 'guess' only. */
export async function matchUnmatchedRepos(
  env: Env,
  opts: { fetchImpl?: typeof fetch; now?: () => Date } = {},
): Promise<RepoMatchSummary> {
  const { results: repoRows } = await env.DB.prepare(
    `SELECT full_name, name, description FROM repos
     WHERE thread_id IS NULL AND is_archived = 0 AND is_fork = 0
       AND (match_attempted_at IS NULL OR (pushed_at IS NOT NULL AND pushed_at > match_attempted_at))
     ORDER BY COALESCE(pushed_at, '') DESC, full_name LIMIT ?`,
  )
    .bind(MATCH_MAX_PER_RUN)
    .all<{ full_name: string; name: string; description: string | null }>();

  const summary: RepoMatchSummary = { status: "ok", candidates: repoRows.length, matched: 0, newThreadHints: [] };
  if (!repoRows.length) return { ...summary, status: "nothing_to_match" };

  const { results: threads } = await env.DB.prepare(
    `SELECT slug, name, domain, description FROM threads WHERE status != 'killed' ORDER BY domain, id`,
  ).all<MatchThread>();
  const idBySlug = new Map<string, number>();
  for (const r of (await env.DB.prepare(`SELECT id, slug FROM threads`).all<{ id: number; slug: string }>()).results) {
    idBySlug.set(r.slug, r.id);
  }

  const update = env.DB.prepare(
    `UPDATE repos SET thread_id = ?, match_confidence = ?, match_reason = ?, new_thread_hint = NULL,
       match_attempted_at = ?, updated_at = ?
     WHERE full_name = ? AND thread_id IS NULL`,
  );
  const noMatch = env.DB.prepare(
    `UPDATE repos SET new_thread_hint = ?, match_reason = ?, match_attempted_at = ?, updated_at = ?
     WHERE full_name = ? AND thread_id IS NULL`,
  );
  const nowIso = (opts.now ?? (() => new Date()))().toISOString();

  for (let i = 0; i < repoRows.length; i += MATCH_BATCH_SIZE) {
    const batch = repoRows.slice(i, i + MATCH_BATCH_SIZE).map<MatchCandidate>((r) => ({
      key: r.full_name,
      name: r.name,
      description: r.description,
    }));
    let results: MatchResult[];
    try {
      results = await matchCandidates(env, threads, batch, opts);
    } catch (err) {
      // llm.ts already wrote the run_log row for the failed call.
      if (err instanceof ConfigError) return { ...summary, status: "skipped_config", error: err.message };
      if (err instanceof BudgetExceededError) return { ...summary, status: "skipped_budget", error: err.message };
      return { ...summary, status: "error", error: String(err) };
    }
    const writes: D1PreparedStatement[] = [];
    for (const m of results) {
      const id = m.threadSlug ? idBySlug.get(m.threadSlug) : undefined;
      if (id !== undefined && m.confidence) {
        writes.push(update.bind(id, m.confidence, m.reason || null, nowIso, nowIso, m.key));
        summary.matched++;
      } else {
        writes.push(noMatch.bind(m.newThread, m.reason || null, nowIso, nowIso, m.key));
      }
    }
    if (writes.length) await env.DB.batch(writes);
    for (const m of results) if (m.newThread) summary.newThreadHints.push({ repo: m.key, name: m.newThread });
  }
  return summary;
}
