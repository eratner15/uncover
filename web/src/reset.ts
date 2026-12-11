// Reset: pause and refresh during the day, and break out of a spiral (Evan, 2026-12-05).
// About 3 to 4 minutes: stop, breathe, name it, put it down, move the body, choose what is next.
// "Put it down" text is never sent to the server; it is only checked for crisis words on the phone.
import { h } from "./dom";
import { openProtocol } from "./calm";
import { suggestsCrisis, CRISIS_MESSAGE } from "../../src/shared/crisis";
import { BODY_ACTIONS, BODY_SECONDS, LOUDNESS, REST_MINUTES, SPIRALS, type BodyId, type SpiralId } from "../../src/shared/reset";
import { loadFocus } from "./focus";

export interface ResetHost {
  show: (el: HTMLElement) => void;
  feedback: () => HTMLElement;
}

type Run = {
  started: number;
  from: string;
  loudBefore: number | null;
  loudAfter: number | null;
  spiral: SpiralId | null;
  body: BodyId | null;
};

let timer: number | undefined;
const stop = () => {
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
};

function frame(host: ResetHost, step: number, ...children: Array<HTMLElement | null>): HTMLElement {
  const total = 6;
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Reset"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: () => leave() }, "Close"))),
      h("div", { class: "segs", "aria-hidden": "true" }, Array.from({ length: total }, (_, i) => h("span", { class: i < step ? "on" : "" })))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...children));
}

function leave(): void {
  stop();
  location.hash = "";
}

function scale(selected: number | null, onPick: (v: number) => void): HTMLElement {
  const row = h("div", { class: "grid3", role: "radiogroup", "aria-label": "How loud is your head?", style: "grid-template-columns:repeat(5,minmax(0,1fr));gap:6px" },
    LOUDNESS.map((l) => h("button", {
      class: "btn", role: "radio", "aria-checked": selected === l.value ? "true" : "false", "aria-label": `${l.value}, ${l.label}`,
      style: `min-height:64px;padding:0;display:flex;flex-direction:column;gap:2px;align-items:center;justify-content:center;${selected === l.value ? "border-color:var(--amber);color:var(--amber)" : ""}`,
      onclick: () => onPick(l.value),
    }, h("span", { class: "serif", style: "font-size:22px" }, l.value), h("span", { style: "font-size:10px;color:var(--muted)" }, l.label))));
  return row;
}

async function save(r: Run, next: "focus" | "rest" | "home"): Promise<void> {
  await fetch("/api/reset", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      spiral: r.spiral, body_action: r.body, next, loud_before: r.loudBefore, loud_after: r.loudAfter,
      seconds: Math.min(7200, Math.round((Date.now() - r.started) / 1000)), from: r.from,
    }),
  }).catch(() => undefined); // a missed log never blocks the reset
}

// 1. Stop
function stepStop(host: ResetHost, r: Run): void {
  const go = () => void stepBreathe(host, r);
  const redraw = () => host.show(frame(host, 1,
    h("div", { class: "breath-ring", style: "width:150px;height:150px;align-self:center;margin:8px 0", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:124px;height:124px" })),
    h("h2", { style: "text-align:center" }, "You stopped. ", h("em", { class: "gold" }, "Good.")),
    h("p", { class: "muted", style: "text-align:center;font-size:15px;line-height:1.5" }, "That is the hard part. The next 3 minutes are only for you."),
    h("p", { style: "font-size:15px;margin-top:8px" }, "How loud is your head right now?"),
    scale(r.loudBefore, (v) => { r.loudBefore = v; redraw(); }),
    h("button", { class: "btn primary", style: "margin-top:auto", onclick: go }, "Breathe first"),
    h("button", { class: "btn text", style: "align-self:center", onclick: () => stepName(host, r) }, "Skip the breath")));
  redraw();
}

// 2. Breathe (calm layer: physiological sigh, about a minute)
async function stepBreathe(host: ResetHost, r: Run): Promise<void> {
  try {
    await openProtocol("physiological_sigh", { trigger: "manual", autoStart: true, askMood: false, allowSwitch: false });
  } catch {
    // The breath overlay failed to open. Keep going: the reset still works without it.
  }
  stepName(host, r);
}

// 3. Name it
function stepName(host: ResetHost, r: Run): void {
  const line = h("p", { class: "note", role: "status", hidden: !r.spiral }, r.spiral ? SPIRALS.find((s) => s.id === r.spiral)!.line : "");
  const opts = h("div", { style: "display:flex;flex-direction:column;gap:8px" },
    SPIRALS.map((s) => h("button", {
      class: "btn opt", role: "radio", "aria-checked": r.spiral === s.id ? "true" : "false",
      style: r.spiral === s.id ? "border-color:var(--amber)" : "",
      onclick: () => { r.spiral = s.id; stepName(host, r); },
    }, s.label)));
  host.show(frame(host, 3,
    h("h2", {}, "What is ", h("em", { class: "gold" }, "spinning?")),
    h("p", { class: "muted", style: "font-size:14px" }, "Pick the closest one. It does not need to be exact."),
    opts, line,
    // M4 item 1: anger is faster than a spiral. One tap to the Snap kit (STOP, under 60 seconds).
    h("button", { class: "btn text small", style: "align-self:center", onclick: () => { location.hash = "#snap/reset"; } }, "Angry right now? Open the Snap kit"),
    h("button", { class: "btn primary", style: "margin-top:auto", disabled: !r.spiral, onclick: () => stepPutDown(host, r) }, "Next")));
}

// 4. Put it down (not saved)
function stepPutDown(host: ResetHost, r: Run): void {
  const box = h("textarea", { "aria-label": "What is spinning", placeholder: "Say it or type it. Then let it go." }) as HTMLTextAreaElement;
  const care = h("div");
  const next = h("button", { class: "btn primary", style: "margin-top:auto" }, "Put it down");
  const skip = h("button", { class: "btn text", style: "align-self:center", onclick: () => stepBody(host, r) }, "Skip");
  next.addEventListener("click", () => {
    if (suggestsCrisis(box.value)) {
      care.replaceWith(h("div", { class: "note care fade", role: "alert", style: "display:flex;flex-direction:column;gap:10px" },
        h("p", { class: "serif", style: "font-size:20px;color:var(--ink)" }, CRISIS_MESSAGE.title),
        h("p", {}, CRISIS_MESSAGE.body),
        h("p", { class: "row", style: "gap:18px" }, h("a", { href: CRISIS_MESSAGE.call }, "Call 988"), h("a", { href: CRISIS_MESSAGE.text }, "Text 988"))));
      next.remove();
      skip.remove(); // the reset stops here; the care card stays on screen
      return;
    }
    box.value = "";
    stepBody(host, r);
  });
  // Voice: the text panel's mic needs /api/voice; until then typing works everywhere.
  host.show(frame(host, 4,
    h("h2", {}, "Put it ", h("em", { class: "gold" }, "down.")),
    h("p", { class: "muted", style: "font-size:14px;line-height:1.5" }, "Say what is in your head, all of it. I do not save this. When you tap Put it down, it is gone."),
    box, care, next, skip));
}

// 5. Body (60 seconds)
function stepBody(host: ResetHost, r: Run): void {
  host.show(frame(host, 5,
    h("h2", {}, "Move your ", h("em", { class: "gold" }, "body.")),
    h("p", { class: "muted", style: "font-size:14px" }, `Pick one. ${BODY_SECONDS} seconds.`),
    h("div", { style: "display:flex;flex-direction:column;gap:8px" },
      BODY_ACTIONS.map((b) => h("button", { class: "btn opt", onclick: () => bodyTimer(host, r, b.id, b.label) }, b.label))),
    h("button", { class: "btn text", style: "align-self:center;margin-top:auto", onclick: () => { r.body = "skipped"; stepNext(host, r); } }, "Skip")));
}

function countdown(seconds: number, label: string, done: () => void): HTMLElement {
  const end = Date.now() + seconds * 1000;
  const clock = h("p", { class: "serif num", style: "font-size:56px;line-height:1;text-align:center" });
  const draw = () => {
    const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    clock.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : String(left);
    if (left === 0) { stop(); done(); }
  };
  stop();
  draw();
  timer = window.setInterval(draw, 250);
  return h("div", { style: "display:flex;flex-direction:column;gap:14px;align-items:center" },
    h("div", { class: "breath-ring", style: "width:150px;height:150px", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:124px;height:124px" })),
    clock, h("p", { class: "muted", style: "font-size:15px;text-align:center" }, label));
}

function bodyTimer(host: ResetHost, r: Run, id: BodyId, label: string): void {
  r.body = id;
  host.show(frame(host, 5,
    h("h2", { style: "text-align:center" }, label),
    countdown(BODY_SECONDS, "Only this. Nothing else for a minute.", () => stepNext(host, r)),
    h("button", { class: "btn text", style: "align-self:center;margin-top:auto", onclick: () => { stop(); stepNext(host, r); } }, "Done early")));
}

// 6. What now
function stepNext(host: ResetHost, r: Run): void {
  // A slot that keeps its button across redraws (the loudness pick redraws this screen).
  const one = h("div", { style: "display:flex;flex-direction:column" });
  void loadFocus().then((f) => {
    // A focus session that was open before the reset: go back to it, do not start a new one.
    if (f.active) {
      one.replaceChildren(h("button", { class: "btn primary", onclick: async () => { await save(r, "focus"); stop(); location.hash = "#focus/session"; } }, `Back to ${f.active.thread_name}`));
      return;
    }
    const t = f.focus[0];
    if (t) one.replaceChildren(h("button", { class: "btn primary", onclick: async () => { await save(r, "focus"); stop(); location.hash = `#focus/start/${t.id}`; } },
      `Back to ${t.name}`));
  }).catch(() => undefined);
  const redraw = () => host.show(frame(host, 6,
    h("h2", {}, "What ", h("em", { class: "gold" }, "now?")),
    h("p", { style: "font-size:15px" }, "How loud is your head now?"),
    scale(r.loudAfter, (v) => { r.loudAfter = v; redraw(); }),
    r.loudBefore && r.loudAfter
      ? h("p", { class: "muted small" }, r.loudAfter < r.loudBefore ? `From ${r.loudBefore} to ${r.loudAfter}.` : "Some resets only stop the slide. That counts.")
      : null,
    h("div", { style: "display:flex;flex-direction:column;gap:10px;margin-top:auto" },
      one,
      h("button", { class: "btn", onclick: () => restTimer(host, r) }, `Rest ${REST_MINUTES} minutes`),
      h("button", { class: "btn text", style: "align-self:center", onclick: async () => { await save(r, "home"); leave(); } }, "Home"))));
  redraw();
}

function restTimer(host: ResetHost, r: Run): void {
  void save(r, "rest");
  host.show(frame(host, 6,
    h("h2", { style: "text-align:center" }, "Rest. ", h("em", { class: "gold" }, "Nothing to do.")),
    countdown(REST_MINUTES * 60, "Put the phone down. I will be here.", () => {
      navigator.vibrate?.([60, 80, 60]);
      host.show(frame(host, 6,
        h("h2", { style: "text-align:center" }, "Welcome back."),
        h("p", { class: "muted", style: "text-align:center" }, "Pick one small thing, or go to Home."),
        h("button", { class: "btn primary", style: "margin-top:auto", onclick: () => leave() }, "Home")));
    }),
    h("button", { class: "btn text", style: "align-self:center;margin-top:auto", onclick: () => leave() }, "End rest")));
}

/** Draws the reset for #reset (or #reset/<from>). Returns false for any other hash. */
export function renderReset(host: ResetHost): boolean {
  const m = /^#reset(?:\/([a-z0-9_-]{1,30}))?$/.exec(location.hash);
  if (!m) return false;
  stop();
  stepStop(host, { started: Date.now(), from: m[1] ?? "home", loudBefore: null, loudAfter: null, spiral: null, body: null });
  return true;
}

/** Leaves a running reset (for example the hash changed). */
export const stopReset = stop;
