// Your Map v1 API (BUILD_LOOP.md M1 item 3, MASTER_PROMPT.md section 7 Chapter 7 and 8.3).
//
//   GET  /api/map             constellation, ranked active 7, counts and the current synthesis
//   POST /api/map/seven       { action: accept } | { action: swap, out_id, in_id } | { action: remove | add, thread_id }
//   POST /api/map/thread      { action: park | kill, thread_id } | { action: absorb, thread_id, into_id }
//                             Living map (M10 item 3). The phone asks for one confirm tap first. Each returns { ok, map }.
//   POST /api/map/synthesize  one Opus synthesis (job map_synthesis, max effort, coach and safety rules first):
//                             top 3 patterns, 3 costliest stalls, first experiment. Every inferred line says "I think".
//
// Until the deeper read exists, or when the model is off or over budget, the map shows a plain synthesis
// built from his own answers (src/shared/map.ts). Nothing is sent to anyone.
import { callClaude } from "./llm";
import { logCrisis, CRISIS_MESSAGE } from "./crisis";
import {
  applySevenChange, canBeInSeven, chosenSeven, counts, layout, otherThreads, parseSevenChange, parseSynthesis, simpleSynthesis, starLife, starState, toYou,
  type MapThread, type Synthesis,
} from "./shared/map";
import { northStars } from "./northstar";
import { brainProfile } from "./brain";
import { brainLines } from "./shared/brain";
import { bringBackStatements, parkOrKillStatements, PARK_DAYS_THREAD } from "./threadStatus";
import { accept as acceptMerge, BuildError } from "./build";
import type { Env } from "./env";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export interface MapDeps {
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/** A run older than this is treated as lost (closed tab, Worker restart), so a new one may start. */
export const RUNNING_STALE_MS = 10 * 60 * 1000;

interface Row extends MapThread {
  description: string | null;
  lives_in: string | null;
  deep_answers: string | null;
  deep_status: string | null;
  merged_into: number | null;
  decision_due_at: string | null;
  last_activity_at: string | null;
  updated_at: string | null;
}

async function threads(env: Env): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, status, sweep_rating, rescued, rank_position, next_step, why_it_matters, definition_of_done,
            stall_reason, last_heard, description, lives_in, deep_answers, deep_status,
            merged_into, decision_due_at, last_activity_at, updated_at
     FROM threads WHERE domain != 'Self' ORDER BY id`,
  ).all<Row>();
  return results;
}

interface Saved {
  id: number;
  source: "opus" | "simple";
  synthesis: Synthesis;
  created_at: string;
}

async function latest(env: Env): Promise<Saved | null> {
  const r = await env.DB.prepare(`SELECT id, source, body, created_at FROM map_syntheses WHERE status = 'done' AND body IS NOT NULL ORDER BY id DESC LIMIT 1`).first<{
    id: number;
    source: "opus" | "simple";
    body: string;
    created_at: string;
  }>();
  if (!r) return null;
  try {
    return { id: r.id, source: r.source, synthesis: JSON.parse(r.body) as Synthesis, created_at: r.created_at };
  } catch {
    return null;
  }
}

async function running(env: Env, now: Date): Promise<boolean> {
  const r = await env.DB.prepare(`SELECT created_at FROM map_syntheses WHERE status = 'running' ORDER BY id DESC LIMIT 1`).first<{ created_at: string }>();
  return !!r && now.getTime() - Date.parse(r.created_at) < RUNNING_STALE_MS;
}

/** True once there is enough to read: the tournament ranked something, or at least one thread went deep. */
const readyForDeeperRead = (all: Row[]) => all.some((t) => t.rank_position !== null || t.deep_status === "done");

interface SavedSeven { ids: number[]; accepted_at: string | null }

async function savedSeven(env: Env): Promise<SavedSeven | null> {
  const r = await env.DB.prepare(`SELECT thread_ids, accepted_at FROM map_seven ORDER BY id DESC LIMIT 1`).first<{ thread_ids: string; accepted_at: string | null }>();
  if (!r) return null;
  try {
    const ids = JSON.parse(r.thread_ids) as unknown;
    return Array.isArray(ids) ? { ids: ids.filter((x): x is number => Number.isInteger(x)), accepted_at: r.accepted_at } : null;
  } catch {
    return null;
  }
}

export async function getMap(env: Env, now: Date): Promise<Record<string, unknown>> {
  const all = await threads(env);
  const [saved, saved7, stars, brain] = await Promise.all([
    latest(env),
    savedSeven(env),
    northStars(env),
    brainProfile(env).then(brainLines).catch(() => [] as string[]),
  ]);
  const plain = simpleSynthesis(all);
  const sevenRows = chosenSeven(all, saved7?.ids ?? null);
  const sevenIds = sevenRows.map((t) => t.id);
  const seven = sevenRows.map((t) => ({
    id: t.id,
    name: t.name,
    domain: t.domain,
    state: starState(t),
    rank: t.rank_position,
    next_step: t.next_step,
    why: t.why_it_matters,
    blocker: t.stall_reason,
  }));
  const byId = new Map(all.map((t) => [t.id, t]));
  const inSeven = new Set(sevenIds);
  return {
    stars: layout(all).map((s) => ({ ...s, label: inSeven.has(s.id), ...starLife(byId.get(s.id)!, now) })),
    counts: counts(all),
    total: all.length,
    active_seven: seven,
    seven_status: saved7?.accepted_at ? "accepted" : saved7 ? "changed" : "recommended",
    others: otherThreads(all, sevenIds).map((t) => ({
      id: t.id,
      name: t.name,
      domain: t.domain,
      state: starState(t),
      due: starState(t) === "parked" ? t.decision_due_at : null,
      can_join: canBeInSeven(t) || ["parked", "unsure", "unswept"].includes(starState(t)),
    })),
    north_stars: stars,
    brain_lines: brain.map(toYou),
    synthesis: saved ? { source: saved.source, created_at: saved.created_at, ...saved.synthesis } : plain ? { source: "simple", created_at: null, ...plain } : null,
    can_deepen: readyForDeeperRead(all),
    running: await running(env, now),
  };
}

export class MapError extends Error {}

/** Accept, swap, remove or add in the active 7. A parked or unsure thread that joins becomes active again. */
export async function changeSeven(env: Env, body: Record<string, unknown>, now: Date): Promise<void> {
  const change = parseSevenChange(body);
  if (!change) throw new MapError("That change is not clear. Try again.");
  const all = await threads(env);
  const byId = new Map(all.map((t) => [t.id, t]));
  const saved7 = await savedSeven(env);
  const current = chosenSeven(all, saved7?.ids ?? null).map((t) => t.id);
  const candidate = (id: number) => {
    const t = byId.get(id);
    return !!t && !t.merged_into && starState(t) !== "closed";
  };
  const r = applySevenChange(current, change, candidate);
  if ("error" in r) throw new MapError(r.error);
  const stamp = now.toISOString();
  const acceptedAt = change.action === "accept" ? stamp : saved7?.accepted_at ?? null;
  const stmts = [
    env.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(JSON.stringify(r.ids), change.action, acceptedAt, stamp, stamp),
  ];
  const joining = change.action === "swap" ? change.in_id : change.action === "add" ? change.thread_id : null;
  if (joining !== null && !canBeInSeven(byId.get(joining)!)) {
    stmts.push(...bringBackStatements(env, joining, now, "map", "Back in the active 7 from Your Map."));
  }
  if (change.action !== "accept") {
    const touched = change.action === "swap" ? [change.out_id, change.in_id] : [change.thread_id];
    for (const id of touched) {
      const inNow = r.ids.includes(id);
      stmts.push(env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'map', ?, ?)`)
        .bind(id, inNow ? "Moved into the active 7 on Your Map." : "Moved out of the active 7 on Your Map.", stamp));
    }
  }
  await env.DB.batch(stmts);
}

/** Park, kill or absorb one thread. Absorb reuses the thread merge (src/build.ts), so it can be undone there. */
export async function decideThread(env: Env, body: Record<string, unknown>, now: Date): Promise<Response | null> {
  const id = body.thread_id;
  if (!Number.isInteger(id)) throw new MapError("Pick a thread.");
  const all = await threads(env);
  const t = all.find((x) => x.id === id);
  if (!t || t.merged_into || starState(t) === "closed") throw new MapError("That thread is closed or gone.");
  if (body.action === "park" || body.action === "kill") {
    if (body.action === "park" && t.status === "parked") throw new MapError("That thread is parked already.");
    await env.DB.batch(parkOrKillStatements(env, t.id, body.action, now, "map",
      body.action === "park" ? `Parked from Your Map. It comes back in ${PARK_DAYS_THREAD} days.` : "Killed from Your Map. Closing a thread is a win."));
    return null;
  }
  if (body.action === "absorb") {
    const into = all.find((x) => x.id === body.into_id);
    if (!into || into.id === t.id || into.merged_into || starState(into) === "closed") throw new MapError("Pick an open thread to absorb it into.");
    const ins = await env.DB.prepare(`INSERT INTO thread_merges (name, parent_id, member_ids, why, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'plain', ?, ?)`)
      .bind(into.name, into.id, JSON.stringify([into.id, t.id]), "Absorbed on Your Map.", now.toISOString(), now.toISOString()).run();
    try {
      const r = await acceptMerge(env, Number(ins.meta.last_row_id), { keep: into.id }, now);
      const out = (await r.json()) as { ok?: boolean; crisis?: unknown };
      if (out.crisis) return json(out);
    } catch (e) {
      await env.DB.prepare(`UPDATE thread_merges SET status = 'dismissed', updated_at = ? WHERE id = ? AND status = 'suggested'`).bind(now.toISOString(), Number(ins.meta.last_row_id)).run();
      if (e instanceof BuildError) throw new MapError(e.message.charAt(0).toUpperCase() + e.message.slice(1) + ".");
      throw e;
    }
    return null;
  }
  throw new MapError("Pick park, kill or absorb.");
}

/** Job instructions. The coach rules and safety rules come first (llm.ts, map_synthesis is a coaching job). */
export const MAP_JOB = `Job: Your Map (First Uncover, Chapter 7).
Read everything Evan told Uncover in First Uncover (below). Write his map synthesis.
Reply with JSON only, no prose, in this shape:
{"crisis": false,
 "patterns": [{"text": "I think ...", "evidence": "..."}],
 "stalls": [{"thread": "<exact thread name>", "reason": "I think ..."}],
 "experiment": {"text": "I think ...", "measure": "..."}}
Rules:
- patterns: exactly 3. His top 3 patterns in how he starts, stalls, finishes and lets go of work. Evidence cites his own answers: thread names, blockers, reasons, notes.
- stalls: exactly 3. The 3 stalled threads that cost him the most. Use exact thread names from the data. Reason says what the stall costs and why it stalls.
- experiment: one only. One small behavior for 7 days, with one measure he can count.
- Every pattern text, stall reason and the experiment text starts with "I think". These are guesses until he confirms them.
- Simplified Technical English. Short sentences. Active voice. No em dashes. Each text 40 words or fewer.
- Be honest. Name avoidance directly, with warmth. No flattery. Never diagnose.
- Nothing is ever sent to another person. Drafts only.
- If any note suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

function deepNotes(t: Row): string[] {
  try {
    const a = JSON.parse(t.deep_answers ?? "{}") as Record<string, unknown>;
    return Object.entries(a).map(([k, v]) => `${k}: ${String(v).slice(0, 400)}`);
  } catch {
    return [];
  }
}

/** Everything the synthesis reads, as plain text. */
export async function mapContext(env: Env, all: Row[]): Promise<string> {
  const lines = all.map((t) =>
    [
      `- ${t.name} (${t.domain}). Sweep: ${t.sweep_rating ?? "not swept"}. Status: ${t.status}.${t.rank_position ? ` Rank: ${t.rank_position}.` : ""}`,
      t.description ? `  What it is: ${t.description}` : null,
      t.last_heard ? `  Last heard: ${t.last_heard}` : null,
      ...deepNotes(t).map((n) => `  ${n}`),
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const { results: beliefs } = await env.DB.prepare(
    `SELECT statement, status, evidence FROM beliefs WHERE status IN ('confirmed','corrected') ORDER BY id`,
  ).all<{ statement: string; status: string; evidence: string }>();
  const beliefLines = beliefs.map((b) => {
    let correction = "";
    try {
      const ev = JSON.parse(b.evidence) as Array<{ correction?: string }>;
      correction = ev.map((e) => e.correction).filter(Boolean).pop() ?? "";
    } catch {
      /* ignore */
    }
    return `- ${b.statement} (${b.status}${correction ? `: "${correction.slice(0, 300)}"` : ""})`;
  });
  const { results: notes } = await env.DB.prepare(
    `SELECT t.name, e.summary FROM thread_events e JOIN threads t ON t.id = e.thread_id WHERE e.source = 'first_uncover' ORDER BY e.id DESC LIMIT 40`,
  ).all<{ name: string; summary: string }>();
  const c = counts(all);
  return [
    `## Counts\nactive ${c.active}, stalled ${c.stalled}, parked ${c.parked}, closed ${c.closed}, not sure ${c.unsure}, not swept ${c.unswept}`,
    `## Threads\n${lines.join("\n")}`,
    `## What he confirmed or corrected about himself\n${beliefLines.join("\n") || "(none yet)"}`,
    `## His notes\n${notes.map((n) => `- ${n.name}: ${n.summary.slice(0, 400)}`).join("\n") || "(none yet)"}`,
  ].join("\n\n");
}

export async function synthesize(env: Env, now: Date, deps: MapDeps = {}): Promise<Response> {
  const all = await threads(env);
  if (!readyForDeeperRead(all)) return json({ error: "not_ready", reason: "Rank your threads first." }, 409);
  if (await running(env, now)) return json({ error: "busy", reason: "Your map is being written." }, 409);
  const ins = await env.DB.prepare(`INSERT INTO map_syntheses (status, source, created_at, updated_at) VALUES ('running', 'opus', ?, ?)`)
    .bind(now.toISOString(), now.toISOString())
    .run();
  const id = ins.meta.last_row_id as number;
  const finish = (status: "done" | "failed", body: Synthesis | null, error: string | null, source: "opus" | "simple" = "opus") =>
    env.DB.prepare(`UPDATE map_syntheses SET status = ?, source = ?, body = ?, error = ?, updated_at = ? WHERE id = ?`)
      .bind(status, source, body ? JSON.stringify(body) : null, error, new Date().toISOString(), id)
      .run();

  let text: string;
  try {
    const r = await callClaude(env, {
      job: "map_synthesis",
      system: MAP_JOB,
      cachedContext: await mapContext(env, all),
      messages: [{ role: "user", content: "Write my map." }],
      fetchImpl: deps.fetchImpl,
      now: deps.now,
    });
    text = r.text;
  } catch (e) {
    // No key, budget stop or API error: keep the plain map and say so.
    await finish("failed", null, String((e as Error).message ?? e).slice(0, 300));
    return json({ ok: false, reason: "The deeper read is not available now. Your map still shows what you told me.", map: await getMap(env, new Date()) });
  }
  const parsed = parseSynthesis(text, all);
  if (parsed?.crisis) {
    await finish("failed", null, "crisis protocol triggered");
    await logCrisis(env);
    return json({ crisis: true, ...CRISIS_MESSAGE });
  }
  if (!parsed) {
    await finish("failed", null, "reply did not fit the map contract");
    return json({ ok: false, reason: "The deeper read did not come out right. Try again later.", map: await getMap(env, new Date()) });
  }
  await finish("done", parsed.synthesis, null);
  return json({ ok: true, map: await getMap(env, new Date()) });
}

export async function handleMap(request: Request, env: Env, url: URL, deps: MapDeps = {}): Promise<Response | null> {
  if (url.pathname !== "/api/map" && !url.pathname.startsWith("/api/map/")) return null;
  const now = (deps.now ?? (() => new Date()))();
  const route = `${request.method} ${url.pathname}`;
  if (route === "GET /api/map") return json(await getMap(env, now));
  if (route === "POST /api/map/seven" || route === "POST /api/map/thread") {
    if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "That change is not clear. Try again." }, 400);
    try {
      if (route === "POST /api/map/seven") await changeSeven(env, body, now);
      else {
        const special = await decideThread(env, body, now);
        if (special) return special;
      }
    } catch (e) {
      if (e instanceof MapError) return json({ error: "bad_request", reason: e.message }, 400);
      throw e;
    }
    return json({ ok: true, map: await getMap(env, now) });
  }
  if (route === "POST /api/map/synthesize") {
    if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
    return synthesize(env, now, deps);
  }
  const known = ["/api/map", "/api/map/synthesize", "/api/map/seven", "/api/map/thread"];
  return json({ error: known.includes(url.pathname) ? "method_not_allowed" : "not_found" }, known.includes(url.pathname) ? 405 : 404);
}
