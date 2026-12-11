// Evening review v1 (M1 item 5, MASTER_PROMPT.md section 10.2). Routes under /api/evening and /api/wins.
//
//   GET  /api/evening         today's state: review (done or skipped), top three, suggested win, voice ready
//   POST /api/evening/voice   audio body -> encrypted audio to R2, Whisper transcript (encrypted), parsed card
//   POST /api/evening/parse   {text} -> parsed card (text fallback; nothing stored)
//   POST /api/evening         {fields, ideas, win_domain, voice_note_id, completion_seconds, top_three_done} -> saved
//   POST /api/evening/skip    {completion_seconds} -> "Rough day, skip". Logged. No follow-up.
//   GET  /api/wins            Wins Wall (?domain=LCS|Cafecito|Joy+Revenue|Personal|Self)
//
// A saved or skipped review is a row in evening_reviews for the local date, so the evening push cron skips that day.
// Crisis protocol: a note that suggests self-harm or harm to others stores nothing and logs only
// "crisis protocol triggered" (section 3 rule 3).
import { callClaude } from "../llm";
import { WHISPER_FALLBACK_BYTES_PER_SECOND, whisperCost } from "../config/models";
import { encryptField, importKey } from "../crypto";
import { writeRunLog } from "../runlog";
import { getEveningSettings } from "../push/evening";
import { localNow } from "../push/schedule";
import type { Env } from "../env";
import { suggestsCrisis } from "../shared/crisis";
import {
  EVENING_FIELDS, MAIN_FIELDS, MAX_IDEAS, MAX_IDEA_CHARS, MAX_NOTE_CHARS, WIN_DOMAINS,
  cleanText, emptyFields, isWinDomain, parseEvening,
  type EveningFields, type EveningParse, type ModelClient,
} from "./parse";

export const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const VOICE_CONTEXT = "evening_review";
export const FRICTION_FLOW = "evening_review";
/** Up to 4 a.m. local time a review still counts for the day before. */
export const DAY_ROLLOVER_HOUR = 4;
export const IDEA_COOLING_HOURS = 72;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_COMPLETION_SECONDS = 60 * 60;

export interface EveningDeps {
  /** Model client for the parse. undefined = Haiku via callClaude. null = no model (keyword parse). */
  model?: ModelClient | null;
  now?: () => Date;
}

class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// ---- Dates ------------------------------------------------------------------

/** The review day in Evan's time zone. Before 4 a.m. it is still yesterday's review. */
export function eveningDate(now: Date, tz: string): string {
  const l = localNow(now, tz);
  if (l.minutes >= DAY_ROLLOVER_HOUR * 60) return l.date;
  return localNow(new Date(now.getTime() - (DAY_ROLLOVER_HOUR + 1) * 3600_000), tz).date;
}

async function reviewDate(env: Env, now: Date): Promise<string> {
  const s = await getEveningSettings(env.DB);
  return eveningDate(now, s.timezone);
}

// ---- Model client -----------------------------------------------------------

export function haikuClient(env: Env): ModelClient {
  return async ({ system, user }) => {
    const r = await callClaude(env, { job: "transcript_parse", system, messages: [{ role: "user", content: user }], maxTokens: 700 });
    return r.text;
  };
}

async function logCrisis(env: Env, now: Date): Promise<void> {
  await writeRunLog(env.DB, { job: "crisis_protocol", status: "ok", error: "crisis protocol triggered", startedAt: now.toISOString() });
}

// ---- State ------------------------------------------------------------------

export interface TopThree {
  checkin_id: number;
  items: string[];
  done: boolean[];
}

/** Today's top three, from the morning check-in (checkins.top_three JSON list; Home v1 writes it). */
export async function topThreeFor(env: Env, date: string): Promise<TopThree | null> {
  const row = await env.DB.prepare(
    `SELECT id, top_three, done FROM checkins WHERE type = 'morning' AND date = ? AND top_three IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).bind(date).first<{ id: number; top_three: string; done: string | null }>();
  if (!row) return null;
  let items: string[] = [];
  try {
    const raw = JSON.parse(row.top_three) as unknown;
    if (Array.isArray(raw)) {
      items = raw
        .map((x) => (typeof x === "string" ? x : x && typeof x === "object" ? ((x as Record<string, unknown>).text ?? (x as Record<string, unknown>).label) : null))
        .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        .slice(0, 3);
    }
  } catch {
    return null;
  }
  if (!items.length) return null;
  let done: boolean[] = [];
  try {
    const d = JSON.parse(row.done ?? "[]") as unknown;
    if (Array.isArray(d)) done = d.map((x) => x === true || x === 1);
  } catch {
    /* treat as not done */
  }
  return { checkin_id: row.id, items, done: items.map((_, i) => done[i] === true) };
}

/** A pre-filled biggest win from the day's activity: a closed thread first, then the latest thread event. */
export async function suggestedWin(env: Env, date: string): Promise<string | null> {
  const closed = await env.DB.prepare(
    `SELECT name FROM threads WHERE status = 'done' AND substr(updated_at, 1, 10) = ? ORDER BY updated_at DESC LIMIT 1`,
  ).bind(date).first<{ name: string }>();
  if (closed) return cleanText(`Closed ${closed.name}`);
  const ev = await env.DB.prepare(
    `SELECT t.name, e.summary FROM thread_events e JOIN threads t ON t.id = e.thread_id
     WHERE substr(e.occurred_at, 1, 10) = ? ORDER BY e.occurred_at DESC LIMIT 1`,
  ).bind(date).first<{ name: string; summary: string }>();
  return ev ? cleanText(`${ev.name}: ${ev.summary}`) : null;
}

type ReviewRow = EveningFields & { id: number; date: string; skipped: number; voice_note_id: number | null; completion_seconds: number | null };

async function reviewFor(env: Env, date: string): Promise<ReviewRow | null> {
  return env.DB.prepare(
    `SELECT id, date, rose, thorn, bud, biggest_win, grateful_for, tomorrow_first_step, skipped, voice_note_id, completion_seconds
     FROM evening_reviews WHERE date = ? ORDER BY id DESC LIMIT 1`,
  ).bind(date).first<ReviewRow>();
}

export function voiceReady(env: Env): boolean {
  return !!env.AI && !!env.ENCRYPTION_KEY;
}

export async function eveningState(env: Env, now: Date) {
  const date = await reviewDate(env, now);
  const review = await reviewFor(env, date);
  return {
    date,
    review: review ? { ...review, skipped: review.skipped === 1 } : null,
    top_three: await topThreeFor(env, date),
    suggested_win: await suggestedWin(env, date),
    voice: voiceReady(env),
    touched: await touchedToday(env, now),
  };
}

// ---- Threads touched today (M6 item 5) -------------------------------------------
export const TOUCHED_HOURS = 18;
export const TOUCHED_MAX = 5;
export const THREAD_LINE_MAX = 200;

/** Threads with activity in the last 18 hours (an evening review sees "today" without time zone math). */
export async function touchedToday(env: Env, now: Date): Promise<Array<{ id: number; name: string; next_step: string | null }>> {
  const since = new Date(now.getTime() - TOUCHED_HOURS * 3600_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, name, next_step FROM threads
     WHERE status NOT IN ('killed','done') AND domain != 'Self' AND merged_into IS NULL
       AND (last_activity_at >= ? OR id IN (SELECT thread_id FROM thread_events WHERE occurred_at >= ? AND source != 'evening'))
     ORDER BY last_activity_at DESC LIMIT ?`).bind(since, since, TOUCHED_MAX).all<{ id: number; name: string; next_step: string | null }>();
  return results;
}

/** One line per touched thread. Empty lines are skipped. A crisis line stops everything and stores nothing. */
export async function saveThreadLines(env: Env, body: unknown, now: Date): Promise<{ ok: true; saved: number } | { crisis: true }> {
  const raw = (body && typeof body === "object" && Array.isArray((body as Record<string, unknown>).updates) ? (body as { updates: unknown[] }).updates : null);
  if (!raw) throw new HttpError(400, "bad_request", "updates is required");
  const ups = raw.slice(0, TOUCHED_MAX).flatMap((u) => {
    const o = (u ?? {}) as Record<string, unknown>;
    const line = typeof o.line === "string" ? o.line.replace(/\s*\u2014\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, THREAD_LINE_MAX) : "";
    return Number.isInteger(o.thread_id) && line ? [{ id: o.thread_id as number, line }] : [];
  });
  if (ups.some((u) => suggestsCrisis(u.line))) { await logCrisis(env, now); return { crisis: true }; }
  const stamp = now.toISOString();
  let saved = 0;
  for (const u of ups) {
    const t = await env.DB.prepare(`SELECT id FROM threads WHERE id = ?`).bind(u.id).first();
    if (!t) continue;
    await env.DB.batch([
      env.DB.prepare(`UPDATE threads SET last_heard = ?, last_noted_at = ?, updated_at = ? WHERE id = ?`).bind(u.line, stamp, stamp, u.id),
      env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'evening', ?, ?)`).bind(u.id, `Evening update: ${u.line}`, stamp),
    ]);
    saved++;
  }
  return { ok: true, saved };
}

// ---- Validation -------------------------------------------------------------

export interface SaveInput {
  fields: EveningFields;
  ideas: string[];
  win_domain: (typeof WIN_DOMAINS)[number] | null;
  voice_note_id: number | null;
  completion_seconds: number | null;
  top_three_done: boolean[] | null;
}

export function validateSave(body: unknown): SaveInput {
  if (!body || typeof body !== "object") throw new HttpError(400, "bad_request", "body must be a JSON object");
  const b = body as Record<string, unknown>;
  if (!b.fields || typeof b.fields !== "object") throw new HttpError(400, "bad_request", "fields is required");
  const f = b.fields as Record<string, unknown>;
  const fields = emptyFields();
  for (const k of EVENING_FIELDS) fields[k] = cleanText(f[k]);
  if (!MAIN_FIELDS.some((k) => fields[k])) throw new HttpError(400, "bad_request", "say at least one of rose, thorn, bud or win");
  const ideas = Array.isArray(b.ideas)
    ? b.ideas.map((i) => cleanText(i, MAX_IDEA_CHARS)).filter((i): i is string => !!i).slice(0, MAX_IDEAS)
    : [];
  const vn = b.voice_note_id;
  if (vn !== undefined && vn !== null && !(Number.isInteger(vn) && (vn as number) > 0)) throw new HttpError(400, "bad_request", "voice_note_id must be an id");
  const td = b.top_three_done;
  if (td !== undefined && td !== null && !(Array.isArray(td) && td.length <= 3 && td.every((x) => typeof x === "boolean"))) {
    throw new HttpError(400, "bad_request", "top_three_done must be up to 3 booleans");
  }
  return {
    fields,
    ideas,
    win_domain: isWinDomain(b.win_domain) && fields.biggest_win ? b.win_domain : null,
    voice_note_id: (vn as number | null | undefined) ?? null,
    completion_seconds: seconds(b.completion_seconds),
    top_three_done: (td as boolean[] | null | undefined) ?? null,
  };
}

function seconds(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return Math.min(MAX_COMPLETION_SECONDS, Math.round(v));
}

// ---- Writes -----------------------------------------------------------------

async function logFriction(env: Env, date: string, completion: number | null, skipped: boolean): Promise<void> {
  await env.DB.prepare(`INSERT INTO friction_metrics (flow, completion_seconds, skipped, date) VALUES (?, ?, ?, ?)`)
    .bind(FRICTION_FLOW, completion, skipped ? 1 : 0, date)
    .run();
}

export async function saveReview(env: Env, input: SaveInput, now: Date) {
  const date = await reviewDate(env, now);
  const f = input.fields;
  if (input.voice_note_id !== null) {
    const vn = await env.DB.prepare(`SELECT id FROM voice_notes WHERE id = ? AND context = ?`).bind(input.voice_note_id, VOICE_CONTEXT).first();
    if (!vn) throw new HttpError(400, "bad_request", "unknown voice_note_id");
  }
  const existing = await reviewFor(env, date);
  const values = [f.rose, f.thorn, f.bud, f.biggest_win, f.grateful_for, f.tomorrow_first_step, input.voice_note_id, input.completion_seconds];
  let id: number;
  if (existing) {
    await env.DB.prepare(
      `UPDATE evening_reviews SET rose = ?, thorn = ?, bud = ?, biggest_win = ?, grateful_for = ?, tomorrow_first_step = ?,
         voice_note_id = COALESCE(?, voice_note_id), completion_seconds = ?, skipped = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`,
    ).bind(...values, existing.id).run();
    id = existing.id;
    // A redo replaces the win it saved before, so the Wins Wall has no double.
    if (existing.biggest_win) {
      await env.DB.prepare(`DELETE FROM wins WHERE id = (SELECT id FROM wins WHERE date = ? AND text = ? ORDER BY id DESC LIMIT 1)`)
        .bind(date, existing.biggest_win).run();
    }
  } else {
    const r = await env.DB.prepare(
      `INSERT INTO evening_reviews (date, rose, thorn, bud, biggest_win, grateful_for, tomorrow_first_step, voice_note_id, completion_seconds, skipped)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    ).bind(date, ...values).run();
    id = Number(r.meta.last_row_id);
  }

  let winId: number | null = null;
  if (f.biggest_win) {
    const w = await env.DB.prepare(`INSERT INTO wins (date, text, domain, size) VALUES (?, ?, ?, 'small')`)
      .bind(date, f.biggest_win, input.win_domain).run();
    winId = Number(w.meta.last_row_id);
  }

  // New ideas are parked, not started (section 1B.3). Same idea in the last 3 days is not added twice.
  const cooling = new Date(now.getTime() + IDEA_COOLING_HOURS * 3600_000).toISOString();
  const since = new Date(now.getTime() - IDEA_COOLING_HOURS * 3600_000).toISOString();
  let ideasSaved = 0;
  for (const idea of input.ideas) {
    const dup = await env.DB.prepare(`SELECT id FROM idea_inbox WHERE lower(idea) = lower(?) AND captured_at >= ?`).bind(idea, since).first();
    if (dup) continue;
    await env.DB.prepare(`INSERT INTO idea_inbox (idea, cooling_until) VALUES (?, ?)`).bind(idea, cooling).run();
    ideasSaved++;
  }

  let topThreeSaved = false;
  if (input.top_three_done) {
    const t = await topThreeFor(env, date);
    if (t) {
      const done = t.items.map((_, i) => input.top_three_done![i] === true);
      await env.DB.prepare(`UPDATE checkins SET done = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
        .bind(JSON.stringify(done), t.checkin_id).run();
      topThreeSaved = true;
    }
  }

  await logFriction(env, date, input.completion_seconds, false);
  return { ok: true, id, date, win_id: winId, ideas_saved: ideasSaved, top_three_saved: topThreeSaved, tomorrow_first_step: f.tomorrow_first_step };
}

/** "Rough day, skip." One tap, logged as data. If tonight is already done, nothing changes. */
export async function skipReview(env: Env, body: unknown, now: Date) {
  const date = await reviewDate(env, now);
  const completion = seconds((body as Record<string, unknown> | null)?.completion_seconds);
  const existing = await reviewFor(env, date);
  if (existing) return { ok: true, date, already: true };
  await env.DB.prepare(`INSERT INTO evening_reviews (date, skipped, completion_seconds) VALUES (?, 1, ?)`).bind(date, completion).run();
  await logFriction(env, date, completion, true);
  return { ok: true, date, already: false };
}

// ---- Voice ------------------------------------------------------------------

async function encryptBytes(key: CryptoKey, bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export interface Transcription {
  text: string;
  /** Audio length Whisper reported, or an estimate from the upload size. */
  audioSeconds: number;
  /** Estimated Workers AI cost in USD. Goes to run_log.cost_usd, so it counts toward the monthly budget. */
  costUsd: number;
}

/** Audio length estimate from the upload size, for when Whisper reports none (or the call fails). */
export function estimateAudioSeconds(byteLength: number): number {
  return byteLength / WHISPER_FALLBACK_BYTES_PER_SECOND;
}

export async function transcribe(env: Env, bytes: Uint8Array<ArrayBuffer>): Promise<Transcription> {
  const out = (await env.AI!.run(WHISPER_MODEL, { audio: toBase64(bytes), task: "transcribe", language: "en", vad_filter: true })) as {
    text?: unknown;
    transcription_info?: { duration?: unknown };
  };
  const reported = out?.transcription_info?.duration;
  const audioSeconds = typeof reported === "number" && Number.isFinite(reported) && reported > 0 ? reported : estimateAudioSeconds(bytes.length);
  return { text: typeof out?.text === "string" ? out.text.trim() : "", audioSeconds, costUsd: whisperCost(audioSeconds) };
}

/** run_log fields for a failed Whisper call: the size estimate, so a billed failure still counts. */
export function whisperErrorCost(byteLength: number): number {
  return whisperCost(estimateAudioSeconds(byteLength));
}

export async function handleVoice(request: Request, env: Env, deps: EveningDeps, now: Date): Promise<Response> {
  if (!voiceReady(env)) return json({ error: "voice_not_configured" }, 503);
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!type.startsWith("audio/") && !type.startsWith("video/")) return json({ error: "audio_required" }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0) return json({ error: "empty_audio" }, 400);
  if (bytes.length > MAX_AUDIO_BYTES) return json({ error: "audio_too_large" }, 413);

  const startedAt = now.toISOString();
  let transcript: string;
  try {
    const t = await transcribe(env, bytes);
    transcript = t.text.slice(0, MAX_NOTE_CHARS);
    await writeRunLog(env.DB, { job: "whisper_evening", model: WHISPER_MODEL, status: "ok", costUsd: t.costUsd, startedAt });
  } catch (e) {
    await writeRunLog(env.DB, { job: "whisper_evening", model: WHISPER_MODEL, status: "error", error: String(e), costUsd: whisperErrorCost(bytes.length), startedAt });
    return json({ error: "transcribe_failed" }, 502);
  }
  if (!transcript) return json({ error: "no_speech" }, 422);

  const parsed = await parseEvening(transcript, modelFor(env, deps));
  if (parsed.crisis) {
    // Nothing from this note is stored: no audio, no transcript, no fields.
    await logCrisis(env, now);
    return json({ crisis: true });
  }

  const key = await importKey(env.ENCRYPTION_KEY);
  const date = await reviewDate(env, now);
  let r2Key = "";
  if (env.AUDIO) {
    r2Key = `voice/evening/${date}/${crypto.randomUUID()}.bin`;
    await env.AUDIO.put(r2Key, await encryptBytes(key, bytes), {
      customMetadata: { enc: "aes-256-gcm-v1", mime: type, context: VOICE_CONTEXT },
    });
  }
  const r = await env.DB.prepare(`INSERT INTO voice_notes (r2_key, transcript_enc, parsed_json_enc, context) VALUES (?, ?, ?, ?)`)
    .bind(r2Key, await encryptField(key, transcript), await encryptField(key, JSON.stringify(parsed)), VOICE_CONTEXT)
    .run();
  return json({ voice_note_id: Number(r.meta.last_row_id), transcript, audio_saved: !!env.AUDIO, ...publicParse(parsed) });
}

function modelFor(env: Env, deps: EveningDeps): ModelClient | null {
  return deps.model === undefined ? haikuClient(env) : deps.model;
}

function publicParse(p: EveningParse) {
  return { crisis: false, fields: p.fields, ideas: p.ideas, win_domain: p.win_domain, source: p.source };
}

// ---- Wins Wall --------------------------------------------------------------

export async function winsWall(env: Env, domain: string | null) {
  const filter = isWinDomain(domain) ? domain : null;
  const { results } = await env.DB.prepare(
    `SELECT id, date, text, domain, size FROM wins ${filter ? "WHERE domain = ?" : ""} ORDER BY date DESC, id DESC LIMIT 300`,
  ).bind(...(filter ? [filter] : [])).all();
  const counts = await env.DB.prepare(`SELECT domain, COUNT(*) AS n FROM wins GROUP BY domain`).all<{ domain: string | null; n: number }>();
  const by: Record<string, number> = {};
  let total = 0;
  for (const c of counts.results) {
    total += c.n;
    if (c.domain) by[c.domain] = c.n;
  }
  return { wins: results, domain: filter, total, by_domain: by };
}

// ---- Router -----------------------------------------------------------------

async function readJson(request: Request): Promise<unknown> {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) throw new HttpError(415, "json_required");
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

/** Routes under /api/evening and /api/wins. Returns null for other paths. Access is checked by the caller. */
export async function handleEvening(request: Request, env: Env, url: URL, deps: EveningDeps = {}): Promise<Response | null> {
  const p = url.pathname;
  if (p !== "/api/wins" && p !== "/api/evening" && !p.startsWith("/api/evening/")) return null;
  const now = (deps.now ?? (() => new Date()))();
  try {
    if (p === "/api/wins") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      return json(await winsWall(env, url.searchParams.get("domain")));
    }
    if (p === "/api/evening") {
      if (request.method === "GET") return json(await eveningState(env, now));
      if (request.method === "POST") return json(await saveReview(env, validateSave(await readJson(request)), now), 201);
      return json({ error: "method_not_allowed" }, 405);
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    if (p === "/api/evening/voice") return await handleVoice(request, env, deps, now);
    if (p === "/api/evening/parse") {
      const b = (await readJson(request)) as Record<string, unknown> | null;
      const text = typeof b?.text === "string" ? b.text.slice(0, MAX_NOTE_CHARS) : "";
      if (!text.trim()) return json({ error: "bad_request", reason: "text is required" }, 400);
      const parsed = await parseEvening(text, modelFor(env, deps));
      if (parsed.crisis) {
        await logCrisis(env, now);
        return json({ crisis: true });
      }
      return json(publicParse(parsed));
    }
    if (p === "/api/evening/threads") return json(await saveThreadLines(env, await readJson(request), now));
    if (p === "/api/evening/skip") return json(await skipReview(env, await readJson(request).catch(() => ({})), now));
    return json({ error: "not_found" }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, reason: e.message }, e.status);
    throw e;
  }
}
