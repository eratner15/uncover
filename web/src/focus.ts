// Focus v1 (M1 item 4a). Evan: "I'm doing too many things too many times and losing focus."
// Up to 3 threads in focus. A session is one thread, one step, one timer. New ideas park to the
// idea inbox without leaving the session. Starting outside the 3 only warns (Evan's choice).
// No scores, streaks or points: "touched today" is a plain count.
import { h } from "./dom";
import { sayMore } from "./voice";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { isHardThread } from "../../src/shared/calmTools";
import { openMeditation } from "./calm/tools";

type Th = { id: number; name: string; domain: string; status?: string; next_step: string | null; rating: string | null; rank: number | null; slot: number | null };
type Session = { id: number; thread_id: number; thread_name: string; step: string; planned_minutes: number; started_at: string; parked_thoughts: number; in_focus: number };
export type FocusState = { cap: number; focus: Th[]; others: Th[]; touched_today: Array<{ id: number; name: string }>; active: Session | null };

const MINUTES = [15, 25, 50];
const OVER_MINUTES = 15; // over-time guard (MASTER_PROMPT 10.4)

/** Local midnight, so "today" matches Evan's day, not UTC. */
const since = (): string => new Date(new Date().setHours(0, 0, 0, 0)).toISOString();

async function call(path: string, body?: unknown): Promise<FocusState> {
  const res = await fetch(path, body === undefined
    ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(body as object), since: since() }) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`Save failed (${res.status}). Check your connection and try again.`);
  return res.json();
}
export const loadFocus = (): Promise<FocusState> => call(`/api/focus?since=${encodeURIComponent(since())}`);

/** Host hooks from main.ts: draw a screen, and go back to Home. */
export interface FocusHost {
  show: (el: HTMLElement) => void;
  home: () => void;
  feedback: () => HTMLElement;
}

let tick: number | undefined;
const stopTick = () => {
  if (tick !== undefined) clearInterval(tick);
  tick = undefined;
};

function errorLine(): HTMLElement {
  return h("p", { class: "error", role: "alert" });
}

/** Wraps an action: one at a time, shows the error, returns the new state or null. */
function runner(err: HTMLElement) {
  let busy = false;
  return async (fn: () => Promise<FocusState>): Promise<FocusState | null> => {
    if (busy) return null;
    busy = true;
    err.textContent = "";
    try {
      return await fn();
    } catch (e) {
      err.textContent = (e as Error).message;
      return null;
    } finally {
      busy = false;
    }
  };
}

function topBar(host: FocusHost, label: string): HTMLElement {
  return h("div", { class: "top" },
    h("div", { class: "between kicker" },
      h("span", {}, label),
      h("span", { class: "row header-actions" },
        host.feedback(),
        h("button", { class: "btn text small", onclick: () => { location.hash = ""; host.home(); } }, "Home"))));
}

const touchedLine = (f: FocusState): string => {
  const n = f.touched_today.length;
  return n === 0 ? "Nothing started yet today." : n === 1 ? "Today: 1 thread." : `Today: ${n} threads.`;
};

// ---------- Home card ----------

/** "Your focus" card for Home: the 3 threads, their next steps, a Start for each, and today's count. */
export function focusCard(f: FocusState, host: FocusHost): HTMLElement {
  const go = (hash: string) => () => { location.hash = hash; };
  if (f.active) {
    return h("div", { class: "card gap-actions" },
      h("span", { class: "kicker amber" }, "In a focus session"),
      h("p", { class: "serif title-small" }, f.active.thread_name),
      h("p", { class: "muted step-detail" }, f.active.step),
      h("button", { class: "btn primary", onclick: go("#focus/session") }, "Back to it"));
  }
  const many = f.touched_today.length > f.cap;
  return h("div", { class: "card gap-normal" },
    h("div", { class: "between" },
      h("span", { class: "kicker amber" }, "Your focus"),
      h("button", { class: "btn text small edit-focus", onclick: go("#focus/pick") }, f.focus.length ? "Change" : "Pick 3")),
    f.focus.length
      ? f.focus.map((t) => h("div", { class: "row thread-row" },
          h("span", { class: "serif slot-number" }, t.slot),
          h("div", { class: "thread-copy" },
            h("span", { class: "thread-title" }, t.name),
            h("span", { class: "muted small" }, t.next_step ?? "No next step yet.")),
          h("button", { class: "btn start-thread", "aria-label": `Start ${t.name}`, onclick: go(`#focus/start/${t.id}`) }, "Start")))
      : h("p", { class: "muted helper" }, "Pick up to 3 threads. The rest wait on your Map, safe."),
    h("p", { class: many ? "small caution-text" : "small muted" },
      touchedLine(f), many ? " That is a lot of switching." : ""),
    many ? h("button", { class: "btn", onclick: go("#reset/switching") }, "Take a 3-minute reset") : null);
}

// ---------- Pick up to 3 ----------

function pickScreen(f: FocusState, host: FocusHost): HTMLElement {
  const chosen = f.focus.map((t) => t.id);
  const err = errorLine();
  const run = runner(err);
  const all = [...f.focus, ...f.others];
  const hint = h("p", { class: "muted small", role: "status" });
  const list = h("div", { class: "scroll" });
  const save = h("button", { class: "btn primary" }, "Save my focus");
  const draw = () => {
    hint.textContent = chosen.length >= f.cap ? `That is ${f.cap}. To add one, take one out first.` : `${chosen.length} of ${f.cap} picked.`;
    list.replaceChildren(...all.map((t) => {
      const on = chosen.includes(t.id);
      const full = !on && chosen.length >= f.cap;
      return h("button", {
        class: on ? "rank top7 focus-option" : "rank focus-option",
        role: "checkbox",
        "aria-checked": on ? "true" : "false",
        "aria-disabled": full ? "true" : "false",
        onclick: () => {
          if (on) chosen.splice(chosen.indexOf(t.id), 1);
          else if (!full) chosen.push(t.id);
          draw();
        },
      },
        h("span", { class: "n" }, on ? chosen.indexOf(t.id) + 1 : ""),
        h("i", { class: "dot focus-dot", "data-rating": t.rating }),
        h("span", { class: "thread-label" }, t.name));
    }));
  };
  save.addEventListener("click", async () => {
    if (await run(() => call("/api/focus/set", { ids: chosen }))) { location.hash = ""; host.home(); }
  });
  draw();
  return h("div", { class: "app-col" }, topBar(host, "Focus"),
    h("div", { class: "screen fade gap-normal" },
      h("h2", {}, "Pick your ", h("em", { class: "gold" }, "3")),
      h("p", { class: "muted helper" }, "These get your time this week. The rest wait on your Map. Nothing is lost."),
      hint, list, err, save));
}

// ---------- Start (warn, never block) ----------

function startScreen(f: FocusState, host: FocusHost, threadId: number): HTMLElement {
  const t = [...f.focus, ...f.others].find((x) => x.id === threadId);
  if (!t) return h("div", { class: "screen center" }, h("p", { class: "muted" }, "That thread is closed or gone."), h("button", { class: "btn", onclick: () => { location.hash = ""; host.home(); } }, "Home"));
  const err = errorLine();
  const run = runner(err);
  let minutes = 25;
  const inFocus = t.slot !== null;
  const others = f.touched_today.filter((x) => x.id !== t.id).length;
  const warnings: string[] = [];
  if (!inFocus) warnings.push(`${t.name} is not one of your ${f.cap}.`);
  if (others >= f.cap) warnings.push(`You have touched ${others} other threads today.`);
  if (f.active && f.active.thread_id !== t.id) warnings.push(`This ends your session on ${f.active.thread_name}.`);
  const step = h("textarea", { "aria-label": "The one step for this session", class: "step-entry" }) as HTMLTextAreaElement;
  step.value = t.next_step ?? "";
  const chips = h("div", { class: "chips", role: "radiogroup", "aria-label": "Minutes" },
    MINUTES.map((m) => {
      const c = h("button", { class: "chip", role: "radio", "aria-checked": m === minutes ? "true" : "false", onclick: () => {
        minutes = m;
        chips.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b === c ? "true" : "false"));
      } }, `${m} min`);
      return c;
    }));
  const start = async () => {
    if (await run(() => call("/api/focus/start", { thread_id: t.id, minutes, step: step.value }))) location.hash = "#focus/session";
  };
  return h("div", { class: "app-col" }, topBar(host, "Focus"),
    h("div", { class: "screen fade gap-compact" },
      h("span", { class: "kicker" }, t.domain),
      h("h2", { class: "title-thread" }, t.name),
      warnings.length
        ? h("div", { class: "note caution", role: "note" },
            h("span", { class: "kicker caution-text" }, "Before you start"),
            warnings.map((w) => h("p", { class: "above-tight" }, w)),
            h("p", { class: "muted small above-small" }, "You can start anyway. It is your call."))
        : null,
      // Section 9.2.6: before a work block on a stuck or stalled thread, offer a 90 s reset. Offer, never force.
      isHardThread(t)
        ? h("div", { class: "note", role: "note" },
            h("p", {}, "This one has been stuck. A 90 second reset first can make the start easier."),
            h("button", { class: "btn above-actions", onclick: () => void openMeditation("reset", { trigger: "hard_thread", allowSwitch: false }).catch(() => undefined) }, "90 s reset first"))
        : null,
      h("p", { class: "prompt" }, "The one step for this session:"),
      step,
      h("p", { class: "prompt" }, "How long?"),
      chips, err,
      h("button", { class: "btn primary push-down", onclick: start }, warnings.length ? "Start anyway" : "Start"),
      warnings.length && !inFocus && f.focus[0]
        ? h("button", { class: "btn", onclick: () => { location.hash = `#focus/start/${f.focus[0]!.id}`; } }, `Work on ${f.focus[0].name} instead`)
        : null));
}

// ---------- Session (body doubling) ----------

function ring(fraction: number, over: boolean): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const r = 108, c = 2 * Math.PI * r;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 240 240");
  svg.setAttribute("width", "240");
  svg.setAttribute("height", "240");
  svg.setAttribute("aria-hidden", "true");
  const mk = (stroke: string, dash: string, width: string) => {
    const el = document.createElementNS(ns, "circle");
    for (const [k, v] of Object.entries({ cx: "120", cy: "120", r: String(r), fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round", "stroke-dasharray": dash, transform: "rotate(-90 120 120)" })) el.setAttribute(k, v);
    return el;
  };
  svg.append(mk("var(--line)", "", "4"), mk(over ? "var(--stuck)" : "var(--amber)", `${Math.max(0.001, Math.min(1, fraction)) * c} ${c}`, "6"));
  svg.classList.add("focus-ring");
  return svg;
}

function sessionScreen(f: FocusState, host: FocusHost): HTMLElement {
  const s = f.active;
  if (!s) {
    queueMicrotask(() => { location.hash = ""; host.home(); });
    return h("div");
  }
  const err = errorLine();
  const run = runner(err);
  const started = new Date(s.started_at).getTime();
  const planned = s.planned_minutes * 60;
  let overAck = false;
  const clock = h("p", { class: "serif num focus-clock" });
  const sub = h("p", { class: "muted small" });
  const dial = h("div", { class: "focus-dial" });
  const guard = h("div", { class: "note", role: "status", hidden: true },
    h("p", {}, `You are ${OVER_MINUTES} minutes over. Keep going or switch?`),
    h("div", { class: "grid2 above-actions" },
      h("button", { class: "btn", onclick: () => { overAck = true; guard.hidden = true; } }, "Keep going"),
      h("button", { class: "btn primary", onclick: () => endPanel() }, "Wrap up")));
  const parked = h("p", { class: "muted small" }, s.parked_thoughts ? `${s.parked_thoughts} thought${s.parked_thoughts > 1 ? "s" : ""} parked. They wait 3 days in your idea inbox.` : "");
  const draw = () => {
    const el = Math.max(0, (Date.now() - started) / 1000);
    const left = planned - el;
    const mm = Math.floor(Math.abs(left) / 60), ss = Math.floor(Math.abs(left) % 60);
    clock.textContent = `${left < 0 ? "+" : ""}${mm}:${String(ss).padStart(2, "0")}`;
    sub.textContent = left < 0 ? "over the time you planned" : "left";
    dial.replaceChildren(ring(el / planned, left < 0), h("div", { class: "breath-orb orb-large" }));
    if (!overAck && el > planned + OVER_MINUTES * 60) guard.hidden = false;
  };
  const actions = h("div", { class: "bottom-actions" });
  const parkPanel = () => {
    actions.replaceChildren(sayMore({
      prompt: "New idea? Park it here. You stay on this.",
      context: "focus:park",
      onCancel: showActions,
      onText: async (text) => {
        // Crisis words: park nothing, stop the session's coaching, show care and 988.
        if (suggestsCrisis(text)) {
          stopTick();
          actions.replaceChildren(careCard(), h("button", { class: "btn text self-center", onclick: showActions }, "Back"));
          return true;
        }
        const nf = await run(() => call("/api/focus/park", { text, session_id: s.id }));
        if (!nf) return false;
        const n = nf.active?.parked_thoughts ?? 0;
        parked.textContent = `${n} thought${n > 1 ? "s" : ""} parked. They wait 3 days in your idea inbox.`;
        showActions();
        return true;
      },
    }));
  };
  const endPanel = () => {
    stopTick();
    guard.hidden = true;
    let outcome = "";
    const next = h("textarea", { "aria-label": "Next step", placeholder: "Next step is..." }) as HTMLTextAreaElement;
    const save = h("button", { class: "btn primary", disabled: true }, "Save and finish");
    const opts = h("div", { class: "grid3", role: "radiogroup", "aria-label": "How did it go?" },
      ([["done", "Done", "good"], ["moved", "Moved", "park"], ["stuck", "Stuck", "warn"]] as const).map(([k, label, cls]) => {
        const b = h("button", { class: `btn status ${cls}`, role: "radio", "aria-checked": "false", onclick: () => {
          outcome = k;
          opts.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", x === b ? "true" : "false"));
          save.removeAttribute("disabled");
        } }, label);
        return b;
      }));
    save.addEventListener("click", async () => {
      if (!outcome) return;
      if (await run(() => call("/api/focus/end", { session_id: s.id, outcome, next_step: next.value }))) { location.hash = ""; host.home(); }
    });
    actions.replaceChildren(
      h("p", { class: "prompt" }, "How did it go?"), opts,
      h("p", { class: "prompt" }, "Next step is:"), next, err, save,
      h("button", { class: "btn text self-center", onclick: () => { showActions(); tick = window.setInterval(draw, 1000); } }, "Back to the timer"));
  };
  const showActions = () => actions.replaceChildren(
    h("button", { class: "btn mic", onclick: parkPanel }, "Park a thought"),
    h("button", { class: "btn", onclick: () => { stopTick(); location.hash = "#reset/focus"; } }, "Pause and reset"),
    h("button", { class: "btn primary", onclick: endPanel }, "Finish session"));
  showActions();
  draw();
  stopTick();
  tick = window.setInterval(draw, 1000);
  return h("div", { class: "app-col" }, topBar(host, s.in_focus ? "Focus session" : "Focus session · outside your 3"),
    h("div", { class: "screen fade timer-screen" },
      h("h2", { class: "title-medium" }, s.thread_name),
      h("p", { class: "serif focus-quote" }, s.step),
      dial, clock, sub, guard, parked,
      h("div", { class: "fill-column" }, actions)));
}

// ---------- Router ----------

/** Draws the focus screen for the current hash. Returns false when the hash is not a focus route. */
export async function renderFocus(host: FocusHost): Promise<boolean> {
  const route = location.hash;
  const m = /^#focus\/(pick|session|start\/(\d+))$/.exec(route === "#focus" ? "#focus/pick" : route);
  if (!m) {
    stopTick();
    return false;
  }
  stopTick();
  let f: FocusState;
  try {
    f = await loadFocus();
  } catch (e) {
    host.show(h("div", { class: "screen center" }, h("p", { class: "error", role: "alert" }, (e as Error).message)));
    return true;
  }
  if (location.hash !== route) return true;
  if (m[1] === "pick") host.show(pickScreen(f, host));
  else if (m[1] === "session") host.show(sessionScreen(f, host));
  else host.show(startScreen(f, host, Number(m[2])));
  return true;
}
