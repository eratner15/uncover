// Your Map v1 API (BUILD_LOOP.md M1 item 3, MASTER_PROMPT.md section 7 Chapter 7 and 8.3).
//
//   GET  /api/map             constellation, ranked active 7, counts and the current synthesis
//   POST /api/map/synthesize  one Opus synthesis (job map_synthesis, max effort, coach and safety rules first):
//                             top 3 patterns, 3 costliest stalls, first experiment. Every inferred line says "I think".
//
// Until the deeper read exists, or when the model is off or over budget, the map shows a plain synthesis
// built from his own answers (src/shared/map.ts). Nothing is sent to anyone.
import { callClaude } from "./llm";
import { logCrisis, CRISIS_MESSAGE } from "./crisis";
import { activeSeven, counts, layout, parseSynthesis, simpleSynthesis, starState, type MapThread, type Synthesis } from "./shared/map";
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
}

async function threads(env: Env): Promise<Row[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, domain, status, sweep_rating, rescued, rank_position, next_step, why_it_matters, definition_of_done,
            stall_reason, last_heard, description, lives_in, deep_answers, deep_status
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

export async function getMap(env: Env, now: Date): Promise<Record<string, unknown>> {
  const all = await threads(env);
  const saved = await latest(env);
  const plain = simpleSynthesis(all);
  const seven = activeSeven(all).map((t) => ({
    id: t.id,
    name: t.name,
    domain: t.domain,
    state: starState(t),
    rank: t.rank_position,
    next_step: t.next_step,
    why: t.why_it_matters,
    blocker: t.stall_reason,
  }));
  return {
    stars: layout(all),
    counts: counts(all),
    total: all.length,
    active_seven: seven,
    synthesis: saved ? { source: saved.source, created_at: saved.created_at, ...saved.synthesis } : plain ? { source: "simple", created_at: null, ...plain } : null,
    can_deepen: readyForDeeperRead(all),
    running: await running(env, now),
  };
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
  if (route === "POST /api/map/synthesize") {
    if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
    return synthesize(env, now, deps);
  }
  const known = ["/api/map", "/api/map/synthesize"];
  return json({ error: known.includes(url.pathname) ? "method_not_allowed" : "not_found" }, known.includes(url.pathname) ? 405 : 404);
}
