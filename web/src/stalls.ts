// Stall Heatmap (M3 item 1, MASTER_PROMPT.md section 8.3): stalled threads by stall stage and domain.
//   #stalls   grid of stage x domain, tap a cell to see the threads, tap a thread to open its restart kit
import { h } from "./dom";
import { STAGE_LABEL, STAGE_LINE, type Stage } from "../../src/shared/stall";

export interface StallsHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type Cell = { stage: Stage; domain: string; threads: Array<{ id: number; name: string; idle_days: number; by: string | null }> };
export type StallView = { stages: Stage[]; domains: string[]; cells: Cell[]; max: number; total: number; line: string };

const SHORT: Record<string, string> = { "Joy+Revenue": "Joy" };
const days = (n: number) => (n === 0 ? "Today" : n === 1 ? "1 day idle" : `${n} days idle`);

function frame(host: StallsHost, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Uncover · Stalls"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: () => { location.hash = "#uncover"; } }, "Back")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

function screen(host: StallsHost, v: StallView): void {
  const detail = h("div", { style: "display:flex;flex-direction:column;gap:8px", "aria-live": "polite" });
  const pick = (c: Cell) => {
    detail.replaceChildren(
      h("p", { class: "small muted" }, `${c.domain}, stalls at ${STAGE_LABEL[c.stage].toLowerCase()}. I think ${c.threads.length === 1 ? "it stalls" : "they stall"} ${STAGE_LINE[c.stage]}.`),
      ...c.threads.map((t) => h("button", { class: "btn card-btn", style: "justify-content:space-between;text-align:left", onclick: () => { location.hash = `#restart/${t.id}`; } },
        h("span", { style: "font-weight:600" }, t.name),
        h("span", { class: "small", style: "color:var(--muted);flex:none" }, t.by === "evan" ? "You said stuck" : days(t.idle_days)))));
  };
  const grid = h("div", { role: "table", "aria-label": "Stalled threads by stage and domain", style: "display:grid;grid-template-columns:64px repeat(5,1fr);gap:4px;align-items:stretch" },
    h("div", { role: "row", style: "display:contents" },
      h("span", { role: "columnheader", class: "small muted", style: "align-self:end" }, ""),
      ...v.stages.map((s) => h("span", { role: "columnheader", class: "small muted", style: "text-align:center;font-size:12px" }, STAGE_LABEL[s]))),
    ...v.domains.map((d) => h("div", { role: "row", style: "display:contents" },
      h("span", { role: "rowheader", class: "small", style: "align-self:center;font-size:13px;color:var(--ink-2)" }, SHORT[d] ?? d),
      ...v.stages.map((s) => {
        const c = v.cells.find((x) => x.domain === d && x.stage === s)!;
        const n = c.threads.length;
        if (!n) return h("span", { role: "cell", "aria-label": `${d}, ${STAGE_LABEL[s]}: none`, style: "min-height:44px;border-radius:10px;border:1px solid var(--line-2)" });
        const pct = Math.round(12 + 28 * (n / Math.max(1, v.max)));
        return h("span", { role: "cell", style: "display:flex" },
          h("button", { class: "btn", "aria-label": `${d}, ${STAGE_LABEL[s]}: ${n} stalled`, style: `flex:1;min-height:44px;min-width:44px;padding:0;border-radius:10px;font-weight:600;background:color-mix(in oklab,var(--amber) ${pct}%,var(--card-2));color:var(--ink)`, onclick: () => pick(c) }, String(n)));
      }))));
  host.show(frame(host,
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.1" }, "Where things stall"),
    h("p", { class: "muted" }, v.line),
    v.total ? grid : null,
    v.total ? h("p", { class: "small muted" }, "A thread stalls after 14 days with no activity, or when you say it is stuck. Work on it and it moves again. Tap a square to see the threads.") : null,
    detail));
  const top = v.cells.filter((c) => c.threads.length).sort((a, b) => b.threads.length - a.threads.length)[0];
  if (top) pick(top);
}

export function renderStalls(host: StallsHost): boolean {
  const here = location.hash;
  if (!/^#stalls\/?$/.test(here)) return false;
  host.show(frame(host, h("p", { class: "muted", role: "status" }, "Loading...")));
  fetch("/api/stalls", { credentials: "same-origin" })
    .then((r) => { if (!r.ok) throw new Error(r.status === 401 ? "Your session ended. Reload the page to sign in again." : `That did not work (${r.status}). Try again.`); return r.json() as Promise<StallView>; })
    .then((v) => { if (location.hash === here) screen(host, v); })
    .catch((e: Error) => { if (location.hash === here) host.show(frame(host, h("p", { class: "error", role: "alert" }, e.message), h("button", { class: "btn", onclick: () => renderStalls(host) }, "Try again"))); });
  return true;
}
