// Behavioral activation (M4 item 8). #lift or #lift/<from>. Home shows the door only after two low mornings in a row.
//   1. One small thing that matters to you, not work (3 options from different areas, or your own).
//   2. "Go. 10 minutes." then "I did it" or "Not today". No follow-up, no nag, no score.
// The words of an own action stay on the phone. The app never sends anything to anyone.
import { h } from "./dom";
import { openMeditation } from "./calm/tools";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import type { ActivityKey } from "../../src/shared/activation";

export interface LiftHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Option = { key: ActivityKey; area: string; label: string };
const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: LiftHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `One small thing · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);
const send = (body: unknown) => fetch("/api/activation", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);

async function stepPick(host: LiftHost): Promise<void> {
  const r = await fetch("/api/activation", { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { offer: boolean; options: Option[] } | null;
  const options = r?.options ?? [];
  let picked: Option | null = null;
  const own = h("input", { type: "text", "aria-label": "Something else (not work)", placeholder: "Or your own (not work)", maxlength: "120", style: field }) as HTMLInputElement;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const btns: HTMLElement[] = options.map((o) => h("button", { class: "btn", role: "radio", "aria-checked": "false", "data-key": o.key, style: "text-align:left;justify-content:flex-start;padding:12px 14px;min-height:52px;display:flex;flex-direction:column;align-items:flex-start;gap:2px", onclick: () => {
    picked = o; own.value = ""; status.textContent = "";
    for (const b of btns) { const on = b.dataset.key === o.key; b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; }
  } }, h("span", { class: "kicker amber" }, o.area), h("span", {}, o.label)));
  own.addEventListener("input", () => { if (own.value.trim()) { picked = null; for (const b of btns) { b.setAttribute("aria-checked", "false"); b.style.borderColor = ""; } } });
  host.show(frame(host, "1 of 2",
    title("One small thing."),
    h("p", {}, r?.offer
      ? "Your last two mornings were low. That is a signal, not a failure. Low days shrink the world; one small thing that matters to you helps it grow back."
      : "One small thing that matters to you helps a low day. Not work."),
    h("div", { role: "radiogroup", "aria-label": "Small things", style: "display:flex;flex-direction:column;gap:8px" }, ...btns),
    own, status,
    h("button", { class: "btn primary", onclick: () => {
      const text = own.value.trim();
      if (text && suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return; }
      const choice: Option | null = text ? { key: "own", area: "Yours", label: text } : picked;
      if (!choice) { status.textContent = "Pick one, or write your own."; return; }
      void send({ status: "picked", key: choice.key });
      stepGo(host, choice);
    } }, "I will do it now"),
    h("button", { class: "btn", onclick: () => { void send({ status: "skipped" }); leave(); } }, "Not today"),
    // Section 9.2.4: low mood two days in a row, offer the settle. It does not answer the offer; he stays here.
    h("button", { class: "btn text", onclick: () => void openMeditation("settle", { trigger: "low_mood", allowSwitch: false }).catch(() => undefined) }, "Settle first: 3 minute meditation"),
    // M10 item 5 (spec 8.3): the Wins Wall on bad days. One optional tap, no score.
    h("p", { class: "small muted", style: "margin-top:6px;margin-bottom:-12px;text-align:center" }, "Proof you get things done."),
    h("a", { class: "btn text", href: "/wins", "data-lift": "wins", style: "display:flex;align-items:center;justify-content:center;text-decoration:none" }, "See your wins"),
    h("p", { class: "small muted" }, "If low days keep coming, tell someone you trust, or a clinician. That is a strong move, not a weak one.")));
}

function stepGo(host: LiftHost, o: Option): void {
  host.show(frame(host, "2 of 2",
    title("Go. 10 minutes."),
    h("p", { class: "card", style: "padding:14px;font-size:20px;border-color:var(--amber)" }, o.label),
    h("p", {}, "Do it before you feel like it. Motivation often comes after the action, not before."),
    h("button", { class: "btn primary", onclick: () => { void send({ status: "done", key: o.key }); stepDone(host); } }, "I did it"),
    h("button", { class: "btn", onclick: () => { void send({ status: "skipped", key: o.key }); leave(); } }, "Not today")));
}

function stepDone(host: LiftHost): void {
  host.show(frame(host, "Done",
    title("That counts."),
    h("p", {}, "You did one thing that matters to you on a low day. Notice how you feel now, without judging it."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderLift(host: LiftHost): boolean {
  if (!/^#lift(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  void stepPick(host);
  return true;
}
