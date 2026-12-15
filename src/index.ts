// Uncover API Worker. Phase 1: health, read-only data endpoints, daily repo sync + match cron.
import { checkPassword, clearCookie, isSignedIn, loginPage, makeSession, safeNext, sessionCookie } from "./auth";
import { budgetCap } from "./llm";
import { monthToDateCost, runCronJob, writeRunLog } from "./runlog";
import { costSummary } from "./cost";
import { CRON_JOBS, REQUEST_ERROR_JOB, summarizeJobs, type ErrorCountRow, type LastOkRow } from "./shared/health";
import { syncRepos } from "./repos";
import { matchUnmatchedRepos } from "./repoMatch";
import { handleCalm } from "./calm";
import { handleEvening } from "./evening/routes";
import { handleSayMoreVoice } from "./voice";
import { handleSpeak } from "./speak";
import { feedName, handleMorning } from "./morning";
import { CONNECTORS, healthLine, type HealthRow } from "./shared/connectors";
import { handleCoach } from "./coach";
import { handleCoachThread } from "./coachThread";
import { handleTransitions, runTransitionPushes } from "./transition";
import { handleReview } from "./review";
import { handleRestart } from "./restart";
import { handlePaste } from "./paste";
import { handlePlaybook } from "./playbook";
import { handleBuild } from "./build";
import { handleSnap } from "./snap";
import { handleCatch } from "./catchlog";
import { handleChain } from "./chain";
import { handleRepair } from "./repair";
import { handleFacts } from "./facts";
import { handleThought } from "./thought";
import { handleRsd } from "./rsd";
import { handleActivation } from "./activation";
import { handleTravel } from "./travel";
import { handleNorthStar } from "./northstar";
import { handleBrain } from "./brain";
import { handleIdeas } from "./ideas";
import { handleSkill } from "./skills";
import { handleSummary } from "./summary";
import { handleCurve } from "./curve";
import { handlePlateau } from "./plateau";
import { handleRituals } from "./rituals";
import { handleRetro } from "./retro";
import { handleAsrs } from "./asrs";
import { detectStalls, handleStalls } from "./stall";
import { syncRepoActivity } from "./repoActivity";
import { syncNotion } from "./notion";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { handleHome } from "./home";
import { handleMcp } from "./mcp";
import { handleMap } from "./map";
import { handleData } from "./data";
import { EVENING_CRON, handlePushRoutes, runEveningPush } from "./push/evening";
import type { Env } from "./env";
import { act, BadRequest, getState } from "./onboarding";
import { addFeedback, FeedbackError, markSeen, unseenFixes } from "./feedback";
import { ResetError, saveReset } from "./reset";
import { endSession, FocusError, getFocus, parkThought, setFocus, startSession } from "./focus";

const json = (data: unknown, status = 200, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

const PUBLIC_FILES = new Set(["/app.css", "/manifest.webmanifest", "/apple-touch-icon.png", "/offline.html"]);
const isPublicAsset = (p: string): boolean => PUBLIC_FILES.has(p) || p.startsWith("/icons/");

async function login(request: Request, env: Env): Promise<Response> {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const r = await checkPassword(env, ip, body?.password);
  if (r === "ok") return json({ ok: true }, 200, { "set-cookie": sessionCookie(await makeSession(env)) });
  return json({ error: r }, r === "locked" ? 429 : r === "not_set" ? 503 : 401);
}

/**
 * The fetch handler. A route that throws gets a plain 500 and a run_log row ("request_error"), never a
 * silent hang or a stack trace. Logs hold only the error type, method and path: no body, no query, no user text.
 */
export async function handle(request: Request, env: Env): Promise<Response> {
  try {
    return await route(request, env);
  } catch (e) {
    const name = e instanceof Error ? e.name : typeof e;
    const path = new URL(request.url).pathname.slice(0, 120);
    const error = `${name} at ${request.method} ${path}`;
    console.error(JSON.stringify({ level: "error", event: "request_error", error }));
    try {
      await writeRunLog(env.DB, { job: REQUEST_ERROR_JOB, status: "error", error, startedAt: new Date().toISOString() });
    } catch {
      console.error(JSON.stringify({ level: "error", event: "run_log_write_failed", job: REQUEST_ERROR_JOB }));
    }
    return json({ error: "server_error" }, 500);
  }
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  // Health is public and leaks nothing.
  if (url.pathname === "/health") return json({ ok: true, env: env.ENVIRONMENT });

  // Sign-in: the app password page and its API are public. So are the few files the page and the
  // home-screen icon need. Everything else needs a session (or a Cloudflare Access token).
  // Chat connection: its own secret path token, then the app API inside with an internal session.
  const mcp = await handleMcp(request, env, url, (r) => route(r, env));
  if (mcp) return mcp;
  if (url.pathname === "/login") return loginPage();
  if (url.pathname === "/api/login" && request.method === "POST") return login(request, env);
  if (url.pathname === "/api/logout" && request.method === "POST") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  const isApi = url.pathname.startsWith("/api/");
  if (!isApi && isPublicAsset(url.pathname) && env.ASSETS) return env.ASSETS.fetch(request);

  if (!(await isSignedIn(request, env))) {
    if (isApi) return json({ error: "unauthorized", reason: env.APP_PASSWORD ? "sign_in" : "access_not_configured" }, 401);
    return new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(safeNext(url.pathname + url.search))}`, "cache-control": "no-store" } });
  }
  if (!isApi) return env.ASSETS ? env.ASSETS.fetch(request) : json({ error: "not_found" }, 404);

  // Your data: export and delete (Settings). Signed-in only: the gate above has run.
  const data = await handleData(request, env, url);
  if (data) return data;

  if (url.pathname.startsWith("/api/calm/")) {
    const calm = await handleCalm(request, env, url);
    if (calm) return calm;
  }

  const review = await handleReview(request, env, url);
  if (review) return review;

  const playbook = await handlePlaybook(request, env, url);
  if (playbook) return playbook;

  const paste = await handlePaste(request, env, url);
  if (paste) return paste;

  const restart = await handleRestart(request, env, url);
  if (restart) return restart;

  const build = await handleBuild(request, env, url);
  if (build) return build;

  const snap = await handleSnap(request, env, url);
  if (snap) return snap;

  const catchLog = await handleCatch(request, env, url);
  if (catchLog) return catchLog;

  const chain = await handleChain(request, env, url);
  if (chain) return chain;

  const repair = await handleRepair(request, env, url);
  if (repair) return repair;
  const facts = await handleFacts(request, env, url);
  if (facts) return facts;
  const thought = await handleThought(request, env, url);
  if (thought) return thought;
  const rsd = await handleRsd(request, env, url);
  if (rsd) return rsd;
  const activation = await handleActivation(request, env, url);
  if (activation) return activation;
  const travel = await handleTravel(request, env, url);
  if (travel) return travel;
  const north = await handleNorthStar(request, env, url);
  if (north) return north;
  const brain = await handleBrain(request, env, url);
  if (brain) return brain;
  const ideas = await handleIdeas(request, env, url);
  if (ideas) return ideas;
  const skill = await handleSkill(request, env, url);
  if (skill) return skill;
  const summary = await handleSummary(request, env, url);
  if (summary) return summary;
  const curve = await handleCurve(request, env, url);
  if (curve) return curve;
  const plateau = await handlePlateau(request, env, url);
  if (plateau) return plateau;
  const rituals = await handleRituals(request, env, url);
  if (rituals) return rituals;
  const retro = await handleRetro(request, env, url);
  if (retro) return retro;
  const asrs = await handleAsrs(request, env, url);
  if (asrs) return asrs;

  const stalls = await handleStalls(request, env, url);
  if (stalls) return stalls;

  const transitions = await handleTransitions(request, env, url);
  if (transitions) return transitions;

  const coachThread = await handleCoachThread(request, env, url);
  if (coachThread) return coachThread;

  // Before handleCoach, which answers 404 for any other /api/coach path.
  const speak = await handleSpeak(request, env, url);
  if (speak) return speak;
  const coach = await handleCoach(request, env, url);
  if (coach) return coach;

  const morning = await handleMorning(request, env, url);
  if (morning) return morning;

  const voice = await handleSayMoreVoice(request, env, url);
  if (voice) return voice;

  const evening = await handleEvening(request, env, url);
  if (evening) return evening;

  const home = await handleHome(request, env, url);
  if (home) return home;

  const map = await handleMap(request, env, url);
  if (map) return map;

  const push = await handlePushRoutes(request, env, url);
  if (push) return push;

  if (request.method === "POST") return handlePost(request, env, url);

  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  switch (url.pathname) {
    case "/api/focus":
      return json(await getFocus(env, url.searchParams.get("since")));
    case "/api/feedback/fixes":
      return json({ fixes: await unseenFixes(env) });
    case "/api/threads": {
      const { results } = await env.DB.prepare(
        `SELECT id, slug, name, domain, status, description, last_heard, last_noted_at, next_step FROM threads ORDER BY domain, id`,
      ).all();
      return json({ threads: results });
    }
    case "/api/beliefs": {
      const { results } = await env.DB.prepare(
        `SELECT id, subject, statement, confidence, status, group_label, value_score FROM beliefs WHERE status != 'rejected' ORDER BY id`,
      ).all();
      return json({ beliefs: results });
    }
    case "/api/tools": {
      const { results } = await env.DB.prepare(`SELECT * FROM tools_registry ORDER BY id`).all();
      return json({ tools: results });
    }
    case "/api/cost": {
      const spent = await monthToDateCost(env.DB);
      return json(costSummary(spent, budgetCap(env)));
    }
    case "/api/repos": {
      // ?unmatched=1 lists repos with no thread, with the matcher's new-thread hint (Chapter 3 "found projects").
      const unmatched = url.searchParams.get("unmatched") === "1";
      const { results } = await env.DB.prepare(
        `SELECT r.full_name, r.description, r.html_url, r.pushed_at, r.is_archived, r.match_confidence, r.match_reason,
                r.new_thread_hint, t.slug AS thread_slug
         FROM repos r LEFT JOIN threads t ON t.id = r.thread_id
         ${unmatched ? "WHERE r.thread_id IS NULL" : ""}
         ORDER BY COALESCE(r.pushed_at, '') DESC, r.full_name`,
      ).all();
      return json({ repos: results });
    }
    case "/api/onboarding":
      return json(await getState(env));
    case "/api/health/jobs": {
      // App health: last ok run and errors in the last 24 hours for each cron job, plus request errors.
      const names = CRON_JOBS.map((j) => j.job);
      const marks = names.map(() => "?").join(", ");
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const ok = await env.DB.prepare(`SELECT job, MAX(started_at) AS last_ok_at FROM run_log WHERE status = 'ok' AND job IN (${marks}) GROUP BY job`)
        .bind(...names).all<LastOkRow>();
      const errs = await env.DB.prepare(`SELECT job, COUNT(*) AS errors FROM run_log WHERE status = 'error' AND started_at >= ? AND job IN (${marks}, ?) GROUP BY job`)
        .bind(since, ...names, REQUEST_ERROR_JOB).all<ErrorCountRow>();
      return json(summarizeJobs(ok.results, errs.results, new Date()));
    }
    case "/api/connectors": {
      // Connector health (section 11). Never returns a URL, token or raw error.
      const { results } = await env.DB.prepare(`SELECT connector, status, consecutive_failures, last_success_at FROM connector_health ORDER BY id`).all<HealthRow>();
      const byKey = new Map(results.map((r) => [r.connector, r]));
      const feeds = (env.CALENDAR_ICS_URLS ?? "").split(/\s+/).filter((u) => /^(https|webcal):\/\//i.test(u)).map((u, i) => feedName(u.replace(/^webcal:/i, "https:"), i));
      const configured: Record<string, boolean> = { google_calendar: feeds.includes("Google"), outlook_calendar: feeds.includes("Outlook"), github: !!env.GITHUB_TOKEN, notion: !!env.NOTION_TOKEN };
      const now = new Date();
      return json({
        connectors: CONNECTORS.map((c) => {
          const row = byKey.get(c.key);
          return { ...c, status: row?.status ?? "not_connected", consecutive_failures: row?.consecutive_failures ?? 0, last_success_at: row?.last_success_at ?? null, configured: !!configured[c.key], ...healthLine(row, !!configured[c.key], now, c.built !== false) };
        }),
      });
    }
    default:
      return json({ error: "not_found" }, 404);
  }
}

/** Write routes. JSON only: a cross-site form cannot send application/json without a preflight. */
const POST_ROUTES = new Set(["/api/onboarding", "/api/feedback", "/api/feedback/seen", "/api/focus/set", "/api/focus/start", "/api/focus/park", "/api/focus/end", "/api/reset"]);

async function handlePost(request: Request, env: Env, url: URL): Promise<Response> {
  if (!POST_ROUTES.has(url.pathname)) return json({ error: "method_not_allowed" }, 405);
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_required" }, 415);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  try {
    // Crisis words in typed or spoken text: store nothing, log only the fact, answer with care and 988.
    const said = [body?.text, body?.note].filter((v): v is string => typeof v === "string").join(" ");
    if (said && (url.pathname === "/api/onboarding" || url.pathname === "/api/feedback" || url.pathname === "/api/focus/park") && suggestsCrisis(said)) {
      await logCrisis(env);
      if (url.pathname === "/api/feedback") return json({ crisis: CRISIS_MESSAGE });
      if (url.pathname === "/api/focus/park") return json({ ...(await getFocus(env, body.since)), crisis: CRISIS_MESSAGE });
      return json({ ...(await getState(env)), crisis: CRISIS_MESSAGE });
    }
    if (url.pathname === "/api/onboarding") {
      await act(env, body);
      return json(await getState(env));
    }
    if (url.pathname === "/api/reset") {
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
      return json(await saveReset(env, body), 201);
    }
    if (url.pathname === "/api/feedback") return json(await addFeedback(env, body ?? {}), 201);
    if (url.pathname.startsWith("/api/focus/")) {
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
      if (url.pathname === "/api/focus/set") await setFocus(env, body);
      if (url.pathname === "/api/focus/start") await startSession(env, body);
      if (url.pathname === "/api/focus/park") await parkThought(env, body);
      if (url.pathname === "/api/focus/end") await endSession(env, body);
      return json(await getFocus(env, body.since));
    }
    if (url.pathname === "/api/feedback/seen") {
      await markSeen(env, body?.ids);
      return json({ ok: true });
    }
  } catch (e) {
    if (e instanceof ResetError) return json({ error: "bad_request", reason: e.message }, 400);
    if (e instanceof FocusError) return json({ error: "bad_request", reason: e.message }, 400);
    if (e instanceof FeedbackError) return json({ error: "bad_request", reason: e.message }, 400);
    if (e instanceof BadRequest) return json({ error: "bad_request", reason: e.message }, 400);
    throw e;
  }
  return json({ error: "not_found" }, 404);
}

/** Daily: refresh repo metadata, let Haiku propose threads for new repos, read new commits, STATUS.md and Notion edits, then mark stalls. Each step logs to run_log; a step that throws logs an error row and the next step still runs. */
export async function dailyRepoJob(env: Env): Promise<void> {
  await runCronJob(env.DB, "repo_sync", () => syncRepos(env));
  await runCronJob(env.DB, "repo_match", () => matchUnmatchedRepos(env));
  await runCronJob(env.DB, "repo_activity", () => syncRepoActivity(env));
  await runCronJob(env.DB, "notion_ingest", () => syncNotion(env));
  await runCronJob(env.DB, "stall_detect", () => detectStalls(env));
}

export default {
  fetch: handle,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === EVENING_CRON) {
      ctx.waitUntil(runCronJob(env.DB, "evening_push", () => runEveningPush(env)));
      ctx.waitUntil(runCronJob(env.DB, "transition_push", () => runTransitionPushes(env)));
    }
    else ctx.waitUntil(dailyRepoJob(env));
  },
} satisfies ExportedHandler<Env>;
