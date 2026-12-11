// Uncover build path API (Evan, 2026-12-06): merge related threads, and paths with master prompts.
//   GET  /api/merge                  suggested groups and accepted merges (for undo)
//   POST /api/merge/suggest          { deep?: boolean } plain finder, or the coach (Opus) with deep
//   POST /api/merge/:id/accept       { name?, keep?, members? } merge into the lead thread
//   POST /api/merge/:id/dismiss
//   POST /api/merge/:id/undo
//   GET  /api/paths                  the latest plan with master prompts built from live data
//   POST /api/paths/generate         { deep?: boolean } plain paths, or the coach (Opus) with deep
//   GET  /api/paths/thread/:id       a master prompt for one thread (restart kit)
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { coachContext } from "./coach";
import { isOpen, MERGE_JOB, parseMergeReply, plainGroups, type MergeGroup, type MergeThread } from "./shared/merge";
import { masterPrompt, parsePlan, PATHS_JOB, plainPlan, threadPath, type PathThread, type Plan } from "./shared/paths";
import { cleanLine } from "./shared/map";

export class BuildError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type Deps = { now?: () => Date; fetchImpl?: typeof fetch; calendarFetch?: Parameters<typeof coachContext>[2] };
type MergeRow = { id: number; name: string; parent_id: number | null; member_ids: string; why: string | null; shared: string | null; first_step: string | null; source: string; status: string; undo: string | null; accepted_at: string | null };

const loadThreads = async (env: Env): Promise<MergeThread[]> =>
  (await env.DB.prepare(`SELECT id, slug, name, domain, status, description, last_heard, next_step, rank_position FROM threads WHERE merged_into IS NULL ORDER BY id`).all<MergeThread>()).results;

async function pathThreads(env: Env): Promise<PathThread[]> {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.slug, t.name, t.domain, t.status, t.rank_position, t.focus_slot, t.description, t.why_it_matters, t.definition_of_done,
            t.next_step, t.stall_reason, t.last_activity_at,
            (SELECT group_concat(c.name, ', ') FROM threads c WHERE c.merged_into = t.id) AS merged,
            k.folder, k.repo_url, k.chat_url, k.run_cmd, k.status_note,
            (SELECT html_url FROM repos r WHERE r.thread_id = t.id AND r.is_archived = 0 ORDER BY r.pushed_at DESC LIMIT 1) AS matched_repo
     FROM threads t LEFT JOIN restart_kits k ON k.thread_id = t.id
     WHERE t.merged_into IS NULL AND t.status NOT IN ('killed','done') AND t.domain != 'Self'`).all<Record<string, any>>();
  return results.map((r) => ({
    id: r.id, slug: r.slug, name: r.name, domain: r.domain, status: r.status, rank_position: r.rank_position, focus_slot: r.focus_slot,
    description: r.description, why_it_matters: r.why_it_matters, definition_of_done: r.definition_of_done, next_step: r.next_step,
    stall_reason: r.stall_reason, last_activity_at: r.last_activity_at, merged_names: r.merged ? String(r.merged).split(", ") : [],
    kit: r.folder || r.repo_url || r.chat_url || r.run_cmd || r.status_note || r.matched_repo
      ? { folder: r.folder, repo_url: r.repo_url ?? r.matched_repo, chat_url: r.chat_url, run_cmd: r.run_cmd, status_note: r.status_note } : null,
  }));
}

/** One model call with the coach context pack. Returns the text, or a plain-language reason it could not run. */
async function ask(env: Env, job: "merge_suggest" | "paths", system: string, user: string, now: Date, deps: Deps): Promise<{ text: string } | { notice: string }> {
  try {
    const { pack } = await coachContext(env, now, deps.calendarFetch);
    const r = await callClaude(env, { job, system, cachedContext: pack, messages: [{ role: "user", content: user }], fetchImpl: deps.fetchImpl, now: deps.now });
    return { text: r.text };
  } catch (e) {
    return { notice: e instanceof ConfigError ? "The coach needs the Claude API key. Here is the plain version."
      : e instanceof BudgetExceededError ? "This month's API budget is used up. Here is the plain version." : "The coach did not answer. Here is the plain version." };
  }
}

const threadList = (ts: Array<{ slug: string; name: string; domain: string; status: string; rank_position: number | null; description: string | null; next_step: string | null }>) =>
  ts.map((t) => `- ${t.slug} | ${t.name} | ${t.domain} | ${t.status}${t.rank_position ? ` | rank ${t.rank_position}` : ""} | ${t.description ?? ""} | next: ${t.next_step ?? "none"}`).join("\n");

async function mergeView(env: Env) {
  const [threads, { results }] = await Promise.all([
    env.DB.prepare(`SELECT id, name, domain, status, next_step, rank_position, merged_into FROM threads`).all<{ id: number; name: string; domain: string; status: string; next_step: string | null; rank_position: number | null; merged_into: number | null }>().then((r) => r.results),
    env.DB.prepare(`SELECT * FROM thread_merges WHERE status IN ('suggested','accepted') ORDER BY status DESC, id`).all<MergeRow>(),
  ]);
  const byId = new Map(threads.map((t) => [t.id, t]));
  const view = (r: MergeRow) => ({
    id: r.id, name: r.name, keep: r.parent_id, why: r.why, shared: r.shared, first_step: r.first_step, source: r.source, status: r.status, accepted_at: r.accepted_at,
    members: (JSON.parse(r.member_ids) as number[]).map((id) => byId.get(id)).filter(Boolean).map((t) => ({ id: t!.id, name: t!.name, domain: t!.domain, status: t!.status, next_step: t!.next_step })),
  });
  // A suggestion whose threads were merged, killed or finished since is stale: hide it.
  const live = (r: MergeRow) => r.status !== "suggested" || (JSON.parse(r.member_ids) as number[]).filter((id) => { const t = byId.get(id); return t && !t.merged_into && isOpen(t); }).length >= 2;
  return { suggestions: results.filter((r) => r.status === "suggested" && live(r)).map(view), merged: results.filter((r) => r.status === "accepted").map(view) };
}

async function storeSuggestions(env: Env, groups: MergeGroup[], source: "coach" | "plain"): Promise<void> {
  const stmts = [env.DB.prepare(`UPDATE thread_merges SET status = 'dismissed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE status = 'suggested'`)];
  for (const g of groups) stmts.push(env.DB.prepare(`INSERT INTO thread_merges (name, parent_id, member_ids, why, shared, first_step, source) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(g.name, g.keep, JSON.stringify(g.members), g.why, g.shared, g.first_step, source));
  await env.DB.batch(stmts);
}

/** Merge the threads of a suggested group into the lead thread. Also used by Your Map to absorb one thread into another. */
export async function accept(env: Env, id: number, body: Record<string, unknown>, now: Date): Promise<Response> {
  const row = await env.DB.prepare(`SELECT * FROM thread_merges WHERE id = ?`).bind(id).first<MergeRow>();
  if (!row || row.status !== "suggested") throw new BuildError("this suggestion is gone. Find merges again");
  const offered = JSON.parse(row.member_ids) as number[];
  const pickedRaw = Array.isArray(body.members) ? body.members.filter((x): x is number => Number.isInteger(x) && offered.includes(x as number)) : offered;
  const name = typeof body.name === "string" ? cleanLine(body.name, 60) : row.name;
  if (!name) throw new BuildError("give the merged thread a name");
  if (suggestsCrisis(name)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const all = await env.DB.prepare(`SELECT id, name, status, focus_slot, rank_position, merged_into, domain, next_step FROM threads WHERE id IN (${offered.map(() => "?").join(",")})`).bind(...offered)
    .all<{ id: number; name: string; status: string; focus_slot: number | null; rank_position: number | null; merged_into: number | null; domain: string; next_step: string | null }>().then((r) => r.results);
  const members = all.filter((t) => pickedRaw.includes(t.id) && !t.merged_into && isOpen(t));
  if (members.length < 2) throw new BuildError("pick at least 2 open threads");
  const keep = Number.isInteger(body.keep) && members.some((t) => t.id === body.keep) ? (body.keep as number) : members.some((t) => t.id === row.parent_id) ? row.parent_id! : members[0]!.id;
  const lead = members.find((t) => t.id === keep)!;
  const others = members.filter((t) => t.id !== keep);
  const stamp = now.toISOString();
  const repos = (await env.DB.prepare(`SELECT id, thread_id FROM repos WHERE thread_id IN (${others.map(() => "?").join(",")})`).bind(...others.map((t) => t.id)).all<{ id: number; thread_id: number }>()).results;
  const leadKit = await env.DB.prepare(`SELECT thread_id FROM restart_kits WHERE thread_id = ?`).bind(keep).first();
  const kitFrom = leadKit ? null : await env.DB.prepare(`SELECT thread_id FROM restart_kits WHERE thread_id IN (${others.map(() => "?").join(",")}) AND (folder IS NOT NULL OR repo_url IS NOT NULL) ORDER BY updated_at DESC LIMIT 1`).bind(...others.map((t) => t.id)).first<{ thread_id: number }>();
  const bestRank = members.map((t) => t.rank_position).filter((r): r is number => r != null).sort((a, b) => a - b)[0] ?? lead.rank_position;
  const undo = { lead: { id: keep, name: lead.name, rank_position: lead.rank_position, status: lead.status }, others: others.map((t) => ({ id: t.id, status: t.status, focus_slot: t.focus_slot })), repos, kit_copied: kitFrom ? keep : null };
  const stmts = [
    env.DB.prepare(`UPDATE threads SET name = ?, rank_position = ?, status = CASE WHEN status IN ('unknown','stalled') THEN 'active' ELSE status END, last_activity_at = ?, activity_source = 'merge', updated_at = ? WHERE id = ?`)
      .bind(name, bestRank, stamp, stamp, keep),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'merge', ?, ?)`)
      .bind(keep, `Merged in: ${others.map((t) => `${t.name}${t.next_step ? ` (next step was: ${t.next_step})` : ""}`).join("; ")}`.slice(0, 1000), stamp),
  ];
  for (const t of others) {
    stmts.push(env.DB.prepare(`UPDATE threads SET status = 'done', merged_into = ?, focus_slot = NULL, lesson = ?, updated_at = ? WHERE id = ?`).bind(keep, `Merged into ${name}.`, stamp, t.id));
    stmts.push(env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'merge', ?, ?)`).bind(t.id, `Merged into ${name}.`, stamp));
  }
  if (repos.length) stmts.push(env.DB.prepare(`UPDATE repos SET thread_id = ? WHERE id IN (${repos.map(() => "?").join(",")})`).bind(keep, ...repos.map((r) => r.id)));
  if (kitFrom) stmts.push(env.DB.prepare(`INSERT INTO restart_kits (thread_id, folder, repo_url, chat_url, run_cmd, status_note) SELECT ?, folder, repo_url, chat_url, run_cmd, status_note FROM restart_kits WHERE thread_id = ?`).bind(keep, kitFrom.thread_id));
  stmts.push(env.DB.prepare(`UPDATE thread_merges SET status = 'accepted', name = ?, parent_id = ?, member_ids = ?, undo = ?, accepted_at = ?, updated_at = ? WHERE id = ?`)
    .bind(name, keep, JSON.stringify(members.map((t) => t.id)), JSON.stringify(undo), stamp, stamp, id));
  await env.DB.batch(stmts);
  return json({ ok: true, keep, name });
}

async function undoMerge(env: Env, id: number, now: Date): Promise<Response> {
  const row = await env.DB.prepare(`SELECT * FROM thread_merges WHERE id = ?`).bind(id).first<MergeRow>();
  if (!row || row.status !== "accepted" || !row.undo) throw new BuildError("only an accepted merge can be undone");
  const u = JSON.parse(row.undo) as { lead: { id: number; name: string; rank_position: number | null; status: string }; others: Array<{ id: number; status: string; focus_slot: number | null }>; repos: Array<{ id: number; thread_id: number }>; kit_copied: number | null };
  const stamp = now.toISOString();
  const stmts = [env.DB.prepare(`UPDATE threads SET name = ?, rank_position = ?, status = ?, updated_at = ? WHERE id = ?`).bind(u.lead.name, u.lead.rank_position, u.lead.status, stamp, u.lead.id)];
  for (const t of u.others) {
    stmts.push(env.DB.prepare(`UPDATE threads SET status = ?, merged_into = NULL, lesson = NULL, updated_at = ? WHERE id = ?`).bind(t.status, stamp, t.id));
    // Give the focus slot back only if nobody took it since.
    if (t.focus_slot) stmts.push(env.DB.prepare(`UPDATE threads SET focus_slot = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM threads WHERE focus_slot = ?)`).bind(t.focus_slot, t.id, t.focus_slot));
  }
  for (const r of u.repos) stmts.push(env.DB.prepare(`UPDATE repos SET thread_id = ? WHERE id = ?`).bind(r.thread_id, r.id));
  if (u.kit_copied) stmts.push(env.DB.prepare(`DELETE FROM restart_kits WHERE thread_id = ?`).bind(u.kit_copied));
  stmts.push(env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'merge', ?, ?)`).bind(u.lead.id, `Merge undone: ${row.name}.`, stamp));
  stmts.push(env.DB.prepare(`UPDATE thread_merges SET status = 'undone', updated_at = ? WHERE id = ?`).bind(stamp, id));
  await env.DB.batch(stmts);
  return json({ ok: true });
}

async function planView(env: Env) {
  const [row, threads] = await Promise.all([
    env.DB.prepare(`SELECT id, plan, source, created_at FROM path_plans ORDER BY id DESC LIMIT 1`).first<{ id: number; plan: string; source: string; created_at: string }>(),
    pathThreads(env),
  ]);
  if (!row) return { plan: null };
  const plan = JSON.parse(row.plan) as Plan;
  const name = (id: number) => threads.find((t) => t.id === id)?.name ?? null;
  return {
    plan: {
      id: row.id, source: row.source, created_at: row.created_at, where: plan.where,
      paths: plan.paths.map((p) => {
        const threadsIn = p.threads.map((id) => ({ id, name: name(id) })).filter((t) => t.name);
        return { ...p, threads: threadsIn, park: p.park.map(name).filter(Boolean), prompt: masterPrompt({ ...p, threads: threadsIn.map((t) => t.id) }, threads, plan.where) };
      }),
    },
  };
}

export async function handleBuild(request: Request, env: Env, url: URL, deps: Deps = {}): Promise<Response | null> {
  const p = url.pathname;
  if (!p.startsWith("/api/merge") && !p.startsWith("/api/paths")) return null;
  const now = (deps.now ?? (() => new Date()))();
  try {
    if (request.method === "GET") {
      if (p === "/api/merge") return json(await mergeView(env));
      if (p === "/api/paths") return json(await planView(env));
      const m = /^\/api\/paths\/thread\/(\d+)$/.exec(p);
      if (m) {
        const t = (await pathThreads(env)).find((x) => x.id === Number(m[1]));
        if (!t) return json({ error: "not_found" }, 404);
        return json({ name: t.name, prompt: masterPrompt(threadPath(t), [t]) });
      }
      return json({ error: "not_found" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) throw new BuildError("bad request");

    if (p === "/api/merge/suggest") {
      const threads = await loadThreads(env);
      let groups: MergeGroup[] | null = null;
      let source: "coach" | "plain" = "plain";
      let notice: string | null = null;
      if (body.deep === true) {
        const r = await ask(env, "merge_suggest", MERGE_JOB, `Open threads (slug | name | domain | status | rank | what it is | next step):\n${threadList(threads.filter(isOpen))}`, now, deps);
        if ("text" in r) {
          const parsed = parseMergeReply(r.text, threads);
          if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
          if (parsed) { groups = parsed; source = "coach"; } else notice = "The coach's reply was not usable. Here is the plain version.";
        } else notice = r.notice;
      }
      groups ??= plainGroups(threads);
      await storeSuggestions(env, groups, source);
      return json({ ...(await mergeView(env)), source, notice });
    }
    const mm = /^\/api\/merge\/(\d+)\/(accept|dismiss|undo)$/.exec(p);
    if (mm) {
      const id = Number(mm[1]);
      if (mm[2] === "accept") return await accept(env, id, body, now);
      if (mm[2] === "undo") return await undoMerge(env, id, now);
      await env.DB.prepare(`UPDATE thread_merges SET status = 'dismissed', updated_at = ? WHERE id = ? AND status = 'suggested'`).bind(now.toISOString(), id).run();
      return json({ ok: true });
    }
    if (p === "/api/paths/generate") {
      const threads = await pathThreads(env);
      const view = await mergeView(env);
      const groups = view.suggestions.map((s) => ({ name: s.name, members: s.members.map((m) => m.id), keep: s.keep ?? s.members[0]!.id }));
      let plan: Plan | null = null;
      let source: "coach" | "plain" = "plain";
      let notice: string | null = null;
      if (body.deep === true) {
        const list = threadList(threads.map((t) => ({ ...t, description: t.description, next_step: t.next_step })));
        const merges = groups.length ? `\n\nSuggested merges:\n${groups.map((g) => `- ${g.name}: ${g.members.map((id) => threads.find((t) => t.id === id)?.slug).filter(Boolean).join(", ")}`).join("\n")}` : "";
        const r = await ask(env, "paths", PATHS_JOB, `Open threads (slug | name | domain | status | rank | what it is | next step):\n${list}${merges}`, now, deps);
        if ("text" in r) {
          const parsed = parsePlan(r.text, threads);
          if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
          if (parsed) { plan = parsed; source = "coach"; } else notice = "The coach's reply was not usable. Here is the plain version.";
        } else notice = r.notice;
      }
      plan ??= plainPlan(threads, groups);
      await env.DB.prepare(`INSERT INTO path_plans (plan, source) VALUES (?, ?)`).bind(JSON.stringify(plan), source).run();
      return json({ ...(await planView(env)), notice });
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    if (e instanceof BuildError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
