// Repair helper (M4 item 4). #repair or #repair/<from>. Under 60 seconds:
//   1. What did you do? (one tap) and, if you want, what happened in one line.  2. Three short lines. Pick one, change
//   any word, then copy it to send yourself or say it out loud. Draft only: the app never sends anything.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { REPAIR_ACTS, type RepairAct } from "../../src/shared/repair";

export interface RepairHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: RepairHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Repair · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function stepWhat(host: RepairHost): void {
  let act: RepairAct = "snapped";
  const acts: HTMLElement[] = REPAIR_ACTS.map((a) => h("button", { class: "btn", role: "radio", "aria-checked": String(a.key === act), "data-act": a.key, style: "min-height:52px", onclick: () => {
    act = a.key;
    for (const b of acts) { const on = b.dataset.act === act; b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; b.style.color = on ? "var(--amber)" : ""; }
  } }, a.label));
  acts[0]!.style.borderColor = "var(--amber)";
  acts[0]!.style.color = "var(--amber)";
  const what = h("input", { type: "text", "aria-label": "What happened (optional)", placeholder: "What happened, in one line (optional)", maxlength: "300", style: field }) as HTMLInputElement;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const go = h("button", { class: "btn primary" }, "Draft it");
  go.addEventListener("click", async () => {
    const text = what.value.trim();
    if (suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return; }
    go.setAttribute("disabled", "");
    const r = await post<{ lines?: string[]; notice?: string | null; crisis?: Care }>("/api/repair", { act, what: text || undefined });
    if (!r?.lines && !r?.crisis) { go.removeAttribute("disabled"); status.textContent = "That did not work. Try again."; return; }
    if (r.crisis) { host.show(frame(host, "Care", careCard(r.crisis))); return; }
    stepPick(host, act, r.lines!, r.notice ?? null);
  });
  host.show(frame(host, "1 of 2",
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, "Repair it."),
    h("p", {}, "A short, plain repair matters more than a perfect one. What did you do?"),
    h("div", { role: "radiogroup", "aria-label": "What did you do", style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" }, ...acts),
    what, status, go));
}

function stepPick(host: RepairHost, act: RepairAct, lines: string[], notice: string | null): void {
  const box = h("textarea", { "aria-label": "Your repair line", rows: "3", style: field }) as HTMLTextAreaElement;
  box.value = lines[0] ?? "";
  const picks: HTMLElement[] = lines.map((l, i) => h("button", { class: "btn", role: "radio", "aria-checked": String(i === 0), "data-line": String(i), style: `text-align:left;justify-content:flex-start;padding:12px 14px;min-height:52px;${i === 0 ? "border-color:var(--amber)" : ""}`, onclick: () => {
    box.value = l;
    for (const b of picks) { const on = b.dataset.line === String(i); b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; }
  } }, l));
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const use = async (mode: "say" | "text") => {
    const line = box.value.trim();
    if (!line) { status.textContent = "Write a line first."; return; }
    if (suggestsCrisis(line)) { host.show(frame(host, "Care", careCard())); return; }
    if (mode === "text") {
      try { await navigator.clipboard.writeText(line); } catch { status.textContent = "Copy did not work. Select the text and copy it."; return; }
    }
    void post("/api/repair/used", { act, mode });
    stepDone(host, mode, line);
  };
  host.show(frame(host, "2 of 2",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Pick one. Change any word."),
    notice ? h("p", { class: "small muted" }, notice) : null,
    h("div", { role: "radiogroup", "aria-label": "Repair lines", style: "display:flex;flex-direction:column;gap:8px" }, ...picks),
    box, status,
    h("button", { class: "btn primary", onclick: () => void use("text") }, "Copy it, I will send it"),
    h("button", { class: "btn", onclick: () => void use("say") }, "I will say it"),
    h("p", { class: "small muted" }, "This app never sends anything. You choose if and when.")));
}

function stepDone(host: RepairHost, mode: "say" | "text", line: string): void {
  host.show(frame(host, "Done",
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, mode === "text" ? "Copied." : "Ready."),
    h("p", { class: "card", style: "padding:14px;font-size:20px;border-color:var(--amber)" }, line),
    h("p", {}, mode === "text" ? "Paste it in your messages when you are ready. Then let it be. You do not need a reply." : "Say it when you see them. Short is fine. Then let it be."),
    h("p", { class: "kicker amber" }, "Repair is part of the skill."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderRepair(host: RepairHost): boolean {
  if (!/^#repair(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  stepWhat(host);
  return true;
}
