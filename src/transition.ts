// Transition coach API and cron (M2 item 2, MASTER_PROMPT.md section 10.3).
//   GET  /api/transitions          next transitions (calendar events today + manual ones), open log
//   POST /api/transitions/new      manual transition: { label, at: "HH:MM", online?, travel? }
//   POST /api/transitions/plan     { key, travel?, online?, skip? }
//   POST /api/transitions/wrap     { key, next_step?, thread_id? }  start the log, save the next step
//   POST /api/transitions/left     { id, breath_used? }             actual time and delta
//   POST /api/transitions/after    { id, tags, fix? }               "What slowed you?"
// Cron (every 5 minutes, with the evening ping): "Wrap up" at leave_by - 20, "Walk out" at leave_by - 5.
import { restUntil } from "./plateau";
import type { Env } from "./env";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { calendarDay, type Fetcher } from "./morning";
import { localNow, validTimeZone } from "./push/schedule";
import { zonedToUtc } from "./shared/ics";
import { activeSubscriptions, sendToAll, vapidFromEnv } from "./push/evening";
import { writeRunLog } from "./runlog";
import {
  cleanTags, DEFAULT_TRAVEL_MINUTES, deltaLine, deltaMinutes, duePush, eventKey, isOnline, LOOKAHEAD_HOURS, TRAVEL_CHOICES, transitionTimes,
} from "./shared/transition";

export class TransitionError extends Error {}
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function timezone(env: Env): Promise<string> {
  const row = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  return row?.value && validTimeZone(row.value) ? row.value : "America/New_York";
}

type Plan = { key: string; kind: "event" | "manual"; label: string | null; start_at: string; travel_minutes: number | null; online: number | null; skip: number; wrap_sent_at: string | null; walk_sent_at: string | null };

export interface Upcoming {
  key: string; kind: "event" | "manual"; title: string; start: string; location: string | null; online: boolean; travel: number; skip: boolean;
  leave_by: string; wrap_at: string; walk_at: string; sent: { wrap: boolean; walk: boolean };
}

/** Calendar events and manual transitions from now to the lookahead, soonest first. */
export async function upcoming(env: Env, now: Date, calFetch?: Fetcher): Promise<{ connected: boolean; items: Upcoming[]; tz: string }> {
  const tz = await timezone(env);
  const day = localNow(now, tz).date;
  const until = now.getTime() + LOOKAHEAD_HOURS * 3600000;
  const [cal, plansRes] = await Promise.all([
    calendarDay(env, day, tz, calFetch).catch(() => ({ connected: false, sources: [], events: [] })),
    env.DB.prepare(`SELECT key, kind, label, start_at, travel_minutes, online, skip, wrap_sent_at, walk_sent_at FROM transition_plans WHERE start_at >= ?`)
      .bind(new Date(now.getTime() - 3 * 3600000).toISOString()).all<Plan>(),
  ]);
  const plans = new Map(plansRes.results.map((p) => [p.key, p]));
  // A switch he already left for is done: no card, no list row, no more pushes.
  const left = new Set((await env.DB.prepare(`SELECT plan_key FROM transitions WHERE actual_at IS NOT NULL AND plan_key IS NOT NULL AND planned_at >= ?`)
    .bind(new Date(now.getTime() - 24 * 3600000).toISOString()).all<{ plan_key: string }>()).results.map((r) => r.plan_key));
  const items: Upcoming[] = [];
  const add = (key: string, kind: "event" | "manual", title: string, start: string, location: string | null, p: Plan | undefined) => {
    if (left.has(key)) return;
    const online = p?.online != null ? p.online === 1 : isOnline(location, title);
    const travel = online ? 0 : p?.travel_minutes ?? DEFAULT_TRAVEL_MINUTES;
    const t = transitionTimes(new Date(start), online, travel);
    items.push({
      key, kind, title, start, location, online, travel, skip: p?.skip === 1,
      leave_by: t.leaveBy.toISOString(), wrap_at: t.wrapAt.toISOString(), walk_at: t.walkAt.toISOString(),
      sent: { wrap: !!p?.wrap_sent_at, walk: !!p?.walk_sent_at },
    });
  };
  for (const e of cal.events) {
    if (e.allDay || !e.busy) continue;
    const s = Date.parse(e.start);
    if (s <= now.getTime() - 10 * 60000 || s > until) continue;
    const key = await eventKey(e.source, e.start, e.title);
    add(key, "event", e.title, e.start, e.location, plans.get(key));
  }
  for (const p of plansRes.results) {
    if (p.kind !== "manual") continue;
    const s = Date.parse(p.start_at);
    if (s <= now.getTime() - 10 * 60000 || s > until) continue;
    add(p.key, "manual", p.label ?? "Next thing", p.start_at, null, p);
  }
  items.sort((a, b) => a.leave_by.localeCompare(b.leave_by));
  return { connected: cal.connected, items, tz };
}

async function upsertPlan(env: Env, u: Pick<Upcoming, "key" | "kind" | "start">, set: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(set);
  await env.DB.prepare(
    `INSERT INTO transition_plans (key, kind, start_at${cols.map((c) => `, ${c}`).join("")}) VALUES (?, ?, ?${cols.map(() => ", ?").join("")})
     ON CONFLICT(key) DO UPDATE SET ${[...cols.map((c) => `${c} = excluded.${c}`), "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')"].join(", ")}`,
  ).bind(u.key, u.kind, u.start, ...cols.map((c) => set[c])).run();
}

const fmtTime = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export function pushPayload(kind: "wrap" | "walk", u: Upcoming, tz: string) {
  const at = fmtTime(u.start, tz);
  const leave = fmtTime(u.leave_by, tz);
  return kind === "wrap"
    ? { title: "Wrap up in 20 minutes", body: `${u.title} at ${at}. ${u.online ? "Join" : "Leave"} by ${leave}. Write your next step now.`, url: `/#transition/${u.key}`, tag: "uncover-transition", kind: "transition" }
    : { title: u.online ? "Time to switch" : "Walk out in 5 minutes", body: `${u.title} at ${at}. One slow breath, then go.`, url: `/#transition/${u.key}/walk`, tag: "uncover-transition", kind: "transition" };
}

/** Cron: sends at most one transition push per run. Never late by more than 10 minutes. */
export async function runTransitionPushes(env: Env, now = new Date(), fetchImpl: typeof fetch = fetch, calFetch?: Fetcher): Promise<string> {
  const v = vapidFromEnv(env);
  if (!v) return "not_configured";
  const off = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'transition_push'`).first<{ value: string }>().catch(() => null);
  if (off?.value === "off") return "off";
  if (await restUntil(env, now)) return "resting";
  if (!(await activeSubscriptions(env.DB)).length) return "no_subscription";
  const { items, tz } = await upcoming(env, now, calFetch);
  for (const u of items) {
    if (u.skip) continue;
    const kind = duePush(now, { leaveBy: new Date(u.leave_by), wrapAt: new Date(u.wrap_at), walkAt: new Date(u.walk_at) }, u.sent);
    if (!kind) continue;
    // Mark first, so a slow send cannot double-send on the next run.
    await upsertPlan(env, u, kind === "wrap" ? { wrap_sent_at: now.toISOString() } : { walk_sent_at: now.toISOString(), ...(u.sent.wrap ? {} : { wrap_sent_at: now.toISOString() }) });
    const r = await sendToAll(env, v, pushPayload(kind, u, tz), 15 * 60, fetchImpl);
    await writeRunLog(env.DB, { job: "transition_push", status: r.sent ? "ok" : "error", error: r.sent ? null : r.errors.join("; ").slice(0, 300), startedAt: now.toISOString() });
    return r.sent ? `sent_${kind}` : "failed";
  }
  return "nothing_due";
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

async function openLog(env: Env, now: Date) {
  return env.DB.prepare(
    `SELECT id, label, planned_at, actual_at, delta_minutes, plan_key FROM transitions
     WHERE friction_tags = '[]' AND fix_next_time IS NULL AND planned_at >= ? ORDER BY id DESC LIMIT 1`,
  ).bind(new Date(now.getTime() - 12 * 3600000).toISOString()).first<{ id: number; label: string; planned_at: string; actual_at: string | null; delta_minutes: number | null; plan_key: string | null }>();
}

export async function handleTransitions(request: Request, env: Env, url: URL, deps: { now?: Date; calFetch?: Fetcher } = {}): Promise<Response | null> {
  if (!url.pathname.startsWith("/api/transitions")) return null;
  const now = deps.now ?? new Date();
  if (request.method === "GET" && url.pathname === "/api/transitions") {
    const [{ connected, items, tz }, open, session] = await Promise.all([
      upcoming(env, now, deps.calFetch),
      openLog(env, now),
      env.DB.prepare(`SELECT s.thread_id, t.name FROM focus_sessions s JOIN threads t ON t.id = s.thread_id WHERE s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1`).first<{ thread_id: number; name: string }>().catch(() => null),
    ]);
    return json({
      connected, timezone: tz, items, travel_choices: TRAVEL_CHOICES,
      open: open ? { ...open, line: open.delta_minutes != null ? deltaLine(open.delta_minutes) : null } : null,
      session: session ? { thread_id: session.thread_id, name: session.name } : null,
    });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  const said = [body.label, body.next_step, body.fix].filter((v): v is string => typeof v === "string").join(" ");
  if (said && suggestsCrisis(said)) {
    await logCrisis(env);
    return json({ crisis: CRISIS_MESSAGE });
  }
  try {
    const find = async (key: unknown) => {
      if (typeof key !== "string" || !/^(e[0-9a-f]{16}|m\d{1,12})$/.test(key)) throw new TransitionError("bad key");
      const u = (await upcoming(env, now, deps.calFetch)).items.find((i) => i.key === key);
      if (!u) throw new TransitionError("unknown or past transition");
      return u;
    };
    switch (url.pathname) {
      case "/api/transitions/new": {
        const label = str(body.label, 80);
        if (!label) throw new TransitionError("label is required");
        const m = typeof body.at === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(body.at) : null;
        if (!m) throw new TransitionError("at must be HH:MM");
        const tz = await timezone(env);
        const day = localNow(now, tz).date;
        let start = zonedToUtc(day, `${m[1]}:${m[2]}:00`, tz);
        if (start.getTime() < now.getTime() - 10 * 60000) start = new Date(start.getTime() + 86400000); // "8:00" late at night means tomorrow
        const online = body.online === true;
        const travel = Number.isInteger(body.travel) ? Math.max(0, Math.min(240, body.travel as number)) : null;
        const r = await env.DB.prepare(`INSERT INTO transition_plans (key, kind, label, start_at, online, travel_minutes) VALUES ('tmp', 'manual', ?, ?, ?, ?)`)
          .bind(label, start.toISOString(), online ? 1 : 0, travel).run();
        const key = `m${r.meta.last_row_id}`;
        await env.DB.prepare(`UPDATE transition_plans SET key = ? WHERE key = 'tmp'`).bind(key).run();
        return json({ key }, 201);
      }
      case "/api/transitions/plan": {
        const u = await find(body.key);
        const set: Record<string, unknown> = {};
        if (body.travel !== undefined) {
          if (!TRAVEL_CHOICES.includes(body.travel as never)) throw new TransitionError("bad travel");
          set.travel_minutes = body.travel;
          set.online = body.travel === 0 ? 1 : 0;
        }
        if (typeof body.online === "boolean") set.online = body.online ? 1 : 0;
        if (typeof body.skip === "boolean") set.skip = body.skip ? 1 : 0;
        if (!Object.keys(set).length) throw new TransitionError("nothing to change");
        await upsertPlan(env, u, set);
        return json({ ok: true });
      }
      case "/api/transitions/wrap": {
        const u = await find(body.key);
        const next = str(body.next_step, 300);
        const threadId = Number.isInteger(body.thread_id) ? (body.thread_id as number) : null;
        if (threadId && !(await env.DB.prepare(`SELECT id FROM threads WHERE id = ?`).bind(threadId).first())) throw new TransitionError("unknown thread");
        // The log never stores a calendar title, only "Calendar event" or his own manual label.
        const ins = await env.DB.prepare(`INSERT INTO transitions (label, planned_at, plan_key, thread_id) VALUES (?, ?, ?, ?)`)
          .bind(u.kind === "manual" ? u.title : "Calendar event", u.leave_by, u.key, threadId).run();
        if (next && threadId) {
          await env.DB.batch([
            env.DB.prepare(`UPDATE threads SET next_step = ?, last_activity_at = ?, updated_at = ? WHERE id = ?`).bind(next, now.toISOString(), now.toISOString(), threadId),
            env.DB.prepare(`UPDATE focus_sessions SET ended_at = ?, outcome = 'switched', next_step = ?, updated_at = ? WHERE thread_id = ? AND ended_at IS NULL`)
              .bind(now.toISOString(), next, now.toISOString(), threadId),
          ]);
        }
        return json({ id: Number(ins.meta.last_row_id), saved_step: !!(next && threadId) }, 201);
      }
      case "/api/transitions/left": {
        const id = Number(body.id);
        const row = await env.DB.prepare(`SELECT planned_at FROM transitions WHERE id = ?`).bind(Number.isInteger(id) ? id : -1).first<{ planned_at: string }>();
        if (!row) throw new TransitionError("unknown transition");
        const delta = deltaMinutes(new Date(row.planned_at), now);
        await env.DB.prepare(`UPDATE transitions SET actual_at = ?, delta_minutes = ?, breath_used = ?, updated_at = ? WHERE id = ?`)
          .bind(now.toISOString(), delta, body.breath_used === true ? 1 : 0, now.toISOString(), id).run();
        return json({ delta, line: deltaLine(delta) });
      }
      case "/api/transitions/after": {
        const id = Number(body.id);
        const tags = cleanTags(body.tags);
        const fix = str(body.fix, 300) || null;
        if (!tags.length && !fix) throw new TransitionError("pick a tag or write a fix");
        const r = await env.DB.prepare(`UPDATE transitions SET friction_tags = ?, fix_next_time = ?, updated_at = ? WHERE id = ?`)
          .bind(JSON.stringify(tags), fix, now.toISOString(), Number.isInteger(id) ? id : -1).run();
        if (!r.meta.changes) throw new TransitionError("unknown transition");
        return json({ ok: true });
      }
      default:
        return json({ error: "not_found" }, 404);
    }
  } catch (e) {
    if (e instanceof TransitionError) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
}
