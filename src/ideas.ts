// Idea inbox, novelty gate and shiny-object mirror (M10 item 2; MASTER_PROMPT.md sections 1B.3, 1B.4 and 10.7).
//   GET  /api/ideas                 { ideas, counts, active_threads, open_threads, cap, one_out, seven, threads, north_stars }
//   POST /api/ideas/:id/open        counts the open (per week) -> { idea, mirror, week_opens }
//   POST /api/ideas/:id/score       { fit, size, energy, overlap } each 1 to 5 -> { idea, verdict, line }
//   POST /api/ideas/:id/park        one tap
//   POST /api/ideas/:id/kill        one tap
//   POST /api/ideas/:id/merge       { thread_id } adds the idea to an open thread (a thread event)
//   POST /api/ideas/:id/promote     { name, domain, out?: { thread_id, decision: park | finish | kill } }
// Promotion needs: 72 hours of cooling, a passing score, and when the active 7 is full, one thread of the 7 out in the
// same call (one in, one out). Needs Evan M (2026-12-15): only the active 7 on Your Map counts, not every open
// thread. The new thread takes the place of the one that went out in the 7 (or an empty place).
// Idea text is stored as Home capture stores it. A thread name runs the crisis check.
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { localNow, validTimeZone } from "./push/schedule";
import { isoWeek } from "./shared/review";
import { PARK_DAYS } from "./shared/decision";
import { cleanThreadName, slugFor, THREAD_DOMAINS } from "./shared/coach";
import { northStars } from "./northstar";
import { savedSeven } from "./mapSeven";
import { chosenSeven, type MapThread } from "./shared/map";
import {
  ACTIVE_CAP, OUT_DECISIONS, ageLine, cleanParts, isCooling, needsOneOut, nextOpen, promoteBlock, scoreTotal, verdict, verdictLine,
  type OutDecision, type ScoreParts,
} from "./shared/ideas";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const bad = (reason: string, status = 400) => json({ error: status === 404 ? "not_found" : "bad_request", reason }, status);

const OPEN = `status NOT IN ('killed','done','parked') AND merged_into IS NULL AND domain != 'Self'`;

type Row = {
  id: number; idea: string; captured_at: string; cooling_until: string; idea_lab_score: number | null; score_parts: string | null;
  open_count: number; opens_week: string | null; week_opens: number; outcome: string | null; thread_id: number | null;
};
const COLS = `id, idea, captured_at, cooling_until, idea_lab_score, score_parts, open_count, opens_week, week_opens, outcome, thread_id`;

function parts(r: Row): ScoreParts | null {
  try { return r.score_parts ? cleanParts(JSON.parse(r.score_parts)) : null; } catch { return null; }
}

function view(r: Row, now: Date) {
  const p = parts(r);
  return {
    id: r.id, idea: r.idea, captured_at: r.captured_at, cooling_until: r.cooling_until,
    cooling: isCooling(r.cooling_until, now), age: ageLine(r.captured_at, now),
    score: r.idea_lab_score, parts: p, verdict: p ? verdict(p) : null, line: p ? verdictLine(p) : null,
    open_count: r.open_count, outcome: r.outcome,
  };
}

async function week(env: Env, now: Date): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  return isoWeek(localNow(now, tz).date);
}

async function openThreads(env: Env): Promise<Array<{ id: number; name: string; domain: string; status: string }>> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, status FROM threads WHERE ${OPEN} ORDER BY focus_slot IS NULL, focus_slot, rank_position IS NULL, rank_position, name`,
  ).all<{ id: number; name: string; domain: string; status: string }>();
  return results;
}

type SevenRow = MapThread & { merged_into: number | null };

/** The active 7 as Your Map shows it now: his saved 7 when there is one, else the ranked recommendation. */
async function activeSeven(env: Env): Promise<{ seven: Array<{ id: number; name: string; domain: string; status: string }>; accepted_at: string | null; saved: boolean }> {
  const [{ results }, saved] = await Promise.all([
    env.DB.prepare(`SELECT id, name, domain, status, sweep_rating, rescued, rank_position, next_step, why_it_matters, definition_of_done, stall_reason, last_heard, merged_into
      FROM threads WHERE domain != 'Self' ORDER BY id`).all<SevenRow>(),
    savedSeven(env),
  ]);
  const seven = chosenSeven(results, saved?.ids ?? null).map((t) => ({ id: t.id, name: t.name, domain: t.domain, status: t.status }));
  return { seven, accepted_at: saved?.accepted_at ?? null, saved: !!saved };
}

async function load(env: Env, id: number): Promise<Row | null> {
  return env.DB.prepare(`SELECT ${COLS} FROM idea_inbox WHERE id = ?`).bind(id).first<Row>();
}

export async function ideaCounts(env: Env, now: Date): Promise<{ inbox: number; ready: number; parked: number }> {
  const r = await env.DB.prepare(
    `SELECT SUM(CASE WHEN outcome IS NULL THEN 1 ELSE 0 END) AS inbox,
            SUM(CASE WHEN outcome IS NULL AND cooling_until <= ? THEN 1 ELSE 0 END) AS ready,
            SUM(CASE WHEN outcome = 'parked' THEN 1 ELSE 0 END) AS parked FROM idea_inbox`,
  ).bind(now.toISOString()).first<{ inbox: number | null; ready: number | null; parked: number | null }>();
  return { inbox: r?.inbox ?? 0, ready: r?.ready ?? 0, parked: r?.parked ?? 0 };
}

export async function handleIdeas(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  const m = /^\/api\/ideas(?:\/(\d+)\/(open|score|park|kill|merge|promote))?\/?$/.exec(url.pathname);
  if (!m) return null;
  const now = (deps.now ?? (() => new Date()))();
  const stamp = now.toISOString();

  if (!m[1]) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const { results } = await env.DB.prepare(
      `SELECT ${COLS} FROM idea_inbox WHERE outcome IS NULL OR outcome = 'parked' ORDER BY captured_at DESC, id DESC LIMIT 200`,
    ).all<Row>();
    const threads = await openThreads(env);
    const { seven } = await activeSeven(env);
    return json({
      ideas: results.map((r) => view(r, now)),
      counts: await ideaCounts(env, now),
      active_threads: seven.length, open_threads: threads.length, cap: ACTIVE_CAP, one_out: needsOneOut(seven.length),
      seven, threads, north_stars: await northStars(env),
    });
  }

  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const id = Number(m[1]);
  const action = m[2]!;
  const row = await load(env, id);
  if (!row) return bad("unknown idea", 404);
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof body !== "object" || Array.isArray(body)) return bad("body must be a JSON object");
  const closed = row.outcome !== null && row.outcome !== "parked";

  if (action === "open") {
    // Shiny-object mirror (section 1B.4): count every open, and the opens in this week.
    const next = nextOpen(row, await week(env, now));
    await env.DB.prepare(`UPDATE idea_inbox SET open_count = open_count + 1, opens_week = ?, week_opens = ?, updated_at = ? WHERE id = ?`)
      .bind(next.opens_week, next.week_opens, stamp, id).run();
    const fresh = (await load(env, id))!;
    return json({ idea: view(fresh, now), mirror: next.mirror && !closed, week_opens: next.week_opens });
  }

  if (closed) return bad("this idea is closed", 409);

  if (action === "park" || action === "kill") {
    const outcome = action === "park" ? "parked" : "killed";
    await env.DB.prepare(`UPDATE idea_inbox SET outcome = ?, outcome_at = ?, updated_at = ? WHERE id = ?`).bind(outcome, stamp, stamp, id).run();
    return json({ ok: true, outcome, counts: await ideaCounts(env, now) });
  }

  if (action === "score") {
    if (isCooling(row.cooling_until, now)) return bad("the idea is still cooling", 409);
    const p = cleanParts(body);
    if (!p) return bad("fit, size, energy and overlap must each be 1 to 5");
    await env.DB.prepare(`UPDATE idea_inbox SET idea_lab_score = ?, score_parts = ?, updated_at = ? WHERE id = ?`)
      .bind(scoreTotal(p), JSON.stringify(p), stamp, id).run();
    const fresh = (await load(env, id))!;
    return json({ idea: view(fresh, now), verdict: verdict(p), line: verdictLine(p) });
  }

  if (action === "merge") {
    if (isCooling(row.cooling_until, now)) return bad("the idea is still cooling", 409);
    const tid = body.thread_id;
    if (!Number.isInteger(tid)) return bad("thread_id is required");
    const t = await env.DB.prepare(`SELECT id, name FROM threads WHERE id = ? AND ${OPEN}`).bind(tid).first<{ id: number; name: string }>();
    if (!t) return bad("unknown or closed thread");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'idea_inbox', ?, ?)`).bind(t.id, `Idea added from the inbox: ${row.idea.slice(0, 400)}`, stamp),
      env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = 'idea_inbox', updated_at = ? WHERE id = ?`).bind(stamp, stamp, t.id),
      env.DB.prepare(`UPDATE idea_inbox SET outcome = 'merged', outcome_at = ?, thread_id = ?, updated_at = ? WHERE id = ?`).bind(stamp, t.id, stamp, id),
    ]);
    return json({ ok: true, outcome: "merged", thread_id: t.id, thread_name: t.name });
  }

  // promote
  const block = promoteBlock({ ...row, score_parts: parts(row) }, now);
  if (block) return bad(block, 409);
  const name = cleanThreadName(body.name);
  if (!name) return bad("name the thread");
  if (typeof body.domain !== "string" || !(THREAD_DOMAINS as readonly string[]).includes(body.domain)) return bad("pick an area");
  if (suggestsCrisis(name)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const seven = await activeSeven(env);
  const stmts: D1PreparedStatement[] = [];
  let outName: string | null = null;
  let outId: number | null = null;
  if (needsOneOut(seven.seven.length)) {
    // One in, one out (section 10.7; Needs Evan M): the active 7 holds. One thread of the 7 leaves in the same step.
    const out = (body.out ?? null) as { thread_id?: unknown; decision?: unknown } | null;
    if (!out || !Number.isInteger(out.thread_id) || !(OUT_DECISIONS as readonly unknown[]).includes(out.decision)) {
      return json({ error: "one_out", reason: `your active 7 is full. Park, finish or kill one of them first`, active_threads: seven.seven.length, cap: ACTIVE_CAP }, 409);
    }
    const t = seven.seven.find((x) => x.id === out.thread_id);
    if (!t) return bad("pick a thread from your active 7");
    outId = t.id;
    outName = t.name;
    const d = out.decision as OutDecision;
    const status = d === "park" ? "parked" : d === "kill" ? "killed" : "done";
    const due = d === "park" ? new Date(now.getTime() + PARK_DAYS * 86400000).toISOString() : null;
    const summary = d === "park" ? "Parked to make room for a new idea. It comes back in 30 days."
      : d === "kill" ? "Killed to make room for a new idea. Closing a thread is a win."
      : "Finished. It made room for a new idea.";
    stmts.push(
      env.DB.prepare(`UPDATE threads SET status = ?, decision_due_at = ?, focus_slot = NULL, last_activity_at = ?, activity_source = 'idea_inbox', updated_at = ? WHERE id = ?`).bind(status, due, stamp, stamp, t.id),
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'idea_inbox', ?, ?)`).bind(t.id, summary, stamp),
    );
  }
  let slug = slugFor(name);
  for (let i = 2; await env.DB.prepare(`SELECT 1 FROM threads WHERE slug = ?`).bind(slug).first(); i++) slug = `${slugFor(name)}-${i}`;
  // One batch: the thread out, the new thread, its event and the idea outcome land together or not at all.
  const newId = `(SELECT id FROM threads WHERE slug = ?)`;
  stmts.push(
    env.DB.prepare(`INSERT INTO threads (slug, name, domain, status, description, last_activity_at, activity_source, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, 'idea_inbox', ?, ?)`)
      .bind(slug, name, body.domain, row.idea.slice(0, 500), stamp, stamp, stamp),
    env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (${newId}, 'idea_inbox', ?, ?)`).bind(slug, `New thread from the idea inbox (score ${row.idea_lab_score} of 20).`, stamp),
    env.DB.prepare(`UPDATE idea_inbox SET outcome = 'promoted', outcome_at = ?, thread_id = ${newId}, updated_at = ? WHERE id = ?`).bind(stamp, slug, stamp, id),
  );
  await env.DB.batch(stmts);
  const tid = (await env.DB.prepare(`SELECT id FROM threads WHERE slug = ?`).bind(slug).first<{ id: number }>())!.id;
  // The new thread joins the active 7 on Your Map: in the place of the thread that went out, or at the end.
  const ids = seven.seven.map((t) => t.id);
  const at = outId === null ? -1 : ids.indexOf(outId);
  const next = at >= 0 ? ids.map((x, i) => (i === at ? tid : x)) : [...ids, tid];
  await env.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(JSON.stringify(next.slice(0, ACTIVE_CAP)), at >= 0 ? "swap" : "add", seven.accepted_at, stamp, stamp).run();
  return json({ ok: true, outcome: "promoted", thread_id: tid, out: outName, active_threads: (await activeSeven(env)).seven.length, open_threads: (await openThreads(env)).length });
}
