// Uncover PWA entry. One screen at a time. The server says which onboarding step is next.
import { act as postAct, getOnboarding, type State } from "./api";
import { h } from "./dom";
import * as O from "./onboarding";
import { sayMore } from "./voice";
import { feedbackButton, fixesCard, type Where } from "./feedback";
import { focusCard, loadFocus, renderFocus, type FocusHost } from "./focus";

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

// Theme: dark by default. "?theme=light" or the saved choice switches to the light morning theme.
const themeParam = new URLSearchParams(location.search).get("theme");
if (themeParam === "light" || themeParam === "dark") localStorage.setItem("theme", themeParam);
document.documentElement.dataset.theme = localStorage.getItem("theme") ?? "dark";

function show(el: HTMLElement, withHeader = false): void {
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
    busy = true;
    navigator.vibrate?.(8); // light haptic tick where the device supports it
    try {
      state = await postAct(body);
      render();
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

async function reloadAndRender(): Promise<void> {
  try {
    state = await getOnboarding();
    render();
  } catch (e) {
    fail(e);
  }
}

window.addEventListener("hashchange", () => {
  void renderFocus(focusHost).then((shown) => (shown ? undefined : reloadAndRender()));
});

function renderHome(): void {
  const s = state!;
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const fixesSlot = h("div");
  void fixesCard().then((c) => c && fixesSlot.replaceWith(c));
  const focusSlot = h("div");
  void loadFocus().then((f) => focusSlot.replaceWith(focusCard(f, focusHost))).catch(() => undefined);
  show(h("div", { class: "screen stagger", style: "padding-top:max(28px,env(safe-area-inset-top))" },
    h("div", { class: "between" },
      h("p", { class: "kicker" }, new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })),
      feedbackButton(where)),
    h("h1", {}, `Good ${part}, `, h("em", { class: "gold" }, "Evan.")),
    fixesSlot,
    focusSlot,
    s.firstUncoverOpen ? h("button", { class: "btn primary", onclick: () => ctx.act({ action: "resume" }) }, "Continue First Uncover") : null,
    h("h2", { style: "font-size:20px" }, "Your constellation"),
    O.constellation(s.constellation), O.legend()));
}

async function boot(): Promise<void> {
  try {
    state = await getOnboarding();
    if (await renderFocus(focusHost)) return;
    render();
  } catch (e) {
    root.replaceChildren(h("div", { class: "screen center" }, h("p", { class: "error" }, (e as Error).message)));
  }
}

void boot();
