// Home v1 API (BUILD_LOOP.md M1 item 4, MASTER_PROMPT.md sections 1A, 1B, 8.2, 10.4).
//
//   GET  /api/home               today's one thing, next step, top three, outcome counts
//   POST /api/home/top           tap to complete one of the top three (saved to today's morning check-in)
//   POST /api/home/capture       "Tell me anything" to idea_inbox with a 72-hour cooling period
//   GET  /api/home/frozen        I'm frozen: the one question and Evan's real active threads
//   POST /api/home/frozen        a 2-minute first step for the heaviest thread (Sonnet, coach prompt)
//   POST /api/home/frozen/done   the 2-minute focus ended: logs friction and the thread activity
//
// Access is checked by the caller. Writes take JSON only.
import { callClaude } from "./llm";
import { allocation } from "./shared/review";
import { renderContextPack } from "./prompts";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { localNow, validTimeZone } from "./push/schedule";
import {
  FOCUS_SECONDS, FROZEN_BREATH_SECONDS, FROZEN_OPTIONS, MAX_CAPTURE_CHARS,
  activeThreads, captureMessage, cleanStep, coolingUntil, deriveTopThree, fallbackStep, outcomeLine, parseTopThree,
  type HomeThread, type OutcomeCounts, type TopItem,
  isEnergy, isMinutes, pickOneThing, type NowState, type SplitState,
} from "./shared/home";
import type { Env } from "./env";
import { travelOn } from "./travel";
import { acceptedSevenIds } from "./mapSeven";
import { sevenFirst } from "./shared/map";
import { TRAVEL_TOP_TARGET } from "./shared/travel";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export interface HomeDeps {
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

interface ThreadRow extends HomeThread {
  domain: string;
  description: string | null;
  last_heard: string | null;
  deep_answers: string | null;
  lives_in: string | null;
  last_activity_at: string | null;
}

async function threads(env: Env): Promise<ThreadRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, status, sweep_rating, rank_position, focus_slot, next_step, description, last_heard, deep_answers, lives_in, last_activity_at FROM threads`,
  ).all<ThreadRow>();
  return results;
}

/**
 * Evan's active threads in Home order. Needs Evan N (2026-12-15): once he accepts the 7 on Your Map, that order
 * leads (today's one thing, the top three, I'm frozen). With no accepted 7, Home keeps its own order.
 */
async function ordered(env: Env, all: ThreadRow[]): Promise<ThreadRow[]> {
  return sevenFirst(activeThreads(all), await acceptedSevenIds(env));
}

async function today(env: Env, now: Date): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
  return localNow(now, tz).date;
}

async function morningCheckin(env: Env, date: string): Promise<{ id: number; top_three: string | null; done: string | null } | null> {
  return env.DB.prepare(`SELECT id, top_three, done FROM checkins WHERE type = 'morning' AND date = ? ORDER BY id DESC LIMIT 1`)
    .bind(date)
    .first<{ id: number; top_three: string | null; done: string | null }>();
}

async function topThree(env: Env, date: string, active: HomeThread[]): Promise<{ items: TopItem[]; saved: boolean }> {
  const row = await morningCheckin(env, date);
  const saved = row ? parseTopThree(row.top_three, row.done) : [];
  if (saved.length) return { items: saved, saved: true };
  return { items: deriveTopThree(active).map((text) => ({ text, done: false })), saved: false };
}

async function outcomes(env: Env, now: Date): Promise<OutcomeCounts> {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const count = async (sql: string): Promise<number> => (await env.DB.prepare(sql).bind(since).first<{ n: number }>())?.n ?? 0;
  const [on_time_exits, threads_closed, wins, first_steps, focus_sessions] = await Promise.all([
    count(`SELECT COUNT(*) n FROM transitions WHERE actual_at IS NOT NULL AND delta_minutes <= 0 AND planned_at >= ?`),
    count(`SELECT COUNT(*) n FROM threads WHERE status IN ('done','killed') AND merged_into IS NULL AND updated_at >= ?`),
    count(`SELECT COUNT(*) n FROM wins WHERE created_at >= ?`),
    count(`SELECT COUNT(*) n FROM friction_metrics WHERE flow IN ('frozen','focus') AND skipped = 0 AND created_at >= ?`),
    // Full focus sessions (Focus v1) that moved the work: done or moved. Stuck and switched are not counted, never shown as misses.
    count(`SELECT COUNT(*) n FROM focus_sessions WHERE outcome IN ('done','moved') AND ended_at >= ?`),
  ]);
  return { on_time_exits, threads_closed, wins, first_steps, focus_sessions };
}

/** Focus minutes per area in the last 7 days, as the weekly review counts them (sessions that ended, 180 min cap). */
async function focusSplit(env: Env, now: Date): Promise<SplitState | null> {
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const rows = await env.DB.prepare(`SELECT t.domain, s.started_at, s.ended_at FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.started_at >= ? AND s.ended_at IS NOT NULL`)
    .bind(since).all<{ domain: string; started_at: string; ended_at: string }>().then((r) => r.results).catch(() => null);
  if (!rows) return null;
  const minutes: Record<string, number> = {};
  for (const r of rows) minutes[r.domain] = (minutes[r.domain] ?? 0) + Math.max(0, Math.min(180, Math.round((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 60000)));
  return allocation(minutes);
}

/** Today's latest energy and time taps, or null when he has not tapped today. */
async function nowState(env: Env, date: string): Promise<NowState | null> {
  const r = await env.DB.prepare(`SELECT energy, minutes FROM now_checks WHERE date = ? ORDER BY id DESC LIMIT 1`).bind(date).first<{ energy: string | null; minutes: number | null }>().catch(() => null);
  return r ? { energy: isEnergy(r.energy) ? r.energy : null, minutes: r.minutes } : null;
}

/** POST /api/home/now { energy?, minutes? }: one tap each. Keeps the other value from earlier today. */
async function saveNow(env: Env, now: Date, body: Record<string, unknown>): Promise<Response> {
  if (body.energy !== undefined && !isEnergy(body.energy)) throw new Bad("energy must be low, medium or high");
  if (body.minutes !== undefined && !isMinutes(body.minutes)) throw new Bad("minutes must be 15, 30, 60 or 120");
  const date = await today(env, now);
  const prev = await nowState(env, date);
  const energy = (body.energy as string | undefined) ?? prev?.energy ?? null;
  const minutes = (body.minutes as number | undefined) ?? prev?.minutes ?? null;
  await env.DB.prepare(`INSERT INTO now_checks (date, energy, minutes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).bind(date, energy, minutes, now.toISOString(), now.toISOString()).run();
  return json(await getHome(env, now));
}

export async function getHome(env: Env, now: Date): Promise<Record<string, unknown>> {
  const date = await today(env, now);
  const active = await ordered(env, await threads(env));
  const now_state = await nowState(env, date);
  const { thread: first, why } = pickOneThing(active, now_state, await focusSplit(env, now));
  const counts = await outcomes(env, now);
  const travel = await travelOn(env, date);
  const tops = await topThree(env, date, active);
  const cooling = await env.DB.prepare(`SELECT COUNT(*) n FROM idea_inbox WHERE outcome IS NULL AND cooling_until > ?`)
    .bind(now.toISOString())
    .first<{ n: number }>();
  return {
    date,
    one_thing: first ? { thread_id: first.id, name: first.name, next_step: first.next_step, why } : null,
    now_state,
    // M8 (section 10.3): a travel day lowers the target to one thing. The saved list keeps all three.
    top_three: travel ? { ...tops, items: tops.items.slice(0, TRAVEL_TOP_TARGET), travel: true } : tops,
    travel,
    outcomes: { ...counts, line: outcomeLine(counts) },
    ideas_cooling: cooling?.n ?? 0,
    focus_seconds: FOCUS_SECONDS,
  };
}

class Bad extends Error {}

async function setTopDone(env: Env, now: Date, body: Record<string, unknown>): Promise<{ items: TopItem[]; saved: boolean }> {
  const index = body.index;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 2) throw new Bad("index must be 0, 1 or 2");
  if (typeof body.done !== "boolean") throw new Bad("done must be true or false");
  const date = await today(env, now);
  const current = await topThree(env, date, await ordered(env, await threads(env)));
  const item = current.items[index];
  if (!item) throw new Bad("no item at that index");
  // The client sends the text it showed. If the list changed since, refuse rather than tick the wrong item.
  if (typeof body.text === "string" && body.text !== item.text) throw new Bad("stale");
  const items = current.items.map((x, i) => (i === index ? { ...x, done: body.done as boolean } : x));
  const top = JSON.stringify(items.map((x) => x.text));
  const done = JSON.stringify(items.map((x) => x.done));
  const at = now.toISOString();
  const row = await morningCheckin(env, date);
  if (row) await env.DB.prepare(`UPDATE checkins SET top_three = ?, done = ?, updated_at = ? WHERE id = ?`).bind(top, done, at, row.id).run();
  else await env.DB.prepare(`INSERT INTO checkins (type, date, top_three, done) VALUES ('morning', ?, ?, ?)`).bind(date, top, done).run();
  return { items, saved: true };
}

async function capture(env: Env, now: Date, body: Record<string, unknown>): Promise<Response> {
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) throw new Bad("text is required");
  if (text.length > MAX_CAPTURE_CHARS) throw new Bad(`text is longer than ${MAX_CAPTURE_CHARS} characters`);
  if (suggestsCrisis(text)) {
    // Section 3 rule 3: stop, care, 988, a trusted person. Log only the fact. The text is not stored.
    await logCrisis(env);
    return json({ crisis: true, ...CRISIS_MESSAGE });
  }
  const active = await ordered(env, await threads(env));
  const backTo = active[0]?.name ?? null;
  // The same text while it still cools (double tap, offline queue replay, the same idea again) is the same capture.
  const recent = await env.DB.prepare(`SELECT id, cooling_until FROM idea_inbox WHERE idea = ? AND outcome IS NULL AND cooling_until > ? ORDER BY id DESC LIMIT 1`)
    .bind(text, now.toISOString())
    .first<{ id: number; cooling_until: string }>();
  if (recent) return json({ id: recent.id, cooling_until: recent.cooling_until, back_to: backTo, message: captureMessage(backTo), duplicate: true });
  const until = coolingUntil(now);
  const r = await env.DB.prepare(`INSERT INTO idea_inbox (idea, captured_at, cooling_until) VALUES (?, ?, ?)`).bind(text, now.toISOString(), until).run();
  return json({ id: Number(r.meta.last_row_id), cooling_until: until, back_to: backTo, message: captureMessage(backTo) }, 201);
}

function frozenOptions(active: ThreadRow[]): Array<{ id: number; name: string; domain: string }> {
  return active.slice(0, FROZEN_OPTIONS).map((t) => ({ id: t.id, name: t.name, domain: t.domain }));
}

/** Job instructions for the 2-minute first step. The coach rules and safety rules come first (llm.ts). */
export const FROZEN_JOB = `Job: I'm frozen.
Evan tapped "I'm frozen" on Home and picked the thread that feels heaviest right now.
Give him one first physical step that takes 2 minutes or less.
- One sentence. 20 words or fewer. Start with a verb.
- Physical and concrete: open a file, write one line, find one link, set out one thing.
- It never sends anything to another person. Drafting is fine.
- No preamble, no question, no list, no praise. Reply with the step only.
- If his words suggest self-harm, suicide or harm to others, follow the crisis protocol instead.`;

function threadBrief(t: ThreadRow): string {
  let deep: Record<string, unknown> = {};
  try {
    deep = t.deep_answers ? (JSON.parse(t.deep_answers) as Record<string, unknown>) : {};
  } catch {
    /* ignore bad JSON */
  }
  const pick = (k: string) => {
    const v = deep[k] as { option?: string; text?: string } | string | undefined;
    if (!v) return null;
    if (typeof v === "string") return v;
    return [v.option, v.text].filter(Boolean).join(". ") || null;
  };
  return [
    `Thread: ${t.name} (${t.domain}, status ${t.status}).`,
    t.description ? `What it is: ${t.description}` : null,
    t.last_heard ? `Last heard: ${t.last_heard}` : null,
    t.next_step ? `Next step on file: ${t.next_step}` : null,
    pick("blockers") ? `Blocker he named: ${pick("blockers")}` : null,
    t.lives_in ? `Where the work lives: ${t.lives_in}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

async function frozenStep(env: Env, body: Record<string, unknown>, deps: HomeDeps): Promise<Response> {
  const all = await threads(env);
  const active = await ordered(env, all);
  let thread: ThreadRow | null = null;
  let own: string | null = null;
  if (body.thread_id !== undefined && body.thread_id !== null) {
    if (typeof body.thread_id !== "number") throw new Bad("thread_id must be a number");
    thread = all.find((t) => t.id === body.thread_id) ?? null;
    if (!thread) throw new Bad("unknown thread");
  } else {
    own = typeof body.text === "string" ? body.text.trim().slice(0, 500) : "";
    if (!own) throw new Bad("thread_id or text is required");
    if (suggestsCrisis(own)) {
      await logCrisis(env);
      return json({ crisis: true, ...CRISIS_MESSAGE });
    }
  }

  const pack = renderContextPack({
    active_threads: active.filter((t) => t.status !== "stalled").slice(0, 7).map((t) => `- ${t.name}${t.next_step ? `: ${t.next_step}` : ""}`).join("\n"),
    stalled_threads: active.filter((t) => t.status === "stalled").slice(0, 7).map((t) => `- ${t.name}${t.next_step ? `: ${t.next_step}` : ""}`).join("\n"),
  });
  // "Too big" on Home (M6 item 3): the same 2-minute first step, for the next step he finds too big.
  const tooBig = typeof body.too_big === "string" ? body.too_big.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (tooBig && suggestsCrisis(tooBig)) { await logCrisis(env); return json({ crisis: true, ...CRISIS_MESSAGE }); }
  const ask = thread
    ? `${tooBig ? `This next step feels too big to start: "${tooBig}". Give the first 2 minutes of it.\n` : "The heaviest thread right now:\n"}${threadBrief(thread)}`
    : `The heaviest thing right now, in his words: ${own}`;

  let step = "";
  let source: "coach" | "fallback" = "fallback";
  try {
    const r = await callClaude(env, { job: "daily_flow", system: FROZEN_JOB, cachedContext: pack, messages: [{ role: "user", content: ask }], fetchImpl: deps.fetchImpl, now: deps.now });
    step = cleanStep(r.text);
    if (step) source = "coach";
  } catch {
    // No key, budget stop or an API error: the flow still works with a plain first step.
  }
  if (!step) step = fallbackStep(thread);
  return json({ step, source, thread: thread ? { id: thread.id, name: thread.name } : null, focus_seconds: FOCUS_SECONDS, breath_seconds: FROZEN_BREATH_SECONDS });
}

async function frozenDone(env: Env, now: Date, body: Record<string, unknown>): Promise<Response> {
  const seconds = body.seconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0 || seconds > 3600) throw new Bad("seconds must be 0 to 3600");
  const started = body.started === true;
  // "frozen": from I'm frozen. "focus": Start on the next step line. Same 2-minute timer.
  const flow = body.from === "next_step" ? "focus" : "frozen";
  const step = typeof body.step === "string" ? body.step.trim().slice(0, 300) : "";
  let threadId: number | null = null;
  if (typeof body.thread_id === "number") {
    const t = await env.DB.prepare(`SELECT id FROM threads WHERE id = ?`).bind(body.thread_id).first<{ id: number }>();
    if (!t) throw new Bad("unknown thread");
    threadId = t.id;
  }
  const at = now.toISOString();
  const date = await today(env, now);
  const stmts = [
    env.DB.prepare(`INSERT INTO friction_metrics (flow, completion_seconds, skipped, date) VALUES (?, ?, ?, ?)`).bind(flow, Math.round(seconds), started ? 0 : 1, date),
  ];
  if (threadId !== null && started) {
    stmts.push(
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, ?, ?, ?)`).bind(threadId, flow, step ? `Started a 2-minute first step: ${step}` : "Started a 2-minute first step.", at),
      env.DB.prepare(`UPDATE threads SET last_activity_at = ?, activity_source = ?, updated_at = ? WHERE id = ?`).bind(at, flow, at, threadId),
    );
  }
  await env.DB.batch(stmts);
  return json({ ok: true, message: started ? "You started. That is the hard part." : "Stopped. That is fine. The step will wait." });
}

/** Routes under /api/home. Returns null for paths it does not own. */
export async function handleHome(request: Request, env: Env, url: URL, deps: HomeDeps = {}): Promise<Response | null> {
  if (url.pathname !== "/api/home" && !url.pathname.startsWith("/api/home/")) return null;
  const now = (deps.now ?? (() => new Date()))();
  const route = `${request.method} ${url.pathname}`;
  try {
    if (route === "GET /api/home") return json(await getHome(env, now));
    if (route === "GET /api/home/frozen") {
      const active = await ordered(env, await threads(env));
      return json({ question: "Which thread feels heaviest right now?", threads: frozenOptions(active) });
    }
    const writes = ["POST /api/home/top", "POST /api/home/capture", "POST /api/home/frozen", "POST /api/home/frozen/done", "POST /api/home/now"];
    if (!writes.includes(route)) {
      const known = ["/api/home", "/api/home/frozen", "/api/home/top", "/api/home/capture", "/api/home/frozen/done", "/api/home/now"];
      return json({ error: known.includes(url.pathname) ? "method_not_allowed" : "not_found" }, known.includes(url.pathname) ? 405 : 404);
    }
    if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "bad_json" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
    if (route === "POST /api/home/top") return json(await setTopDone(env, now, body));
    if (route === "POST /api/home/capture") return await capture(env, now, body);
    if (route === "POST /api/home/now") return await saveNow(env, now, body);
    if (route === "POST /api/home/frozen") return await frozenStep(env, body, deps);
    return await frozenDone(env, now, body);
  } catch (e) {
    if (e instanceof Bad) return json({ error: e.message === "stale" ? "stale" : "bad_request", reason: e.message }, e.message === "stale" ? 409 : 400);
    throw e;
  }
}
