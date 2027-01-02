// ASRS v1.1 Part A screener (M5 item 5; MASTER_PROMPT.md section 3.7). #asrs or #asrs/<from>. Optional. Six questions,
// one per screen. Always "screener, not a diagnosis". The result is saved only encrypted and shows only on the
// clinician summary he chooses to print or download.
import { h } from "./dom";
import { ASRS_LABEL, ASRS_NAME, ASRS_OPTIONS, ASRS_QUESTIONS } from "../../src/shared/asrs";

export interface AsrsHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
const leave = () => { location.hash = /^#asrs\/brain/.test(location.hash) ? "#brain" : ""; };

function frame(host: AsrsHost, kicker: string, ...kids: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, kicker),
        h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(), h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...kids));
}

function intro(host: AsrsHost): void {
  host.show(frame(host, "Screener",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "A 6-question ADHD screener"),
    h("p", { style: "font-weight:600" }, ASRS_LABEL),
    h("p", {}, `${ASRS_NAME}. Six questions about the last 6 months. About 1 minute.`),
    h("p", { class: "small muted" }, "Only a licensed clinician can do a full evaluation. The result is saved only encrypted and shows only on your clinician summary, which the app sends nowhere."),
    h("button", { class: "btn primary", onclick: () => ask(host, 0, []) }, "Start"),
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: leave }, "Not now")));
}

function ask(host: AsrsHost, i: number, answers: number[]): void {
  const q = ASRS_QUESTIONS[i];
  if (!q) { void finish(host, answers); return; }
  host.show(frame(host, `Question ${i + 1} of ${ASRS_QUESTIONS.length}`,
    h("p", { class: "small muted" }, "Over the last 6 months:"),
    h("h1", { class: "serif", style: "font-size:24px;line-height:1.25" }, q.text),
    h("div", { role: "group", "aria-label": "Answer", style: "display:flex;flex-direction:column;gap:10px" },
      ...ASRS_OPTIONS.map((o, k) => h("button", { class: "btn", onclick: () => ask(host, i + 1, [...answers.slice(0, i), k]) }, o))),
    i > 0 ? h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => ask(host, i - 1, answers.slice(0, i - 1)) }, "Back") : null));
}

async function finish(host: AsrsHost, answers: number[]): Promise<void> {
  host.show(frame(host, "Screener", h("p", { class: "muted", role: "status" }, "Saving...")));
  try {
    const res = await fetch("/api/asrs", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ answers }) });
    const r = (await res.json().catch(() => ({}))) as { marked?: number; line?: string; saved?: boolean; reason?: string };
    if (!res.ok || r.marked == null) throw new Error(r.reason ? `Could not save: ${r.reason}.` : `Save failed (${res.status}). Try again.`);
    host.show(frame(host, "Screener",
      h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, `${r.marked} of 6`),
      h("p", {}, r.line ?? ""),
      h("p", { class: "small muted" }, "A screener only says if a full evaluation is worth doing. A licensed clinician can do one, whatever the number."),
      h("p", { class: "small" }, r.saved ? "Saved, encrypted. It shows on your clinician summary." : "Not saved: the app has no encryption key yet."),
      h("button", { class: "btn", onclick: () => { location.hash = "#summary/asrs"; } }, "Open the clinician summary"),
      h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
  } catch (e) {
    host.show(frame(host, "Screener", h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => void finish(host, answers) }, "Try again")));
  }
}

export function renderAsrs(host: AsrsHost): boolean {
  if (!/^#asrs(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  intro(host);
  return true;
}
