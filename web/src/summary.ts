// Clinician summary (M4 item 10). #summary or #summary/<from>. One page of patterns Evan can print or save as a PDF
// and bring to a clinician if he chooses. Patterns only: no thought records, notes or other words he wrote. Not a diagnosis.
// The app sends it nowhere; he decides who sees it.
import { h } from "./dom";

export interface SummaryHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type Summary = { from: string; to: string; days: number; sections: Array<{ title: string; lines: string[] }>; note: string; complete: boolean; screener?: string | null };

const leave = () => { location.hash = ""; };
const PRINT_CSS = `@media print {
  .no-print, .uc-install-hint { display: none !important; }
  html, body, .app, .app-col, .screen { background: #fff !important; color: #111 !important; box-shadow: none !important; }
  .summary-page { gap: 10px !important; } .summary-page * { color: #111 !important; border-color: #bbb !important; background: #fff !important; box-shadow: none !important; }
  @page { margin: 16mm; }
}`;

function ensurePrintCss(): void {
  if (document.getElementById("summary-print")) return;
  document.head.append(h("style", { id: "summary-print" }, PRINT_CSS));
}

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

async function load(host: SummaryHost, days: number): Promise<void> {
  const r = await fetch(`/api/summary?days=${days}`, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as Summary | null;
  const period = h("div", { role: "radiogroup", "aria-label": "Period", class: "row no-print", style: "gap:8px" },
    ...[30, 90].map((d) => h("button", { class: "btn small", role: "radio", "aria-checked": String(d === days), style: `min-height:44px;${d === days ? "border-color:var(--amber);color:var(--amber)" : ""}`, onclick: () => void load(host, d) }, `Last ${d} days`)));
  const body = !r
    ? [h("p", { role: "status" }, "That did not load. Try again.")]
    : [
      h("p", { class: "small muted" }, `${fmt(r.from)} to ${fmt(r.to)}`),
      ...r.sections.map((s) => h("section", { class: "card", style: "padding:14px;display:flex;flex-direction:column;gap:6px" },
        h("h2", { style: "font-size:17px;font-weight:600;margin:0" }, s.title),
        h("ul", { style: "margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px" }, ...s.lines.map((l) => h("li", {}, l))))),
      r.screener
        ? h("section", { class: "card", style: "padding:14px;display:flex;flex-direction:column;gap:6px" },
            h("h2", { style: "font-size:17px;font-weight:600;margin:0" }, "Screener"),
            h("ul", { style: "margin:0;padding-left:18px" }, h("li", {}, r.screener)))
        : h("button", { class: "btn text small no-print", style: "align-self:flex-start;text-align:left", onclick: () => { location.hash = "#asrs/summary"; } }, "Optional: take the 6-question ADHD screener"),
      r.complete ? null : h("p", { class: "small", style: "color:var(--amber)" }, "Some patterns are missing: the app has no encryption key yet, so it cannot read the catch log, mood or feelings."),
      h("p", { class: "small muted" }, r.note),
    ];
  host.show(h("div", { class: "app-col" },
    h("div", { class: "top no-print" },
      h("div", { class: "between kicker" },
        h("span", {}, "Clinician summary"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade summary-page", style: "gap:14px" },
      h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Patterns for a clinician"),
      h("p", { class: "no-print" }, "One page to bring to a therapist or doctor, if you choose. Patterns only. Nothing you wrote is on it. The app sends it nowhere."),
      period,
      ...body,
      h("button", { class: "btn primary no-print", onclick: () => window.print() }, "Print or save as PDF"),
      h("a", { class: "btn no-print", href: `/api/summary/export?days=${days}`, download: "", style: "display:flex;align-items:center;justify-content:center;text-decoration:none" }, "Download as a text file"),
      h("button", { class: "btn no-print", onclick: leave }, "Back to Home"))));
}

export function renderSummary(host: SummaryHost): boolean {
  if (!/^#summary(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  ensurePrintCss();
  void load(host, 30);
  return true;
}
