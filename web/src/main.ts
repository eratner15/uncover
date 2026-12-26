// Uncover PWA entry. One screen at a time. The server says which onboarding step is next.
import { act as postAct, getOnboarding, type State } from "./api";
import { h } from "./dom";
import * as O from "./onboarding";
import { sayMore } from "./voice";
import { feedbackButton, type Where } from "./feedback";
import { openHome } from "./home";
import { renderFocus, type FocusHost } from "./focus";
import { renderReset, stopReset } from "./reset";
import { renderMorning } from "./morning";
import { renderCoach } from "./coach";
import { renderTransition, stopTransition } from "./transition";
import { renderReview } from "./review";
import { renderRestart } from "./restart";
import { renderBuild } from "./build";
import { renderSnap } from "./snap";
import { renderChain } from "./chain";
import { renderRepair } from "./repair";
import { renderFacts } from "./facts";
import { renderThought } from "./thought";
import { renderRsd } from "./rsd";
import { renderLift } from "./lift";
import { renderTravel } from "./travel";
import { renderNorthStar } from "./northstar";
import { renderBrain } from "./brain";
import { renderIdeas } from "./ideas";
import { renderSummary } from "./summary";
import { renderCurve } from "./curve";
import { renderServing } from "./serving";
import { renderRetro } from "./retro";
import { renderAsrs } from "./asrs";
import { renderMap } from "./map";
import { renderUncover } from "./uncover-home";
import { renderStalls } from "./stalls";
import { renderPlaybook } from "./playbook";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";

/** What the Feedback sheet saves with a note: the step and the card or thread on screen. */
function where(): Where {
  const s = state;
  if (!s) return { screen: "loading", context: {} };
  const context: Record<string, unknown> = {};
  if (s.belief) context.belief_id = s.belief.id;
  if (s.thread) context.thread_id = s.thread.id;
  if (s.question) context.question = s.question.key;
  if (s.a && s.b) context.pair = [s.a.id, s.b.id];
  if (s.num) context.num = s.num;
  return { screen: s.step, context };
}

const root = document.getElementById("app")!;
let state: State | null = null;
let busy = false;
// A new screen ignores taps for a short time, so the second tap of a double tap cannot land on it.
const SETTLE_MS = 300;
let readyAt = 0;
// Card to card in the same step (beliefs, sweep, tournament) swaps fast: the long screen entrance plays
// only when a step starts. Before, every card replayed a 0.6 s entrance (docs/experiments.md E2).
const QUICK_STEPS = new Set(["beliefs", "sweep", "tourney", "deep"]);
let shownStep = "";

// Theme: dark by default. "?theme=light" or the saved choice switches to the light morning theme.
const themeParam = new URLSearchParams(location.search).get("theme");
if (themeParam === "light" || themeParam === "dark") localStorage.setItem("theme", themeParam);
document.documentElement.dataset.theme = localStorage.getItem("theme") ?? "dark";

function show(el: HTMLElement, withHeader = false): void {
  const step = state?.step ?? "";
  root.classList.toggle("quick", withHeader && step === shownStep && QUICK_STEPS.has(step));
  shownStep = withHeader ? step : "";
  root.replaceChildren(...(withHeader && state ? [O.header(state, ctx), el] : [el]));
  window.scrollTo(0, 0);
  readyAt = performance.now() + SETTLE_MS;
  // Move focus to the new heading, so keyboard and screen reader users start on the new screen.
  const heading = root.querySelector("h1,h2") as HTMLElement | null;
  heading?.setAttribute("tabindex", "-1");
  heading?.focus({ preventScroll: true });
}

function fail(e: unknown): void {
  root.querySelector(".toast")?.remove();
  root.append(h("p", { class: "toast error", role: "alert" }, (e as Error).message));
}

const ctx: O.Ctx = {
  async act(body) {
    if (busy || performance.now() < readyAt) return false; // one save at a time; a double tap does nothing
    // Crisis words: nothing is sent or saved. Care and 988 first (the server checks again).
    if (typeof body.text === "string" && suggestsCrisis(body.text)) {
      showCare();
      return true;
    }
    if (canAdvanceNow(body)) return advanceNow(body);
    busy = true;
    navigator.vibrate?.(8); // light haptic tick where the device supports it
    try {
      const next = await postAct(body);
      const { crisis, ...rest } = next as typeof next & { crisis?: Care };
      state = rest as State;
      if (crisis) showCare(crisis);
      else render();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      busy = false;
    }
  },
  back() {
    render();
  },
  go(screen) {
    if (screen === "home") renderHome();
  },
  sayMore,
  feedback: () => feedbackButton(where),
};

/** Care screen. Coaching stops here; "Back" returns to the same card with nothing saved. */
function showCare(c?: Care): void {
  show(h("div", { class: "screen stagger", style: "gap:18px" },
    h("h1", {}, "Let's pause here."),
    careCard(c),
    h("button", { class: "btn text", style: "align-self:center", onclick: () => render() }, "Back")));
}

/**
 * Sweep shows the next card at once and saves in the background (docs/experiments.md E3). Saves stay in
 * order, and busy stays on until the server answers, so a fast tap on the new card waits for the save.
 * If the save fails, the error shows and the screen reloads from the server, so no rating is lost silently.
 */
function canAdvanceNow(body: Record<string, unknown>): boolean {
  return body.action === "sweep" && state?.step === "sweep" && !!state.next && Number(body.id) === state.thread?.id;
}

async function advanceNow(body: Record<string, unknown>): Promise<boolean> {
  const s = state!;
  busy = true;
  navigator.vibrate?.(8);
  state = { ...s, thread: s.next, next: null, num: s.num + 1 };
  render();
  readyAt = performance.now() + SETTLE_MS;
  try {
    const fresh = await postAct(body);
    const same = fresh.step === "sweep" && fresh.thread?.id === state.thread?.id;
    state = fresh;
    if (!same) render();
    return true;
  } catch (e) {
    try {
      state = await getOnboarding();
      render();
    } catch {
      /* keep the screen; the error below says what to do */
    }
    fail(e);
    return false;
  } finally {
    busy = false;
  }
}

function render(): void {
  if (!state) return;
  switch (state.step) {
    case "arrive": return show(O.arrive(ctx));
    case "beliefs": return show(O.beliefs(state, ctx), true);
    case "sweep": return show(O.sweep(state, ctx), true);
    case "cull": return show(O.cull(state, ctx), true);
    case "reveal": return show(O.reveal(state, ctx), true);
    case "tourney": return show(O.tourney(state, ctx), true);
    case "ranked": return show(O.ranked(state, ctx), true);
    case "deep": return show(O.deep(state, ctx), true);
    case "seven": return show(O.seven(ctx), true);
    default: return renderHome();
  }
}

/** Focus screens live at #focus/...; leaving them (hash cleared) reloads state and shows Home or the flow. */
const focusHost: FocusHost = {
  show: (el) => show(el),
  home: () => {
    if (location.hash) location.hash = "";
  },
  feedback: () => feedbackButton(() => ({ screen: `focus:${location.hash.split("/")[1] ?? ""}`, context: {} })),
};

async function reloadAndRender(route: string): Promise<void> {
  // A fast Home to tool navigation can finish before the Home request.
  try {
    const fresh = await getOnboarding();
    if (location.hash !== route) return;
    state = fresh;
    render();
  } catch (e) {
    if (location.hash === route) fail(e);
  }
}

const resetHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "reset", context: {} })) };

const transitionHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "transition", context: {} })) };
const coachHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "coach", context: {} })) };
const reviewHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "review", context: {} })) };
const buildHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: location.hash.slice(1) || "build", context: {} })) };
const uncoverHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "uncover", context: {} })), firstUncoverOpen: () => !!state?.firstUncoverOpen, resume: () => void ctx.act({ action: "resume" }) };
const chainHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "chain", context: {} })) };
const repairHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "repair", context: {} })) };
const factsHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "facts", context: {} })) };
const thoughtHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "thought", context: {} })) };
const rsdHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "rsd", context: {} })) };
const liftHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "lift", context: {} })) };
const brainHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "brain", context: {} })) };
const ideasHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "ideas", context: {} })) };
const northHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "northstar", context: {} })) };
const travelHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "travel", context: {} })) };
const summaryHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "summary", context: {} })) };
const asrsHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "asrs", context: {} })) };
const retroHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "retro", context: {} })) };
const servingHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "serving", context: {} })) };
const curveHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "curve", context: {} })) };
const snapHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "snap", context: {} })) };
const restartHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "restart", context: {} })) };
const morningHost = { show: (el: HTMLElement) => show(el), feedback: () => feedbackButton(() => ({ screen: "morning", context: {} })) };

window.addEventListener("hashchange", () => {
  if (renderCoach(coachHost)) return;
  if (renderMorning(morningHost)) return;
  if (renderReview(reviewHost)) return;
  if (renderSnap(snapHost)) return;
  if (renderChain(chainHost)) return;
  if (renderRepair(repairHost)) return;
  if (renderFacts(factsHost)) return;
  if (renderThought(thoughtHost)) return;
  if (renderRsd(rsdHost)) return;
  if (renderLift(liftHost)) return;
  if (renderTravel(travelHost)) return;
  if (renderNorthStar(northHost)) return;
  if (renderBrain(brainHost)) return;
  if (renderIdeas(ideasHost)) return;
  if (renderSummary(summaryHost)) return;
  if (renderCurve(curveHost)) return;
  if (renderServing(servingHost)) return;
  if (renderRetro(retroHost)) return;
  if (renderAsrs(asrsHost)) return;
  if (renderRestart(restartHost)) return;
  if (renderBuild(buildHost)) return;
  if (renderStalls(buildHost)) return;
  if (renderPlaybook(buildHost)) return;
  if (renderMap(show)) return;
  if (renderUncover(uncoverHost)) return;
  if (renderReset(resetHost)) return;
  stopReset();
  if (/^#transition/.test(location.hash)) { void renderTransition(transitionHost); return; }
  stopTransition();
  const route = location.hash;
  void renderFocus(focusHost).then((shown) => (shown ? undefined : reloadAndRender(route)));
});

function renderHome(): void {
  // Home v1 lives in ./home (M1 item 4). It reuses show() so focus and tap settling stay the same.
  const s = state!;
  const route = location.hash;
  openHome({ show: (el) => { if (location.hash === route) show(el); }, firstUncoverOpen: !!s.firstUncoverOpen, resume: () => void ctx.act({ action: "resume" }), constellation: s.constellation ?? [] });
}

async function boot(): Promise<void> {
  try {
    state = await getOnboarding();
    if (renderCoach(coachHost)) return;
    if (renderMorning(morningHost)) return;
    if (renderReview(reviewHost)) return;
    if (renderSnap(snapHost)) return;
    if (renderChain(chainHost)) return;
    if (renderRepair(repairHost)) return;
    if (renderFacts(factsHost)) return;
    if (renderThought(thoughtHost)) return;
    if (renderRsd(rsdHost)) return;
    if (renderLift(liftHost)) return;
    if (renderTravel(travelHost)) return;
    if (renderNorthStar(northHost)) return;
    if (renderBrain(brainHost)) return;
    if (renderIdeas(ideasHost)) return;
    if (renderSummary(summaryHost)) return;
    if (renderCurve(curveHost)) return;
    if (renderServing(servingHost)) return;
    if (renderRetro(retroHost)) return;
    if (renderAsrs(asrsHost)) return;
    if (renderRestart(restartHost)) return;
    if (renderBuild(buildHost)) return;
    if (renderStalls(buildHost)) return;
    if (renderPlaybook(buildHost)) return;
    if (renderMap(show)) return;
    if (renderUncover(uncoverHost)) return;
    if (renderReset(resetHost)) return;
    if (await renderTransition(transitionHost)) return;
    if (await renderFocus(focusHost)) return;
    render();
  } catch (e) {
    root.replaceChildren(h("div", { class: "screen center" }, h("p", { class: "error" }, (e as Error).message)));
  }
}

void boot();
