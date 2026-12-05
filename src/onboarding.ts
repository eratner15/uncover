// First Uncover (MASTER_PROMPT.md section 7, BUILD_LOOP.md M1 item 2).
// The server derives the current step from saved data, so Evan can leave and resume on any screen.
// Every answer is one POST and is saved at once.
import type { Env } from "./env";
import { nextPair, ranking, type Match } from "./shared/tournament";

export type Step =
  | "arrive"
  | "beliefs"
  | "sweep"
  | "cull"
  | "reveal"
  | "tourney"
  | "ranked"
  | "deep"
  | "seven"
  | "home";

export const SWEEP_RATINGS = ["alive", "stuck", "parked", "dead", "unsure"] as const;
export type SweepRating = (typeof SWEEP_RATINGS)[number];

/** Sweep rating to thread status. Dead threads close only when Evan confirms the cull. */
const STATUS_OF: Record<SweepRating, string> = {
  alive: "active",
  stuck: "stalled",
  parked: "parked",
  dead: "unknown",
  unsure: "unknown",
};

export interface DeepQuestion {
  key: "decide" | "next_step" | "why" | "goal" | "blockers" | "lives_in" | "anything";
  kicker: string;
  q: string;
  hint: string;
  opts: string[];
  /** Option that asks Evan to type or say his own answer. */
  own?: string;
}

export const DEEP_QUESTIONS: DeepQuestion[] = [
  { key: "decide", kicker: "Decide", q: "Do you want to take the next step?", hint: "Honest answer. Not now is fine.", opts: ["Yes", "Not now. Park it.", "No. Let it go."] },
  { key: "next_step", kicker: "Next step", q: "What is the next step?", hint: "My guess is first. Tap it, or say your own.", opts: [], own: "Something else. I will say it." },
  { key: "why", kicker: "Why", q: "Why take it?", hint: "Pick the real reason, not the right one.", opts: ["Revenue", "It moves LCS forward", "I learn from it", "It is fun", "I owe it to someone", "It proves a bigger idea"] },
  { key: "goal", kicker: "Goal", q: "What does done look like?", hint: "One clear finish line.", opts: ["First paying customer", "A V1 people actually use", "A finished thing I am proud of", "Close it out cleanly"] },
  { key: "blockers", kicker: "Blockers", q: "What is in the way?", hint: "Pick the closest one. You can say more.", opts: ["The next step is unclear", "I am waiting on someone", "It got boring after it stopped being new", "I fear it is not good enough", "It is too big", "No time this month"] },
  { key: "lives_in", kicker: "Where it lives", q: "Where does the work live?", hint: "So you can restart in one click. I will build a restart kit.", opts: ["A Claude Code folder on my PC", "A GitHub repo", "A claude.ai chat or artifact", "Not sure. Help me find it."] },
  { key: "anything", kicker: "Anything else", q: "Anything else I should know?", hint: "Feelings, history, people involved. Say it, or skip.", opts: ["That is everything for now"] },
];

const SEVEN = 7;

interface ThreadRow {
  id: number;
  slug: string;
  name: string;
  domain: string;
  status: string;
  description: string | null;
  last_heard: string | null;
  last_noted_at: string | null;
  next_step: string | null;
  sweep_rating: SweepRating | null;
  rescued: number;
  rank_position: number | null;
  deep_answers: string;
  deep_status: string | null;
}

async function chapterState(env: Env, chapter: string): Promise<{ status: string; state: Record<string, unknown> }> {
  const row = await env.DB.prepare(`SELECT status, state FROM onboarding_progress WHERE chapter = ?`).bind(chapter).first<{ status: string; state: string }>();
  return { status: row?.status ?? "not_started", state: row ? (JSON.parse(row.state) as Record<string, unknown>) : {} };
}

async function setChapter(env: Env, chapter: string, status: "in_progress" | "done", patch: Record<string, unknown> = {}): Promise<void> {
  const cur = await chapterState(env, chapter);
  const state = JSON.stringify({ ...cur.state, ...patch });
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO onboarding_progress (chapter, status, state, started_at, completed_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(chapter) DO UPDATE SET
       status = CASE WHEN onboarding_progress.status = 'done' THEN 'done' ELSE excluded.status END,
       state = excluded.state,
       started_at = COALESCE(onboarding_progress.started_at, excluded.started_at),
       completed_at = COALESCE(onboarding_progress.completed_at, excluded.completed_at),
       updated_at = ?`,
  )
    .bind(chapter, status, state, now, status === "done" ? now : null, now)
    .run();
}

async function allThreads(env: Env): Promise<ThreadRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, slug, name, domain, status, description, last_heard, last_noted_at, next_step, sweep_rating, rescued,
            rank_position, deep_answers, deep_status
     FROM threads WHERE domain != 'Self' ORDER BY id`,
  ).all<ThreadRow>();
  return results;
}

const isSurvivor = (t: ThreadRow) =>
  t.sweep_rating === "alive" || t.sweep_rating === "stuck" || t.sweep_rating === "unsure" || (t.sweep_rating === "dead" && t.rescued === 1);

/** Display rating after the cull: a rescued dead thread counts as stuck. */
const shownRating = (t: ThreadRow): SweepRating | null => (t.sweep_rating === "dead" && t.rescued ? "stuck" : t.sweep_rating);

function card(t: ThreadRow) {
  return {
    id: t.id,
    name: t.name,
    domain: t.domain,
    what: t.description ?? "",
    last: t.last_heard ?? "",
    seen: t.last_noted_at ?? "",
    rating: shownRating(t),
  };
}

async function matches(env: Env): Promise<Match[]> {
  const { results } = await env.DB.prepare(`SELECT a_thread_id a, b_thread_id b, winner_thread_id winner FROM rank_matches ORDER BY id`).all<Match>();
  return results;
}

export async function getState(env: Env): Promise<Record<string, unknown>> {
  const threads = await allThreads(env);
  const constellation = threads.map((t) => ({
    id: t.id,
    name: t.name,
    rating: shownRating(t),
    closed: t.sweep_rating === "dead" && !t.rescued && t.status === "killed",
  }));
  const base = { constellation };

  const app = await chapterState(env, "app");
  if (app.state.paused || app.state.finished) return { ...base, step: "home", firstUncoverOpen: !app.state.finished };

  // Chapter 0: Arrive.
  const c0 = await chapterState(env, "0");
  if (c0.status !== "done") return { ...base, step: "arrive" };

  // Chapter 1: What we know. Stated and inferred seed beliefs; unknown gaps feed the interviewer later.
  const c1 = await chapterState(env, "1");
  if (c1.status !== "done") {
    const { results: cards } = await env.DB.prepare(
      `SELECT id, statement, confidence, group_label, status FROM beliefs WHERE confidence IN ('stated','inferred') ORDER BY id`,
    ).all<{ id: number; statement: string; confidence: string; group_label: string | null; status: string }>();
    const idx = cards.findIndex((b) => b.status === "unconfirmed");
    if (idx >= 0) {
      const b = cards[idx]!;
      return {
        ...base,
        step: "beliefs",
        belief: { id: b.id, text: b.statement, tag: b.confidence === "inferred" ? "I think" : "We know", group: b.group_label },
        num: idx + 1,
        total: cards.length,
      };
    }
    await setChapter(env, "1", "done");
  }

  // Chapter 3: Sweep every thread.
  const unswept = threads.findIndex((t) => !t.sweep_rating);
  if (unswept >= 0) {
    // The next card rides along, so the phone can show it the moment Evan taps (docs/experiments.md E3).
    const after = threads.findIndex((t, i) => i > unswept && !t.sweep_rating);
    return { ...base, step: "sweep", thread: card(threads[unswept]!), next: after >= 0 ? card(threads[after]!) : null, num: unswept + 1, total: threads.length };
  }

  // Chapter 3B: Let go.
  const c3b = await chapterState(env, "3B");
  if (c3b.status !== "done") {
    return { ...base, step: "cull", dead: threads.filter((t) => t.sweep_rating === "dead").map((t) => ({ id: t.id, name: t.name, rescued: t.rescued === 1 })) };
  }

  // Constellation reveal, shown once after the cull.
  const c4 = await chapterState(env, "4");
  if (c4.status === "not_started") return { ...base, step: "reveal", counts: counts(threads) };

  // Chapter 4: Rank.
  const entrants = threads.filter(isSurvivor).map((t) => t.id);
  const ms = await matches(env);
  if (c4.status !== "done") {
    const pair = nextPair(entrants, ms);
    if (pair) {
      const byId = new Map(threads.map((t) => [t.id, t]));
      const total = Math.max(Math.min(2 * entrants.length, (entrants.length * (entrants.length - 1)) / 2), 1);
      return { ...base, step: "tourney", a: card(byId.get(pair[0])!), b: card(byId.get(pair[1])!), num: ms.length + 1, total };
    }
    await finishRanking(env, entrants, ms);
  }

  const ranked = (await allThreads(env)).filter((t) => t.rank_position !== null).sort((x, y) => x.rank_position! - y.rank_position!);
  const c4b = await chapterState(env, "4B");
  if (c4b.status === "not_started") {
    return { ...base, step: "ranked", ranking: ranked.map((t) => ({ id: t.id, name: t.name, rating: shownRating(t) })) };
  }

  // Chapter 4B: Go deep, in rank order.
  const doneCount = ranked.filter((t) => t.deep_status === "done").length;
  if (doneCount >= SEVEN && !c4b.state.sevenShown && ranked.length > SEVEN) return { ...base, step: "seven" };
  const cur = ranked.find((t) => t.deep_status !== "done");
  if (!cur) {
    await setChapter(env, "4B", "done");
    await setChapter(env, "app", "in_progress", { finished: true });
    return { ...base, step: "home", firstUncoverOpen: false };
  }
  const answers = JSON.parse(cur.deep_answers) as Record<string, unknown>;
  const qi = DEEP_QUESTIONS.findIndex((q) => !(q.key in answers));
  const q = DEEP_QUESTIONS[qi]!;
  const guess = cur.next_step ? `My guess: ${cur.next_step}.` : null;
  return {
    ...base,
    step: "deep",
    thread: { ...card(cur), rank: cur.rank_position },
    question: { key: q.key, kicker: q.kicker, q: q.q, hint: q.hint, opts: q.key === "next_step" ? [guess, q.own].filter(Boolean) : q.opts, own: q.own ?? null },
    qNum: qi + 1,
    qTotal: DEEP_QUESTIONS.length,
  };
}

function counts(threads: ThreadRow[]) {
  const c: Record<string, number> = { alive: 0, stuck: 0, parked: 0, unsure: 0, closed: 0 };
  for (const t of threads) {
    const r = shownRating(t);
    if (t.sweep_rating === "dead" && !t.rescued) c.closed!++;
    else if (r && r in c) c[r]!++;
  }
  return c;
}

async function finishRanking(env: Env, entrants: number[], ms: Match[]): Promise<void> {
  const order = ranking(entrants, ms);
  const stmts = order.map((id, i) => env.DB.prepare(`UPDATE threads SET rank_position = ?, updated_at = ? WHERE id = ?`).bind(i + 1, new Date().toISOString(), id));
  if (stmts.length) await env.DB.batch(stmts);
  await setChapter(env, "4", "done", { matches: ms.length });
}

export class BadRequest extends Error {}

const now = () => new Date().toISOString();

/** Which steps accept each action. Anything else is a stale tap or an out-of-order call. */
const STEPS_FOR: Record<string, string[]> = {
  arrive: ["arrive"],
  belief: ["beliefs"],
  sweep: ["sweep"],
  rescue: ["cull"],
  cull: ["cull"],
  reveal_seen: ["reveal"],
  match: ["tourney"],
  start_deep: ["ranked"],
  deep: ["deep"],
  seven_seen: ["seven"],
  stop_after_seven: ["seven"],
  pause: ["arrive", "beliefs", "sweep", "cull", "reveal", "tourney", "ranked", "deep", "seven"],
  resume: ["home"],
};

/**
 * True when the answer is for the screen the server shows now: the right step, and the same card,
 * thread or question. A double tap sends a second answer for a card that has already moved on;
 * that answer is dropped, so it can never answer the next card.
 */
function isCurrent(s: Record<string, any>, action: string, body: Record<string, unknown>): boolean {
  if (!STEPS_FOR[action]!.includes(s.step)) return false;
  if (action === "resume") return s.firstUncoverOpen === true;
  if (action === "belief") return Number(body.id) === s.belief?.id;
  if (action === "sweep") return Number(body.id) === s.thread?.id;
  if (action === "deep") return Number(body.id) === s.thread?.id && body.key === s.question?.key;
  return true;
}

const BELIEF_ANSWERS = ["yes", "not_quite", "no"];
const posInt = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0;

/** Rejects malformed input with 400 before the step check, so bad calls never look like stale taps. */
async function validate(env: Env, action: string, body: Record<string, unknown>): Promise<void> {
  const exists = async (table: "beliefs" | "threads", id: unknown) => {
    if (!posInt(id)) throw new BadRequest(`bad ${table} id`);
    if (!(await env.DB.prepare(`SELECT 1 AS x FROM ${table} WHERE id = ?`).bind(id).first())) throw new BadRequest(`unknown ${table} id`);
  };
  switch (action) {
    case "belief":
      if (!BELIEF_ANSWERS.includes(String(body.answer))) throw new BadRequest("bad belief answer");
      return exists("beliefs", body.id);
    case "sweep":
      if (!SWEEP_RATINGS.includes(String(body.rating) as SweepRating)) throw new BadRequest("bad sweep rating");
      return exists("threads", body.id);
    case "rescue":
      return exists("threads", body.id);
    case "deep":
      if (!DEEP_QUESTIONS.some((q) => q.key === body.key)) throw new BadRequest("bad deep question");
      return exists("threads", body.id);
    case "match":
      if (!posInt(body.a) || !posInt(body.b)) throw new BadRequest("bad match");
      if (body.tooClose !== true && body.winner !== body.a && body.winner !== body.b) throw new BadRequest("bad match winner");
      return;
  }
}

/** Applies one answer. Returns nothing; the client then reloads the state. */
export async function act(env: Env, body: Record<string, unknown>): Promise<void> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BadRequest("body must be a JSON object");
  const action = String(body.action ?? "");
  if (!(action in STEPS_FOR)) throw new BadRequest(`unknown action: ${action}`);
  await validate(env, action, body);
  if (!isCurrent(await getState(env), action, body)) return; // stale or out of step: no change
  switch (action) {
    case "arrive":
      await setChapter(env, "0", "done");
      await setChapter(env, "1", "in_progress");
      return;

    case "belief": {
      const id = Number(body.id);
      const answer = String(body.answer);
      const status = answer === "yes" ? "confirmed" : answer === "not_quite" ? "corrected" : answer === "no" ? "rejected" : null;
      if (!status || !Number.isInteger(id)) throw new BadRequest("bad belief answer");
      const correction = typeof body.text === "string" ? body.text.trim().slice(0, 2000) : "";
      const row = await env.DB.prepare(`SELECT evidence FROM beliefs WHERE id = ?`).bind(id).first<{ evidence: string }>();
      if (!row) throw new BadRequest("unknown belief");
      const evidence = JSON.parse(row.evidence) as unknown[];
      evidence.push(correction ? { source: "first_uncover", answer, correction, at: now() } : { source: "first_uncover", answer, at: now() });
      await env.DB.prepare(`UPDATE beliefs SET status = ?, evidence = ?, last_confirmed_at = ?, updated_at = ? WHERE id = ?`)
        .bind(status, JSON.stringify(evidence), status === "confirmed" ? now() : null, now(), id)
        .run();
      return;
    }

    case "sweep": {
      const id = Number(body.id);
      const rating = String(body.rating) as SweepRating;
      if (!SWEEP_RATINGS.includes(rating) || !Number.isInteger(id)) throw new BadRequest("bad sweep rating");
      await env.DB.prepare(`UPDATE threads SET sweep_rating = ?, status = ?, last_activity_at = ?, activity_source = 'first_uncover', updated_at = ? WHERE id = ?`)
        .bind(rating, STATUS_OF[rating], now(), now(), id)
        .run();
      await setChapter(env, "3", "in_progress");
      return;
    }

    case "rescue": {
      const id = Number(body.id);
      // An explicit value makes a double tap harmless. Without one, the old toggle still works.
      if (typeof body.rescued === "boolean") {
        await env.DB.prepare(`UPDATE threads SET rescued = ?, updated_at = ? WHERE id = ? AND sweep_rating = 'dead'`).bind(body.rescued ? 1 : 0, now(), id).run();
      } else {
        await env.DB.prepare(`UPDATE threads SET rescued = CASE rescued WHEN 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ? AND sweep_rating = 'dead'`).bind(now(), id).run();
      }
      return;
    }

    case "cull": {
      // Closing is a win: dead threads close with their history kept; rescued ones become stalled.
      await env.DB.batch([
        env.DB.prepare(`UPDATE threads SET status = 'killed', updated_at = ? WHERE sweep_rating = 'dead' AND rescued = 0`).bind(now()),
        env.DB.prepare(`UPDATE threads SET status = 'stalled', updated_at = ? WHERE sweep_rating = 'dead' AND rescued = 1`).bind(now()),
      ]);
      await setChapter(env, "3", "done");
      await setChapter(env, "3B", "done");
      return;
    }

    case "reveal_seen":
      await setChapter(env, "4", "in_progress");
      return;

    case "match": {
      const a = Number(body.a);
      const b = Number(body.b);
      const tooClose = body.tooClose === true;
      const winner = tooClose ? a : Number(body.winner);
      if (!Number.isInteger(a) || !Number.isInteger(b) || (winner !== a && winner !== b)) throw new BadRequest("bad match");
      // Only accept the pair the server would offer now (protects against double taps).
      const threads = await allThreads(env);
      const pair = nextPair(threads.filter(isSurvivor).map((t) => t.id), await matches(env));
      if (!pair || pair[0] !== a || pair[1] !== b) return;
      await env.DB.prepare(`INSERT INTO rank_matches (a_thread_id, b_thread_id, winner_thread_id, too_close) VALUES (?, ?, ?, ?)`).bind(a, b, winner, tooClose ? 1 : 0).run();
      return;
    }

    case "start_deep":
      await setChapter(env, "4B", "in_progress");
      return;

    case "deep": {
      const id = Number(body.id);
      const key = String(body.key);
      const q = DEEP_QUESTIONS.find((x) => x.key === key);
      if (!q || !Number.isInteger(id)) throw new BadRequest("bad deep answer");
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
      const option = typeof body.option === "string" ? body.option : "";
      const t = await env.DB.prepare(`SELECT deep_answers, sweep_rating, next_step FROM threads WHERE id = ?`).bind(id).first<{ deep_answers: string; sweep_rating: string | null; next_step: string | null }>();
      if (!t) throw new BadRequest("unknown thread");
      const answers = JSON.parse(t.deep_answers) as Record<string, unknown>;
      if (key in answers) return; // already saved (double tap)
      if (key === "decide" && !option) {
        // "Say more" on Decide is a note. The decision itself still needs Yes, Park or Let go.
        if (text) await env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'first_uncover', ?, ?)`).bind(id, text, now()).run();
        return;
      }
      const value = text || option;
      answers[key] = value;
      const sets: string[] = ["deep_answers = ?", "deep_status = ?"];
      const vals: unknown[] = [JSON.stringify(answers)];
      let done = Object.keys(answers).length >= DEEP_QUESTIONS.length;

      if (key === "decide") {
        if (option === "Not now. Park it.") {
          sets.push("status = 'parked'");
          done = true;
        } else if (option === "No. Let it go.") {
          sets.push("status = 'killed'");
          done = true;
        } else {
          sets.push(`status = ?`);
          vals.push(t.sweep_rating === "stuck" || t.sweep_rating === "dead" ? "stalled" : "active");
        }
      }
      if (key === "next_step") {
        const step = text || (option.startsWith("My guess: ") ? t.next_step ?? "" : option);
        sets.push("next_step = ?");
        vals.push(step);
      }
      if (key === "why") {
        sets.push("why_it_matters = ?");
        vals.push(value);
      }
      if (key === "goal") {
        sets.push("definition_of_done = ?");
        vals.push(value);
      }
      if (key === "blockers") {
        sets.push("stall_reason = ?");
        vals.push(value);
      }
      if (key === "lives_in") {
        sets.push("lives_in = ?");
        vals.push(value);
      }
      vals.splice(1, 0, done ? "done" : "in_progress");
      sets.push("last_activity_at = ?", "activity_source = 'first_uncover'", "updated_at = ?");
      vals.push(now(), now(), id);
      const stmts = [env.DB.prepare(`UPDATE threads SET ${sets.join(", ")} WHERE id = ?`).bind(...vals)];
      if (key === "anything" && text) {
        stmts.push(env.DB.prepare(`INSERT INTO thread_events (thread_id, source, summary, occurred_at) VALUES (?, 'first_uncover', ?, ?)`).bind(id, text, now()));
      }
      await env.DB.batch(stmts);
      return;
    }

    case "seven_seen":
      await setChapter(env, "4B", "in_progress", { sevenShown: true });
      return;

    case "pause":
      await setChapter(env, "app", "in_progress", { paused: true });
      return;

    case "resume":
      await setChapter(env, "app", "in_progress", { paused: false });
      return;

    case "stop_after_seven":
      await setChapter(env, "4B", "in_progress", { sevenShown: true });
      await setChapter(env, "app", "in_progress", { paused: true });
      return;

    default:
      throw new BadRequest(`unknown action: ${action}`);
  }
}
