// Uncover PWA entry. One screen at a time. The server says which onboarding step is next.
import { act as postAct, getOnboarding, type State } from "./api";
import { h } from "./dom";
import * as O from "./onboarding";
import { sayMore } from "./voice";

const root = document.getElementById("app")!;
let state: State | null = null;
let busy = false;

// Theme: dark by default. "?theme=light" or the saved choice switches to the light morning theme.
const themeParam = new URLSearchParams(location.search).get("theme");
if (themeParam === "light" || themeParam === "dark") localStorage.setItem("theme", themeParam);
document.documentElement.dataset.theme = localStorage.getItem("theme") ?? "dark";

function show(el: HTMLElement, withHeader = false): void {
  root.replaceChildren(...(withHeader && state ? [O.header(state, ctx), el] : [el]));
  window.scrollTo(0, 0);
  (root.querySelector("h1,h2") as HTMLElement | null)?.setAttribute("tabindex", "-1");
}

function fail(e: unknown): void {
  root.append(h("p", { class: "toast error", role: "alert" }, (e as Error).message));
}

const ctx: O.Ctx = {
  async act(body) {
    if (busy) return; // one save at a time; a double tap does nothing
    busy = true;
    try {
      state = await postAct(body);
      render();
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  },
  go(screen) {
    if (screen === "home") renderHome();
  },
  sayMore,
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

function renderHome(): void {
  const s = state!;
  show(h("div", { class: "screen fade" },
    h("p", { class: "muted", style: "font-size:14px" }, new Date().toLocaleDateString("en-US", { weekday: "long" })),
    h("h1", { style: "font-size:28px" }, "Welcome back, Evan."),
    s.firstUncoverOpen ? h("button", { class: "btn primary", onclick: () => ctx.act({ action: "resume" }) }, "Continue First Uncover") : null,
    h("h2", { style: "font-size:20px" }, "Your constellation"),
    O.constellation(s.constellation), O.legend()));
}

async function boot(): Promise<void> {
  try {
    state = await getOnboarding();
    render();
  } catch (e) {
    root.replaceChildren(h("div", { class: "screen center" }, h("p", { class: "error" }, (e as Error).message)));
  }
}

void boot();
