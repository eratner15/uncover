// Weekly review API (M2 item 3, MASTER_PROMPT.md section 10.6). A 5-minute guided flow:
//   GET  /api/review          the week in numbers, time split, threads that need a decision, saved read
//   POST /api/review/triage   { thread_id, decision: finish|shrink|park|kill, step? }
//   POST /api/review/read     the coach's read (Opus, job weekly_review); plain read without a key
//   POST /api/review/done     { accept_experiment } close the week, start the experiment
//   POST /api/review/pattern  { kind: thorn|rose, word } one tap: a repeated thorn starts an experiment, a repeated rose a playbook rule
//   POST /api/review/change   { flow } one tap: start the experiment a "change" friction verdict suggests
//   GET  /api/review/decisions the decision log, newest first (read only)
//   GET  /api/review/report   ?week=YYYY-Www&download=1  the week as one HTML page (section 10.6.7), read only
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { decryptField, importKey } from "./crypto";
import { localNow, validTimeZone } from "./push/schedule";
import { coachContext } from "./coach";
import { catchCounts } from "./catchlog";
import { catchSummary } from "./shared/snap";
import { addRule } from "./playbook";
import { getCurve } from "./curve";
import { applyPlateauChoice, plateauState } from "./plateau";
import { ritualOff } from "./rituals";
import { applySkillChoice, checkSkillChoice, SkillError, skillState } from "./skills";
import { guessCategory, RuleError } from "./shared/playbook";
import { FRICTION_TAGS } from "./shared/transition";
import { calmHelps, calmHelpsLine, type CalmMoodRow } from "./shared/calmTools";
import { decisionSummary, PARK_DAYS, suggestDecision, validAnswers } from "./shared/decision";
import { allocation, allocationLine, DECISIONS, flowChangeExperiment, flowLabel, FRICTION_VERDICTS, frictionReview, reviewWeek, lastSevenDays, needsTriage, parseReviewRead, patternCandidates, PATTERN_DAYS, REVIEW_JOB, type FrictionRow, type PatternCandidate, type PatternRow, type ReviewRead } from "./shared/review";
import { northStars } from "./northstar";
import { reviewReportHtml, WEEK_RE, type ReportDecision, type ReportStats } from "./shared/reviewReport";

export class ReviewError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function tz(env: Env): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  return row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
}

type Thread = { id: number; name: string; domain: string; status: string; next_step: string | null; stall_reason: string | null; last_activity_at: string | null; why_it_matters: string | null; decision_due_at: string | null };

export async function weekStats(env: Env, now: Date) {
  const zone = await tz(env);
  const today = localNow(now, zone).date;
  const days = lastSevenDays(today);
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results).catch(() => [] as R[]);
  const since14 = new Date(now.getTime() - 15 * 86400000).toISOString().slice(0, 10);
  const [mornings, evenings, wins, sessions, transitions, resets, calm, friction] = await Promise.all([
    q<{ date: string; mood_enc: string | null; energy: number | null; completion_seconds: number | null }>(`SELECT date, mood_enc, energy, completion_seconds FROM checkins WHERE type = 'morning' AND date >= ?`, days[0]),
    q<{ date: string; skipped: number }>(`SELECT date, skipped FROM evening_reviews WHERE date >= ?`, days[0]),
    q<{ text: string; domain: string | null }>(`SELECT text, domain FROM wins WHERE date >= ? ORDER BY id DESC LIMIT 20`, days[0]),
    q<{ domain: string; started_at: string; ended_at: string | null; planned_minutes: number; outcome: string | null }>(
      `SELECT t.domain, s.started_at, s.ended_at, s.planned_minutes, s.outcome FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.started_at >= ?`, since),
    q<{ delta_minutes: number | null; friction_tags: string }>(`SELECT delta_minutes, friction_tags FROM transitions WHERE planned_at >= ?`, since),
    q<{ n: number }>(`SELECT COUNT(*) AS n FROM reset_sessions WHERE created_at >= ?`, since),
    q<{ n: number }>(`SELECT COUNT(*) AS n FROM calm_sessions WHERE created_at >= ?`, since),
    q<FrictionRow>(`SELECT flow, skipped, date, completion_seconds FROM friction_metrics WHERE date >= ?`, since14),
  ]);
  const catches = await catchCounts(env, days, since);
  const helps = await calmHelpsFor(env, now);
  const minutes: Record<string, number> = {};
  const outcomes = { done: 0, moved: 0, stuck: 0, switched: 0 };
  let focusMinutes = 0;
  for (const s of sessions) {
    if (!s.ended_at) continue;
    const m = Math.max(0, Math.min(180, Math.round((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60000)));
    minutes[s.domain] = (minutes[s.domain] ?? 0) + m;
    focusMinutes += m;
    if (s.outcome && s.outcome in outcomes) outcomes[s.outcome as keyof typeof outcomes]++;
  }
  const tagCounts: Record<string, number> = {};
  for (const t of transitions) for (const k of JSON.parse(t.friction_tags || "[]") as string[]) tagCounts[k] = (tagCounts[k] ?? 0) + 1;
  const deltas = transitions.map((t) => t.delta_minutes).filter((d): d is number => d != null);
  let moodAvg: number | null = null;
  if (env.ENCRYPTION_KEY) {
    const key = await importKey(env.ENCRYPTION_KEY);
    const vals: number[] = [];
    for (const m of mornings) if (m.mood_enc) vals.push(Number(await decryptField(key, m.mood_enc).catch(() => "NaN")));
    const ok = vals.filter((v) => v >= 1 && v <= 5);
    if (ok.length) moodAvg = Math.round((ok.reduce((a, b) => a + b, 0) / ok.length) * 10) / 10;
  }
  const alloc = allocation(minutes);
  return {
    week: reviewWeek(today), days, timezone: zone, weekday: new Date(`${today}T12:00:00Z`).getUTCDay(),
    mornings: mornings.filter((m) => m.completion_seconds != null).length,
    evenings: evenings.filter((e) => !e.skipped).length,
    wins: wins.map((w) => w.text),
    focus: { sessions: sessions.length, minutes: focusMinutes, ...outcomes },
    transitions: {
      count: transitions.length,
      avg_delta: deltas.length ? Math.round(deltas.reduce((a, b) => a + b, 0) / deltas.length) : null,
      tags: FRICTION_TAGS.filter((t) => tagCounts[t.key]).map((t) => ({ key: t.key, label: t.label, count: tagCounts[t.key]! })).sort((a, b) => b.count - a.count),
    },
    catches: { ...catches, line: catchSummary(catches) },
    resets: resets[0]?.n ?? 0,
    calm: calm[0]?.n ?? 0,
    calm_helps: helps,
    mood_avg: moodAvg,
    allocation: { ...alloc, line: allocationLine(alloc) },
    friction: frictionReview(friction, today),
  };
}

/** Days of calm sessions read for "which calm tool helps most" (one week is often too few sessions). */
export const CALM_HELPS_DAYS = 28;

/**
 * M7 item 4 (section 9.2): which calm protocols help Evan most, from mood before and after over 28 days.
 * Moods are decrypted in memory only; only the per-protocol averages leave this function. Without the key: null.
 */
export async function calmHelpsFor(env: Env, now: Date): Promise<{ line: string; rows: Array<{ label: string; lift: number; rated: number }> } | null> {
  if (!env.ENCRYPTION_KEY) return null;
  const since = new Date(now.getTime() - CALM_HELPS_DAYS * 86400000).toISOString();
  const rows = await env.DB.prepare(`SELECT protocol, variant, mood_before_enc AS b, mood_after_enc AS a FROM calm_sessions WHERE created_at >= ?`)
    .bind(since).all<{ protocol: string; variant: string | null; b: string | null; a: string | null }>().then((r) => r.results).catch(() => []);
  if (!rows.length) return null;
  const key = await importKey(env.ENCRYPTION_KEY);
  const dec = async (v: string | null) => (v ? Number(await decryptField(key, v).catch(() => "NaN")) : null);
  const moods: CalmMoodRow[] = [];
  for (const r of rows) {
    const before = await dec(r.b);
    const after = await dec(r.a);
    const ok = (n: number | null) => (n !== null && n >= 1 && n <= 5 ? n : null);
    moods.push({ protocol: r.protocol, variant: r.variant, before: ok(before), after: ok(after) });
  }
  const helps = calmHelps(moods);
  const line = calmHelpsLine(helps);
  if (!line) return null;
  return { line, rows: helps.filter((h) => h.lift !== null && h.rated >= 2).slice(0, 3).map((h) => ({ label: h.label, lift: h.lift!, rated: h.rated })) };
}

/** What the review screen needs: the state, plain lines and the proposal. Weekly numbers stay on the server. */
function plateauView(p: Awaited<ReturnType<typeof plateauState>>) {
  return { state: p.state, line: p.line, signals: p.signals, proposal: p.proposal, choice: p.choice?.choice ?? null, rest_until: p.rest_until, ask: p.state === "plateau" && !p.choice };
}

async function triageList(env: Env, now: Date) {
  const { results } = await env.DB.prepare(`SELECT id, name, domain, status, next_step, stall_reason, last_activity_at, why_it_matters, decision_due_at FROM threads WHERE merged_into IS NULL ORDER BY rank_position IS NULL, rank_position, id`).all<Thread>();
  return results.filter((t) => needsTriage(t, now));
}

/** M10 item 4a: repeated thorns and roses from the last 4 weeks of evening reviews, minus the ones he already took. */
export async function patternState(env: Env, now: Date): Promise<PatternCandidate[]> {
  const today = localNow(now, await tz(env)).date;
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (PATTERN_DAYS - 1));
  const since = new Date(now.getTime() - PATTERN_DAYS * 86400000).toISOString();
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results).catch(() => [] as R[]);
  const [rows, exps, rules] = await Promise.all([
    q<PatternRow>(`SELECT date, rose, thorn FROM evening_reviews WHERE skipped = 0 AND date >= ? AND date <= ?`, start.toISOString().slice(0, 10), today),
    q<{ hypothesis: string }>(`SELECT hypothesis FROM experiments WHERE created_at >= ?`, since),
    q<{ rule: string }>(`SELECT rule FROM playbook WHERE dropped_at IS NULL`),
  ]);
  return patternCandidates(rows, exps.map((e) => e.hypothesis), rules.map((r) => r.rule));
}

/** Days a "change" verdict stays open for its one-tap experiment. */
const CHANGE_DAYS = 14;

/** M10 item 4b: flows he marked "change" in the last 2 weeks that have no experiment yet. */
export async function changeSuggestions(env: Env, now: Date): Promise<Array<{ flow: string; label: string; text: string; measure: string }>> {
  const since = new Date(now.getTime() - CHANGE_DAYS * 86400000).toISOString();
  const { results } = await env.DB.prepare(`SELECT flow, MAX(updated_at) AS at FROM friction_verdicts WHERE verdict = 'change' AND updated_at >= ? GROUP BY flow ORDER BY flow`)
    .bind(since).all<{ flow: string; at: string }>().catch(() => ({ results: [] as Array<{ flow: string; at: string }> }));
  const out = [];
  for (const r of results) {
    const e = flowChangeExperiment(r.flow);
    const taken = await env.DB.prepare(`SELECT id FROM experiments WHERE hypothesis = ? AND created_at >= ? LIMIT 1`).bind(e.text, since).first().catch(() => null);
    if (!taken) out.push({ flow: r.flow, label: flowLabel(r.flow), ...e });
  }
  return out;
}

/** Open experiment: no verdict and not replaced. Needs Evan O: there is never more than one. */
export const OPEN_EXPERIMENT = `verdict IS NULL AND replaced_at IS NULL`;

/** The one open experiment, or null. */
export async function openExperiment(env: Env): Promise<{ id: number; hypothesis: string } | null> {
  return env.DB.prepare(`SELECT id, hypothesis FROM experiments WHERE ${OPEN_EXPERIMENT} ORDER BY id DESC LIMIT 1`).first<{ id: number; hypothesis: string }>().catch(() => null);
}

/**
 * Start one experiment for 7 days. Needs Evan O (2026-12-15): one at a time, new replaces old. Every other open
 * experiment ends as replaced (no verdict). `answered` is an experiment that gets his verdict in
 * the same step (the weekly close), so it is not marked replaced.
 */
export async function startExperiment(env: Env, now: Date, e: { text: string; measure: string | null }, answered: number | null = null): Promise<number> {
  const stamp = now.toISOString();
  const end = new Date(now.getTime() + 7 * 86400000).toISOString();
  const ins = await env.DB.prepare(`INSERT INTO experiments (hypothesis, behavior, start_at, end_at, metric) VALUES (?, ?, ?, ?, ?)`)
    .bind(e.text, e.text, stamp, end, e.measure || null).run();
  const id = Number(ins.meta.last_row_id);
  await env.DB.prepare(`UPDATE experiments SET replaced_at = ?, replaced_by = ?, updated_at = ? WHERE ${OPEN_EXPERIMENT} AND id != ? AND id IS NOT ?`)
    .bind(stamp, id, stamp, id, answered).run();
  return id;
}

/** M10 item 4c: the decision log, newest first. Read only. */
export async function decisionLog(env: Env) {
  const { results } = await env.DB.prepare(`SELECT d.id, d.week, d.stakes, d.signal, d.value, d.suggested, d.decision, d.commitment, d.created_at, t.name AS thread
    FROM decisions d LEFT JOIN threads t ON t.id = d.thread_id ORDER BY d.created_at DESC, d.id DESC LIMIT 100`)
    .all<{ id: number; week: string | null; stakes: string; signal: string; value: string; suggested: string | null; decision: string; commitment: string | null; created_at: string; thread: string | null }>();
  return results;
}

const row = (env: Env, week: string) =>
  env.DB.prepare(`SELECT id, read, read_source, triaged, experiment_id, completed_at FROM weekly_reviews WHERE week = ?`).bind(week)
    .first<{ id: number; read: string | null; read_source: string | null; triaged: number; experiment_id: number | null; completed_at: string | null }>();

async function ensureRow(env: Env, week: string, stats: unknown): Promise<void> {
  await env.DB.prepare(`INSERT INTO weekly_reviews (week, stats) VALUES (?, ?) ON CONFLICT(week) DO UPDATE SET stats = excluded.stats, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
    .bind(week, JSON.stringify(stats)).run();
}

/** A plain read from the numbers, for when the model is off. Still "I think", still one experiment. */
export function plainRead(s: Awaited<ReturnType<typeof weekStats>>, plateauLine: string | null = null): ReviewRead {
  const obs: string[] = [];
  obs.push(s.focus.sessions ? `I think focus sessions helped: ${s.focus.sessions} this week, ${s.focus.done} done and ${s.focus.stuck} stuck.` : "I think the week had no focus sessions. One a day is a good start.");
  const tag = s.transitions.tags[0];
  obs.push(tag && tag.key !== "none" ? `I think "${tag.label}" slowed your switches most (${tag.count} ${tag.count === 1 ? "time" : "times"}).`
    : s.transitions.count ? `I think your switches went well: ${s.transitions.count} logged, nothing slowed you often.`
    : "I think one logged switch a day shows where time goes. None were logged this week.");
  obs.push(plateauLine ? `I think it is time for a change or a rest. ${plateauLine}` : `I think the split is worth a look. ${s.allocation.line}`);
  const exp = tag?.key === "one_more" || tag?.key === "hard_stop" || tag?.key === "lost_time"
    ? { text: "I think a hard stop helps: when the Wrap up ping comes, write the next step and stand up.", measure: "Switches where you left on time" }
    : { text: "I think one focus session before noon each day helps the rest of the day.", measure: "Days with a focus session before noon" };
  return { observations: obs, experiment: exp, notebook: "" };
}

/** The day after `day` (YYYY-MM-DD). */
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/**
 * M11 item 1 (section 10.6.7): the week as one HTML page. The current week uses live numbers; a past week uses the
 * numbers saved when it was closed. Read only: nothing is written, nothing is sent. Null for an unknown past week.
 */
export async function reviewReport(env: Env, now: Date, week: string | null): Promise<{ week: string; html: string } | null> {
  const live = await weekStats(env, now);
  const target = week ?? live.week;
  const r = await env.DB.prepare(`SELECT stats, read, read_source, experiment_id, completed_at FROM weekly_reviews WHERE week = ?`).bind(target)
    .first<{ stats: string | null; read: string | null; read_source: "coach" | "plain" | null; experiment_id: number | null; completed_at: string | null }>();
  let stats: ReportStats;
  if (target === live.week && !r?.completed_at) stats = live;
  else {
    if (!r?.stats) return null;
    try { stats = JSON.parse(r.stats) as ReportStats; } catch { return null; }
    if (!Array.isArray(stats.days) || !stats.allocation) return null;
  }
  const first = stats.days[0], last = stats.days[stats.days.length - 1];
  let decisions: ReportDecision[] = [];
  if (first && last) {
    const { results } = await env.DB.prepare(`SELECT e.summary, e.occurred_at, t.name FROM thread_events e LEFT JOIN threads t ON t.id = e.thread_id
      WHERE e.source = 'weekly_review' AND e.occurred_at >= ? AND e.occurred_at < ? ORDER BY e.occurred_at, e.id LIMIT 60`)
      .bind(first, nextDay(last)).all<{ summary: string; occurred_at: string; name: string | null }>().catch(() => ({ results: [] as Array<{ summary: string; occurred_at: string; name: string | null }> }));
    decisions = results.map((d) => ({ thread: d.name, summary: d.summary, date: d.occurred_at.slice(0, 10) }));
  }
  let read: ReviewRead | null = null;
  try { read = r?.read ? (JSON.parse(r.read) as ReviewRead) : null; } catch { read = null; }
  let experiment: { text: string; started: boolean } | null = null;
  if (r?.completed_at) {
    const e = r.experiment_id ? await env.DB.prepare(`SELECT hypothesis FROM experiments WHERE id = ?`).bind(r.experiment_id).first<{ hypothesis: string }>() : null;
    experiment = e ? { text: e.hypothesis.replace(/^I think /, ""), started: true } : { text: "", started: false };
  }
  const html = reviewReportHtml({ stats, read, readSource: r?.read_source ?? null, decisions, experiment, northStars: await northStars(env), closed: !!r?.completed_at });
  return { week: target, html };
}

export async function handleReview(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch; calendarFetch?: Parameters<typeof coachContext>[2] } = {}): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/review")) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (request.method === "GET" && url.pathname === "/api/review") {
    const stats = await weekStats(env, now);
    const [r, list, lastExp, prev, skill, curve, plateau, skillOff, stars, patterns, changes, openExp] = await Promise.all([
      row(env, stats.week),
      triageList(env, now),
      // An experiment he started in the last 3 days (a one-tap pattern or change) is too new for a verdict this week.
      env.DB.prepare(`SELECT id, hypothesis, metric, start_at, end_at, verdict FROM experiments WHERE replaced_at IS NULL AND (start_at IS NULL OR start_at < ?) ORDER BY id DESC LIMIT 1`).bind(new Date(now.getTime() - 3 * 86400000).toISOString()).first(),
      env.DB.prepare(`SELECT left_open FROM weekly_reviews WHERE week < ? AND completed_at IS NOT NULL ORDER BY week DESC LIMIT 1`).bind(stats.week).first<{ left_open: string | null }>(),
      skillState(env, now, stats.catches),
      getCurve(env, now).catch(() => null),
      plateauState(env, now).catch(() => null),
      ritualOff(env, "skill"),
      northStars(env),
      patternState(env, now),
      changeSuggestions(env, now),
      openExperiment(env),
    ]);
    // Section 10.6.3: a thread left undecided at the last closed review must get a call this time. It comes first.
    const second = new Set<number>(prev?.left_open ? (JSON.parse(prev.left_open) as number[]) : []);
    const triage = list.map((t) => ({ ...t, second: second.has(t.id) })).sort((a, b) => Number(b.second) - Number(a.second));
    return json({ ...stats, triage, read: r?.read ? JSON.parse(r.read) : null, read_source: r?.read_source ?? null, done: !!r?.completed_at, last_experiment: lastExp ?? null, skill: skillOff ? null : skill, curve: curve ? { total: curve.total, this_week: curve.this_week, line: curve.line } : null, plateau: plateau ? plateauView(plateau) : null, north_stars: stars, patterns, changes, open_experiment: openExp });
  }
  if (request.method === "GET" && url.pathname === "/api/review/decisions") return json({ decisions: await decisionLog(env) });
  if (request.method === "GET" && url.pathname === "/api/review/report") {
    const week = url.searchParams.get("week");
    if (week !== null && !WEEK_RE.test(week)) return json({ error: "bad_request", reason: "week must look like 2026-W50" }, 400);
    const rep = await reviewReport(env, now, week);
    if (!rep) return json({ error: "not_found", reason: "no saved review for that week" }, 404);
    const headers: Record<string, string> = {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      // The page has no script and loads nothing from outside.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    };
    if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="uncover-week-${rep.week}.html"`;
    return new Response(rep.html, { headers });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  if (typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request" }, 400);
  try {
    if (url.pathname === "/api/review/triage" || url.pathname === "/api/review/stack") {
      const id = body.thread_id;
      // M10 item 1: "restart" brings a parked thread back to active with a next step (triage only, not the stack).
      const restart = body.decision === "restart" && url.pathname === "/api/review/triage";
      const decision = (restart ? "shrink" : body.decision) as (typeof DECISIONS)[number];
      if (!Number.isInteger(id)) throw new ReviewError("thread_id is required");
      if (!DECISIONS.includes(decision)) throw new ReviewError("decision must be finish, shrink, park or kill");
      const step = typeof body.step === "string" ? body.step.replace(/\s+/g, " ").trim().slice(0, 300) : "";
      const stack = url.pathname === "/api/review/stack" ? validAnswers(body) : null;
      if (url.pathname === "/api/review/stack" && !stack) throw new ReviewError("answer stakes, signal and values");
      if (step && suggestsCrisis(step)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if ((decision === "finish" || decision === "shrink") && !step) throw new ReviewError("write the next step");
      const label = restart ? "restart" : decision;
      const t = await env.DB.prepare(`SELECT id FROM threads WHERE id = ?`).bind(id).first();
      if (!t) throw new ReviewError("unknown thread");
      const stamp = now.toISOString();
      const status = decision === "park" ? "parked" : decision === "kill" ? "killed" : "active";
      const isStep = decision === "finish" || decision === "shrink";
      const due = decision === "park" ? new Date(now.getTime() + PARK_DAYS * 86400000).toISOString() : null;
      const lesson = decision === "kill" && step ? step : null;
      const stmts = [
        env.DB.prepare(`UPDATE threads SET status = ?, next_step = COALESCE(?, next_step), lesson = COALESCE(?, lesson), decision_due_at = ?, last_activity_at = ?, activity_source = 'weekly_review', ${decision === "kill" || decision === "park" ? "focus_slot = NULL, " : ""}updated_at = ? WHERE id = ?`)
          .bind(status, isStep ? step : null, lesson, due, stamp, stamp, id),
        env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'weekly_review', ?, ?)`)
          .bind(id, stack ? decisionSummary(stack, decision, step || null) : `Decision: ${label}${step ? `. Next step: ${step}` : ""}`, stamp),
      ];
      const stats = await weekStats(env, now);
      await ensureRow(env, stats.week, stats);
      stmts.push(env.DB.prepare(`UPDATE weekly_reviews SET triaged = triaged + 1 WHERE week = ?`).bind(stats.week));
      if (stack) {
        stmts.push(env.DB.prepare(`INSERT INTO decisions (thread_id, week, stakes, signal, value, suggested, decision, commitment) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, stats.week, stack.stakes, stack.signal, stack.values, suggestDecision(stack).decision, decision, step || null));
      }
      await env.DB.batch(stmts);
      return json({ ok: true, remaining: (await triageList(env, now)).length });
    }
    if (url.pathname === "/api/review/read") {
      const stats = await weekStats(env, now);
      const plateau = await plateauState(env, now).catch(() => null);
      const patterns = await patternState(env, now);
      await ensureRow(env, stats.week, stats);
      let read: ReviewRead | null = null;
      let source: "coach" | "plain" = "plain";
      let notice: string | null = null;
      try {
        const { pack } = await coachContext(env, now, deps.calendarFetch);
        const r = await callClaude(env, { job: "weekly_review", system: REVIEW_JOB, cachedContext: pack, messages: [{ role: "user", content: `His week in numbers:\n${JSON.stringify({ ...stats, plateau: plateau ? { state: plateau.state, line: plateau.line, signals: plateau.signals, proposal: plateau.proposal, choice: plateau.choice?.choice ?? null } : null, rose_thorn_repeats: patterns.map((p) => ({ kind: p.kind, word: p.word, days: p.days })) })}` }], fetchImpl: deps.fetchImpl, now: deps.now });
        const parsed = parseReviewRead(r.text);
        if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
        if (parsed) { read = parsed; source = "coach"; } else notice = "The coach's reply was not usable. Here is a plain read.";
      } catch (e) {
        notice = e instanceof ConfigError ? "The coach needs the Claude API key. Here is a plain read."
          : e instanceof BudgetExceededError ? "This month's API budget is used up. Here is a plain read." : "The coach did not answer. Here is a plain read.";
      }
      read ??= plainRead(stats, plateau?.state === "plateau" && !plateau.choice ? plateau.line : null);
      await env.DB.prepare(`UPDATE weekly_reviews SET read = ?, read_source = ?, updated_at = ? WHERE week = ?`).bind(JSON.stringify(read), source, now.toISOString(), stats.week).run();
      if (read.notebook) await env.DB.prepare(`INSERT INTO coach_notebook (week, notes) VALUES (?, ?)`).bind(stats.week, read.notebook).run();
      return json({ read, source, notice });
    }
    // M6 item 6: the pattern note is used by the coach only after Evan approves it (he can fix the words first).
    if (url.pathname === "/api/review/notebook") {
      const stats = await weekStats(env, now);
      const n = await env.DB.prepare(`SELECT id FROM coach_notebook WHERE week = ? ORDER BY id DESC LIMIT 1`).bind(stats.week).first<{ id: number }>();
      if (!n) throw new ReviewError("no pattern note this week");
      if (body.decision === "reject") {
        await env.DB.prepare(`UPDATE coach_notebook SET rejected_at = ?, approved_at = NULL, updated_at = ? WHERE id = ?`).bind(now.toISOString(), now.toISOString(), n.id).run();
        return json({ ok: true, approved: false });
      }
      if (body.decision !== "approve") throw new ReviewError("decision must be approve or reject");
      const notes = typeof body.notes === "string" ? body.notes.replace(/\s*\u2014\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, 600) : "";
      if (notes && suggestsCrisis(notes)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      await env.DB.prepare(`UPDATE coach_notebook SET notes = COALESCE(NULLIF(?, ''), notes), approved_at = ?, rejected_at = NULL, updated_at = ? WHERE id = ?`).bind(notes, now.toISOString(), now.toISOString(), n.id).run();
      return json({ ok: true, approved: true });
    }
    if (url.pathname === "/api/review/done") {
      checkSkillChoice(body.skill);
      const stats = await weekStats(env, now);
      await ensureRow(env, stats.week, stats);
      const r = (await row(env, stats.week))!;
      const read = r.read ? (JSON.parse(r.read) as ReviewRead) : null;
      let expId: number | null = r.experiment_id;
      const verdict = typeof body.last_verdict === "string" && ["keep", "change", "drop", "inconclusive"].includes(body.last_verdict) ? body.last_verdict : null;
      // The experiment he answers now keeps his verdict. Any other open one is replaced by the new one (Needs Evan O).
      const answered = verdict && Number.isInteger(body.last_experiment_id) ? (body.last_experiment_id as number) : null;
      if (body.accept_experiment === true && read?.experiment && !expId) expId = await startExperiment(env, now, read.experiment, answered);
      const stmts = [
        env.DB.prepare(`UPDATE weekly_reviews SET completed_at = ?, experiment_id = ?, stats = ?, left_open = ?, updated_at = ? WHERE week = ?`)
          .bind(now.toISOString(), expId, JSON.stringify(stats), JSON.stringify((await triageList(env, now)).map((t) => t.id)), now.toISOString(), stats.week),
        env.DB.prepare(`INSERT INTO time_allocation (week, lcs_pct, cafecito_pct, joy_pct) VALUES (?, ?, ?, ?) ON CONFLICT(week) DO UPDATE SET lcs_pct = excluded.lcs_pct, cafecito_pct = excluded.cafecito_pct, joy_pct = excluded.joy_pct, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
          .bind(stats.week, ...stats.allocation.rows.map((x) => (stats.allocation.total ? x.pct : null))),
      ];
      // Friction verdicts: only for flagged flows. Cutting the evening review turns its daily ping off (Settings can turn it back on).
      const fv = body.friction && typeof body.friction === "object" && !Array.isArray(body.friction) ? (body.friction as Record<string, unknown>) : {};
      const cut: string[] = [];
      for (const f of stats.friction.filter((x) => x.flagged)) {
        const v = fv[f.flow];
        if (typeof v !== "string" || !(FRICTION_VERDICTS as readonly string[]).includes(v)) continue;
        stmts.push(env.DB.prepare(`INSERT INTO friction_verdicts (week, flow, verdict, skip_rate, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(week, flow) DO UPDATE SET verdict = excluded.verdict, skip_rate = excluded.skip_rate, updated_at = excluded.updated_at`)
          .bind(stats.week, f.flow, v, f.this_week.rate, now.toISOString(), now.toISOString()));
        if (v === "cut") cut.push(f.flow);
      }
      if (cut.includes("evening_review")) {
        stmts.push(env.DB.prepare(`INSERT INTO app_settings (key, value) VALUES ('evening_push', 'off') ON CONFLICT(key) DO UPDATE SET value = 'off', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`));
      }
      if (verdict && Number.isInteger(body.last_experiment_id) && body.last_experiment_id !== expId) {
        stmts.push(env.DB.prepare(`UPDATE experiments SET verdict = ?, updated_at = ? WHERE id = ? AND verdict IS NULL`).bind(verdict, now.toISOString(), body.last_experiment_id));
      }
      await env.DB.batch(stmts);
      // A kept experiment becomes a playbook rule in his words (section 10.6.5).
      let ruleId: number | null = null;
      const pr = body.playbook_rule as Record<string, unknown> | undefined;
      if (verdict === "keep" && Number.isInteger(body.last_experiment_id) && pr && typeof pr === "object") {
        try { ruleId = await addRule(env, { rule: pr.rule, category: pr.category, experiment_id: body.last_experiment_id }, now); }
        catch (e) { if (!(e instanceof RuleError)) throw e; if (e.message === "crisis") await logCrisis(env); }
      }
      // M5 item 2: his answer to a plateau (change, rest or keep). Only when this week shows one and no answer holds yet.
      let plateauChoice: string | null = null;
      if (body.plateau !== undefined) {
        const p = await plateauState(env, now).catch(() => null);
        if (p?.state === "plateau" && !p.choice) plateauChoice = await applyPlateauChoice(env, body.plateau, stats.week, p.state, now);
      }
      // M4 item 9: skill of the week (keep, graduate, switch or start). Checked at the top, before anything is written.
      const skillResult = await applySkillChoice(env, body.skill, stats.week, now);
      return json({ ok: true, experiment_id: expId, cut, playbook_rule_id: ruleId, plateau: plateauChoice, skill: skillResult, changes: await changeSuggestions(env, now) });
    }
    // M10 item 4a: one tap on a repeated thorn or rose. The text comes from the server, never from the phone.
    if (url.pathname === "/api/review/pattern") {
      if (body.kind !== "thorn" && body.kind !== "rose") throw new ReviewError("kind must be thorn or rose");
      const c = (await patternState(env, now)).find((p) => p.kind === body.kind && p.word === body.word);
      if (!c) throw new ReviewError("no such pattern now");
      if (c.kind === "thorn") return json({ ok: true, experiment_id: await startExperiment(env, now, { text: c.text, measure: c.measure ?? null }) });
      try {
        return json({ ok: true, playbook_rule_id: await addRule(env, { rule: c.text, category: guessCategory(c.word) }, now) });
      } catch (e) {
        if (e instanceof RuleError) { if (e.message === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); } throw new ReviewError(e.message); }
        throw e;
      }
    }
    // M10 item 4b: one tap on the experiment a "change" verdict suggests.
    if (url.pathname === "/api/review/change") {
      const c = (await changeSuggestions(env, now)).find((x) => x.flow === body.flow);
      if (!c) throw new ReviewError("no change to start for this flow");
      return json({ ok: true, experiment_id: await startExperiment(env, now, c) });
    }
    return json({ error: "not_found" }, 404);
  } catch (e) {
    if (e instanceof ReviewError || e instanceof SkillError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
