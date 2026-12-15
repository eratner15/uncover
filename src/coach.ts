// Coach in a box API (Evan, 2026-12-05). A conversation with Sonnet (job coach_chat) that knows his day.
//   GET  /api/coach            quick starts and the latest conversation (if stored and recent)
//   POST /api/coach/message    one turn: { text, history, conversation_id?, starter? } -> { reply, action }
// Safety: crisis words stop the turn before any model call (care and 988, nothing stored). The coach
// system prompt with the safety rules goes first on every call (src/llm.ts). Conversation text is
// stored only encrypted; without ENCRYPTION_KEY nothing is stored. The coach drafts only.
import { brainContextLines } from "./brain";
import { acceptedSevenIds } from "./mapSeven";
import { sevenFirst } from "./shared/map";
import type { Env } from "./env";
import { skillContextLine } from "./skills";
import { plateauContext } from "./plateau";
import { ritualContextLine } from "./rituals";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { decryptField, encryptField, importKey } from "./crypto";
import { renderContextPack } from "./prompts";
import { localNow, validTimeZone } from "./push/schedule";
import { calendarDay, type Fetcher } from "./morning";
import { parkedDue, parkedLine } from "./shared/review";
import { PARK_DAYS } from "./shared/decision";
import { actionFromKey, actionKey, cleanHistory, COACH_JOB, MAX_TURN_CHARS, parseReply, STARTERS, type Turn } from "./shared/coach";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export interface CoachDeps { fetchImpl?: typeof fetch; now?: () => Date; calendarFetch?: Fetcher }

const RESUME_HOURS = 12;

async function tz(env: Env): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  return row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
}

type T = { id: number; name: string; domain: string; status: string; focus_slot: number | null; rank_position: number | null; next_step: string | null; stall_reason: string | null; why_it_matters: string | null; definition_of_done: string | null; decision_due_at?: string | null };

const line = (t: T, seven: number[] | null = null) => [`- [${t.id}] ${t.name} (${t.domain}, ${t.status}${seven?.includes(t.id) ? `, active 7 #${seven.indexOf(t.id) + 1}` : ""}${t.focus_slot ? `, focus ${t.focus_slot}` : ""})`,
  t.next_step && `next: ${t.next_step}`, t.why_it_matters && `why: ${t.why_it_matters}`, t.definition_of_done && `done when: ${t.definition_of_done}`, t.stall_reason && `stall: ${t.stall_reason}`]
  .filter(Boolean).join("; ");

/** Added to the job in talk mode. The safety rules still go first (src/llm.ts buildSystem). */
export const VOICE_STYLE = "Talk mode: Evan is speaking, and your reply is read out loud. Answer in 1 to 3 short spoken sentences. No lists, no headings, no symbols, no links. Still end with one question or one action.";

/** The context pack: what the coach knows about Evan right now. Returns the text and the thread ids in it. */
export async function coachContext(env: Env, now: Date, calendarFetch?: Fetcher): Promise<{ pack: string; threadIds: Set<number> }> {
  const zone = await tz(env);
  const local = localNow(now, zone);
  const q = <R>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<R>().then((r) => r.results).catch(() => [] as R[]);
  const [rows, beliefs, playbook, checkins, evenings, notebook, session, cal, saved7] = await Promise.all([
    q<T>(`SELECT id, name, domain, status, focus_slot, rank_position, next_step, stall_reason, why_it_matters, definition_of_done, decision_due_at FROM threads
          WHERE domain != 'Self' AND status NOT IN ('done','killed') ORDER BY focus_slot IS NULL, focus_slot, rank_position IS NULL, rank_position, id LIMIT 40`),
    q<{ statement: string; confidence: string; status: string; evidence: string; group_label: string | null }>(`SELECT statement, confidence, status, evidence, group_label FROM beliefs WHERE status != 'rejected' ORDER BY (status IN ('confirmed','corrected')) DESC, value_score DESC LIMIT 30`),
    q<{ category: string; rule: string; graduated: number }>(`SELECT category, rule, graduated FROM playbook WHERE dropped_at IS NULL ORDER BY graduated, evidence_count DESC LIMIT 8`),
    q<{ date: string; energy: number | null; sleep_hours: number | null; top_three: string | null }>(`SELECT date, energy, sleep_hours, top_three FROM checkins WHERE type = 'morning' ORDER BY date DESC LIMIT 7`),
    q<{ date: string; rose: string | null; thorn: string | null; bud: string | null; biggest_win: string | null; tomorrow_first_step: string | null }>(`SELECT date, rose, thorn, bud, biggest_win, tomorrow_first_step FROM evening_reviews WHERE skipped = 0 ORDER BY date DESC LIMIT 7`),
    q<{ week: string; notes: string }>(`SELECT week, notes FROM coach_notebook WHERE approved_at IS NOT NULL AND rejected_at IS NULL ORDER BY id DESC LIMIT 1`),
    q<{ thread_name: string; step: string; started_at: string; planned_minutes: number }>(`SELECT t.name AS thread_name, s.step, s.started_at, s.planned_minutes FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1`),
    calendarDay(env, local.date, zone, calendarFetch).catch(() => null),
    acceptedSevenIds(env),
  ]);
  // Needs Evan N (2026-12-15): "one order everywhere". With an accepted 7 on Your Map, the coach reads that order first.
  const live7 = saved7?.filter((id) => rows.some((r) => r.id === id && r.status !== "parked")) ?? [];
  const seven = live7.length ? live7 : null;
  const threads = sevenFirst(rows, seven);
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const skillLine = await skillContextLine(env, now);
  const brain = await brainContextLines(env);
  const [plateauLine, ritualLine, experiment] = await Promise.all([
    plateauContext(env, now),
    ritualContextLine(env, now),
    env.DB.prepare(`SELECT hypothesis, metric, end_at FROM experiments WHERE verdict IS NULL AND replaced_at IS NULL AND end_at >= ? ORDER BY id DESC LIMIT 1`).bind(now.toISOString())
      .first<{ hypothesis: string; metric: string | null; end_at: string }>().catch(() => null),
  ]);
  const correction = (ev: string) => {
    try {
      const c = (JSON.parse(ev) as Array<{ correction?: string }>).map((x) => x?.correction).filter(Boolean);
      return c.length ? ` (his correction: ${c[c.length - 1]})` : "";
    } catch {
      return "";
    }
  };
  const active = threads.filter((t) => t.status !== "stalled" && t.status !== "parked");
  const pack = renderContextPack({
    today_calendar: [`Now: ${local.date} ${String(Math.floor(local.minutes / 60)).padStart(2, "0")}:${String(local.minutes % 60).padStart(2, "0")} (${zone}).`,
      session[0] ? `In a focus session now: ${session[0].thread_name}, step "${session[0].step}", ${session[0].planned_minutes} min from ${fmt(session[0].started_at)}.` : "",
      cal?.connected ? (cal.events.length ? cal.events.map((e) => `- ${e.allDay ? "all day" : `${fmt(e.start)} to ${fmt(e.end)}`}: ${e.title}`).join("\n") : "No events today.") : "Calendars not connected."]
      .filter(Boolean).join("\n"),
    active_threads: [seven ? "Order: his accepted active 7 from Your Map comes first." : "", ...active.slice(0, 15).map((t) => line(t, seven))].filter(Boolean).join("\n"),
    stalled_threads: [...threads.filter((t) => t.status === "stalled").slice(0, 10).map((t) => line(t, seven)),
      // M10 item 1: a parked thread whose review date came is due for a call (keep parked, restart or kill).
      ...threads.filter((t) => parkedDue(t, now)).slice(0, 10).map((t) => `${line(t)}; ${parkedLine(t.decision_due_at!, PARK_DAYS)} (due for a call in the weekly review)`)].join("\n"),
    confirmed_beliefs_top: beliefs.filter((b) => b.status === "confirmed" || b.status === "corrected").slice(0, 15).map((b) => `- ${b.group_label === "North star" ? "North star: " : ""}${b.statement}${correction(b.evidence)}`)
      .concat(brain.map((l) => `- ${l}`)).join("\n"),
    open_inferences: beliefs.filter((b) => b.status === "unconfirmed" && b.confidence === "inferred").slice(0, 5).map((b) => `- I think: ${b.statement}`).join("\n"),
    top_playbook_rules: [...playbook.map((p) => `- ${p.category}: ${p.rule}${p.graduated ? " (graduated: automatic now, do not prompt for it)" : ""}`), skillLine].filter(Boolean).join("\n"),
    active_experiment: [experiment ? `- ${experiment.hypothesis}${experiment.metric ? ` (measure: ${experiment.metric})` : ""}, until ${experiment.end_at.slice(0, 10)}` : "", plateauLine, ritualLine].filter(Boolean).join("\n"),
    last_7_checkins_and_evening_reviews: [
      ...checkins.map((c) => `- ${c.date} morning: energy ${c.energy ?? "?"}/5, sleep ${c.sleep_hours ?? "?"} h, top three ${c.top_three ?? "[]"}`),
      ...evenings.map((e) => `- ${e.date} evening: win "${e.biggest_win ?? ""}", thorn "${e.thorn ?? ""}", tomorrow first "${e.tomorrow_first_step ?? ""}"`),
    ].join("\n"),
    coach_notebook_latest: notebook[0] ? `${notebook[0].week}: ${notebook[0].notes}` : "",
  });
  return { pack, threadIds: new Set(threads.map((t) => t.id)) };
}

async function store(env: Env, now: Date, convId: number | null, starter: string | null, turns: Array<{ role: "user" | "assistant"; text: string; action?: string | null }>): Promise<number | null> {
  if (!env.ENCRYPTION_KEY) return null;
  const key = await importKey(env.ENCRYPTION_KEY);
  let id = convId;
  if (id) {
    const exists = await env.DB.prepare(`SELECT id FROM coach_conversations WHERE id = ?`).bind(id).first();
    if (!exists) id = null;
  }
  if (!id) {
    const r = await env.DB.prepare(`INSERT INTO coach_conversations (starter, created_at, updated_at) VALUES (?, ?, ?)`).bind(starter, now.toISOString(), now.toISOString()).run();
    id = Number(r.meta.last_row_id);
  }
  const stmts = [];
  for (const t of turns) {
    stmts.push(env.DB.prepare(`INSERT INTO coach_messages (conversation_id, role, text_enc, action) VALUES (?, ?, ?, ?)`).bind(id, t.role, await encryptField(key, t.text), t.action ?? null));
  }
  stmts.push(env.DB.prepare(`UPDATE coach_conversations SET updated_at = ? WHERE id = ?`).bind(now.toISOString(), id));
  await env.DB.batch(stmts);
  return id;
}

async function latest(env: Env, now: Date) {
  if (!env.ENCRYPTION_KEY) return null;
  const since = new Date(now.getTime() - RESUME_HOURS * 3600000).toISOString();
  const conv = await env.DB.prepare(`SELECT id FROM coach_conversations WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT 1`).bind(since).first<{ id: number }>();
  if (!conv) return null;
  const key = await importKey(env.ENCRYPTION_KEY);
  const { results } = await env.DB.prepare(`SELECT role, text_enc, action FROM coach_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 40`).bind(conv.id).all<{ role: "user" | "assistant"; text_enc: string; action: string | null }>();
  const messages = [];
  for (const m of results.reverse()) {
    try {
      messages.push({ role: m.role, text: await decryptField(key, m.text_enc), action: actionFromKey(m.action) });
    } catch {
      /* a row from an older key: skip it */
    }
  }
  return { id: conv.id, messages };
}

export async function handleCoach(request: Request, env: Env, url: URL, deps: CoachDeps = {}): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/coach")) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (url.pathname === "/api/coach" && request.method === "GET") {
    return json({ starters: STARTERS.map(({ key, label, text }) => ({ key, label, text })), conversation: await latest(env, now), stored: !!env.ENCRYPTION_KEY, ready: !!env.ANTHROPIC_API_KEY });
  }
  if (url.pathname !== "/api/coach/message") return json({ error: "not_found" }, 404);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TURN_CHARS) : "";
  if (!text) return json({ error: "bad_request", reason: "text is required" }, 400);
  const starter = typeof body.starter === "string" && STARTERS.some((s) => s.key === body.starter) ? body.starter : null;
  const convId = Number.isInteger(body.conversation_id) ? (body.conversation_id as number) : null;
  const history = cleanHistory(body.history);
  // Talk mode: the reply is read out loud, so it must be short and plain.
  const voice = body.voice === true;

  // Crisis protocol: stop coaching, care and 988, store nothing, log only the fact.
  if (suggestsCrisis(text)) {
    await logCrisis(env);
    return json({ crisis: CRISIS_MESSAGE });
  }

  const { pack, threadIds } = await coachContext(env, now, deps.calendarFetch);
  const messages: Turn[] = cleanHistory([...history, { role: "user", text }]);
  let raw: string;
  try {
    raw = (await callClaude(env, {
      job: "coach_chat", system: voice ? `${COACH_JOB}\n\n${VOICE_STYLE}` : COACH_JOB, cachedContext: pack,
      messages: messages.map((m) => ({ role: m.role, content: m.text })), fetchImpl: deps.fetchImpl, now: deps.now,
    })).text;
  } catch (e) {
    if (e instanceof ConfigError) return json({ error: "coach_not_configured" }, 503);
    if (e instanceof BudgetExceededError) return json({ error: "budget" }, 429);
    return json({ error: "coach_failed" }, 502);
  }
  const { text: reply, action } = parseReply(raw, threadIds);
  if (!reply) return json({ error: "coach_failed" }, 502);
  const id = await store(env, now, convId, starter, [{ role: "user", text }, { role: "assistant", text: reply, action: actionKey(action) }]);
  return json({ conversation_id: id, reply, action, stored: id !== null });
}
