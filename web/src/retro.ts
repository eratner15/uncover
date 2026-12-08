// Monthly retro (M5 item 4, MASTER_PROMPT.md section 10.8). #retro or #retro/<from>.
// This month against the three before it: what compounds, what leveled off, what to remove, one change.
// Removing a feature counts as progress. Outcomes only: no score, no streak.
import { h } from "./dom";
import { careCard, type Care } from "./care";

export interface RetroHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type Read = { compounds: string[]; plateaued: string[]; remove: string[]; one_change: { text: string; measure: string } | null; notebook: string };
type Month = { month: string; had_use: boolean; counts: Record<string, number>; calm_lift: number | null; late: number | null };
type Retro = { month: string; partial: boolean; months: Month[]; plain: Read; read: Read | null; read_source: string | null; curve: { total: number; line: string } | null };

const ROWS: Array<[string, string]> = [
  ["mornings", "Mornings launched"], ["evenings", "Evening reviews"], ["wins", "Wins"], ["closed", "Threads closed"],
  ["catches", "Snap kit catches"], ["focus_minutes", "Focus minutes"], ["on_time", "On-time switches"],
];
const leave = () => { location.hash = ""; };
const short = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
const long = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function frame(host: RetroHost, ...kids: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Monthly retro"),
        h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(), h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...kids));
}

function table(r: Retro): HTMLElement {
  const cell = "padding:6px 4px;text-align:right;font-variant-numeric:tabular-nums";
  return h("div", { class: "card", style: "padding:10px 12px;overflow-x:auto" },
    h("table", { class: "small", style: "width:100%;border-collapse:collapse" },
      h("caption", { class: "kicker", style: "text-align:left;padding-bottom:6px" }, "Month by month"),
      h("thead", {}, h("tr", {},
        h("th", { scope: "col", style: "text-align:left;padding:6px 4px" }, "Outcome"),
        ...r.months.map((m, i) => h("th", { scope: "col", style: `${cell};${i === r.months.length - 1 ? "color:var(--amber)" : ""}` }, short(m.month))))),
      h("tbody", {}, ...ROWS.map(([k, label]) => h("tr", { style: "border-top:1px solid var(--line)" },
        h("th", { scope: "row", style: "text-align:left;font-weight:400;padding:6px 4px" }, label),
        ...r.months.map((m) => h("td", { style: cell }, m.had_use ? String(m.counts[k] ?? 0) : "-")))))));
}

function section(title: string, lines: string[], empty: string): HTMLElement {
  return h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
    h("p", { class: "kicker" }, title),
    ...(lines.length ? lines.map((l) => h("p", { class: "small" }, l)) : [h("p", { class: "small muted" }, empty)]));
}

function view(host: RetroHost, r: Retro, read: Read, source: string, notice: string | null): void {
  const deeper = h("button", { class: "btn" }, "Get a deeper read");
  const status = h("p", { class: "small muted", role: "status" });
  deeper.addEventListener("click", async () => {
    deeper.setAttribute("disabled", "");
    status.textContent = "Your coach is reading the month. This can take a minute.";
    try {
      const res = await fetch("/api/retro/read", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ month: r.month }) });
      const b = (await res.json().catch(() => ({}))) as { read?: Read; source?: string; notice?: string | null; crisis?: Care };
      if (b.crisis) { host.show(frame(host, careCard(b.crisis))); return; }
      if (!res.ok || !b.read) throw new Error(`That did not work (${res.status}). Try again.`);
      view(host, r, b.read, b.source ?? "plain", b.notice ?? null);
    } catch (e) { status.textContent = (e as Error).message; deeper.removeAttribute("disabled"); }
  });
  host.show(frame(host,
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, `${long(r.month)}${r.partial ? ", so far" : ""}`),
    h("p", {}, "This month against the three before it. What compounds, what leveled off, what to remove."),
    notice ? h("p", { class: "small muted" }, notice) : null,
    table(r),
    r.curve ? h("button", { class: "btn text small", style: "align-self:flex-start;text-align:left", onclick: () => { location.hash = "#curve/retro"; } }, `Compounding Curve: ${r.curve.line}`) : null,
    section("What compounds", read.compounds, "Nothing clearly grew this month. That is data, not failure."),
    section("What leveled off", read.plateaued, "Nothing leveled off."),
    section("What to remove", read.remove, "Nothing to remove right now."),
    read.one_change
      ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px;border-color:var(--amber)" },
          h("p", { class: "kicker amber" }, "One change for next month"),
          h("p", {}, read.one_change.text),
          read.one_change.measure ? h("p", { class: "small muted" }, `Measure: ${read.one_change.measure}`) : null)
      : null,
    h("p", { class: "small muted" }, `${source === "coach" ? "The coach's read." : "A plain read from your numbers."} These are guesses. You decide. Removing a feature counts as progress.`),
    read.remove.length ? h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { location.hash = "#serving/retro"; } }, "Keep, change or drop your rituals") : null,
    source === "coach" ? null : deeper,
    status,
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { location.hash = "#summary/retro"; } }, "One-page summary for a clinician"),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderRetro(host: RetroHost): boolean {
  if (!/^#retro(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  host.show(frame(host, h("p", { class: "muted", role: "status" }, "Getting your month...")));
  void fetch("/api/retro", { credentials: "same-origin" }).then((res) => (res.ok ? res.json() : null)).then((r: Retro | null) => {
    if (!/^#retro/.test(location.hash)) return;
    if (!r) { host.show(frame(host, h("p", { role: "status" }, "That did not load. Try again."))); return; }
    view(host, r, r.read ?? r.plain, r.read_source ?? "plain", null);
  }).catch(() => host.show(frame(host, h("p", { role: "status" }, "That did not load. Try again."))));
  return true;
}
