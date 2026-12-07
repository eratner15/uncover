// Snap kit (M4 item 1, DBT STOP + TIPP). Under 60 seconds, from Home, Reset or the coach.
//   #snap  Stop ("Give me a second.") > Take a step back (one physiological sigh) > Observe (body signals,
//          optional words) > Proceed (one choice, optional TIPP) > caught.
// Counts catches, never failures. The note is crisis-checked here and on the server, then stored only encrypted.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { openProtocol } from "./calm";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { SNAP_CHOICES, SNAP_SIGNALS, STOCK_LINE, TIPP } from "../../src/shared/snap";

export interface SnapHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Draft = { kind: "about_to" | "after"; signals: Set<string>; choice: string | null; tipp: string | null; note: string; from: string; started: number };
let tick: number | undefined;
const stop = () => { if (tick !== undefined) clearInterval(tick); tick = undefined; };
const leave = () => { stop(); location.hash = ""; };

function frame(host: SnapHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Snap kit · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...children));
}
const big = (text: string) => h("p", { class: "serif", style: "font-size:34px;line-height:1.15" }, text);

function stepStop(host: SnapHost, from: string): void {
  stop();
  const d: Draft = { kind: "about_to", signals: new Set(), choice: null, tipp: null, note: "", from, started: Date.now() };
  const pick = (kind: Draft["kind"]) => () => { d.kind = kind; void stepBack(host, d); };
  host.show(frame(host, "Stop",
    big("Stop."),
    h("p", {}, "Do not answer yet. Say this out loud:"),
    h("p", { class: "card", style: "padding:16px;font-size:24px;text-align:center;border-color:var(--amber)" }, STOCK_LINE),
    h("button", { class: "btn primary", onclick: pick("about_to") }, "I'm about to snap"),
    h("button", { class: "btn", onclick: pick("after") }, "I already snapped")));
}

async function stepBack(host: SnapHost, d: Draft): Promise<void> {
  host.show(frame(host, "Step back", big("Step back."), h("p", { class: "muted" }, "Two slow sighs: two short breaths in through the nose, one long breath out.")));
  try {
    await openProtocol("physiological_sigh", { autoStart: true, askMood: false, allowSwitch: false, trigger: "manual", cycles: 2, closeOnFinish: true });
  } catch { /* the breath is optional; go on */ }
  if (location.hash.startsWith("#snap")) stepObserve(host, d);
}

function stepObserve(host: SnapHost, d: Draft): void {
  const chips = h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" },
    ...SNAP_SIGNALS.map((s) => {
      const b = h("button", { class: "btn", role: "checkbox", "aria-checked": "false", "data-signal": s.key, style: "min-height:52px" }, s.label);
      b.addEventListener("click", () => {
        if (d.signals.has(s.key)) d.signals.delete(s.key); else d.signals.add(s.key);
        const on = d.signals.has(s.key);
        b.setAttribute("aria-checked", String(on));
        b.style.borderColor = on ? "var(--amber)" : "";
        b.style.color = on ? "var(--amber)" : "";
      });
      return b;
    }));
  const slot = h("div", { style: "display:flex;flex-direction:column;gap:8px" });
  const talk = h("button", { class: "btn text small", style: "align-self:center" }, "Say what happened (optional)");
  talk.addEventListener("click", () => {
    talk.remove();
    slot.replaceChildren(sayMore({
      prompt: "What happened?", context: "snap", saveLabel: "Next", placeholder: "One or two lines. Only you see this.",
      onText: async (text) => {
        if (suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return true; }
        d.note = text;
        stepProceed(host, d);
        return true;
      },
    }));
  });
  host.show(frame(host, "Observe",
    big("Observe."),
    h("p", {}, "What does your body show? Tap what you notice."),
    chips, talk, slot,
    h("button", { class: "btn primary", onclick: () => stepProceed(host, d) }, "Next")));
}

function stepProceed(host: SnapHost, d: Draft): void {
  const lineBox = h("p", { class: "card", hidden: true, "aria-live": "polite", style: "padding:14px;font-size:20px;text-align:center;border-color:var(--amber)" });
  const done = h("button", { class: "btn primary", hidden: true }, "Done");
  const choices = SNAP_CHOICES.map((c) => {
    const b = h("button", { class: "btn", role: "radio", "aria-checked": "false", "data-choice": c.key, style: "text-align:left;justify-content:flex-start;padding:12px 14px" }, c.label);
    b.addEventListener("click", () => {
      d.choice = c.key;
      for (const x of choices) { const on = x === b; x.setAttribute("aria-checked", String(on)); x.style.borderColor = on ? "var(--amber)" : ""; }
      lineBox.textContent = `Say: "${c.line}"`;
      lineBox.hidden = false;
      done.hidden = false;
    });
    return b;
  });
  const timer = h("p", { class: "serif", role: "timer", "aria-live": "polite", style: "font-size:26px;text-align:center", hidden: true });
  const tipps = h("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
    ...TIPP.map((t) => h("button", { class: "btn small", "data-tipp": t.key, style: "min-height:44px", onclick: async () => {
      d.tipp = t.key;
      if (t.key === "paced_breath") { try { await openProtocol("4-7-8", { autoStart: true, askMood: false, allowSwitch: false, trigger: "manual", cycles: 3, closeOnFinish: true }); } catch { /* optional */ } return; }
      stop();
      let left = t.seconds;
      timer.hidden = false;
      timer.textContent = `${t.label}: ${left} s`;
      tick = window.setInterval(() => {
        left -= 1;
        timer.textContent = left > 0 ? `${t.label}: ${left} s` : "Good. Now pick one choice.";
        if (left <= 0) stop();
      }, 1000);
    } }, t.label)));
  done.addEventListener("click", () => void finish(host, d, done));
  host.show(frame(host, "Proceed",
    big("Proceed. One choice."),
    h("div", { role: "radiogroup", "aria-label": "One choice", style: "display:flex;flex-direction:column;gap:8px" }, ...choices),
    lineBox, done,
    h("p", { class: "kicker", style: "margin-top:6px" }, "Still hot? Cool the body first (optional)"),
    tipps, timer));
}

async function finish(host: SnapHost, d: Draft, btn: HTMLElement): Promise<void> {
  stop();
  btn.setAttribute("disabled", "");
  const seconds = Math.min(3600, Math.round((Date.now() - d.started) / 1000));
  let line = "Every pause counts.";
  try {
    const res = await fetch("/api/snap", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: d.kind, signals: [...d.signals], choice: d.choice, tipp: d.tipp, note: d.note || undefined, seconds, from: d.from }) });
    const b = (await res.json().catch(() => ({}))) as { line?: string; crisis?: Care };
    if (b.crisis) { host.show(frame(host, "Care", careCard(b.crisis))); return; }
    if (b.line) line = b.line;
  } catch { /* offline: the skill still worked; nothing else to do */ }
  host.show(frame(host, "Done",
    big(d.kind === "about_to" ? "You caught it." : "You stopped it from growing."),
    h("p", {}, d.kind === "about_to" ? "That pause is the skill. It gets faster each time." : "Stopping after a snap is a skill too. When you are calm, you can look at what led to it."),
    h("p", { class: "kicker amber" }, line),
    h("button", { class: "btn", onclick: () => { stop(); location.hash = "#chain/snap"; } }, d.kind === "about_to" ? "Look at the chain (2 min)" : "Look at what led to it (2 min)"),
    d.kind === "after" ? h("button", { class: "btn", onclick: () => { stop(); location.hash = "#repair/snap"; } }, "Draft a repair line") : null,
    h("button", { class: "btn", onclick: () => { stop(); location.hash = "#facts/snap"; } }, "Check the facts (1 min)"),
    h("p", { class: "small muted" }, "A CBT or DBT therapist can practice this with you, if you ever want that."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderSnap(host: SnapHost): boolean {
  const m = /^#snap(?:\/([a-z0-9_-]{1,30}))?\/?$/.exec(location.hash);
  if (!m) { stop(); return false; }
  stepStop(host, m[1] ?? "home");
  return true;
}
