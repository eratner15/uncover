// Compounding Curve (M5 item 1). #curve or #curve/<from>. One line that only goes up with real outcomes.
// Single series: no legend (the title names it), one 2px line, an end marker with a direct label, recessive grid,
// a crosshair tooltip on hover, and a table view (the keyboard and screen reader path). Text wears text tokens; the line carries the amber.
import { h } from "./dom";

export interface CurveHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type Curve = { points: Array<{ week: string; total: number }>; total: number; this_week: number; line: string; kinds: Array<{ key: string; label: string; count: number }> };

const NS = "http://www.w3.org/2000/svg";
const leave = () => { location.hash = ""; };
const svg = (tag: string, attrs: Record<string, string | number>, ...kids: Element[]) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
};
const weekLabel = (w: string) => new Date(`${w}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function chart(c: Curve): HTMLElement {
  const W = 342, H = 190, L = 34, R = 44, T = 14, B = 26;
  const pts = c.points;
  const max = Math.max(4, ...pts.map((p) => p.total));
  const top = Math.ceil(max / 4) * 4;
  const x = (i: number) => L + (pts.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (pts.length - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": `Compounding Curve: ${c.line}`, style: "display:block;overflow:visible" });
  for (const v of [0, top / 2, top]) {
    root.append(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--line)", "stroke-width": 1 }));
    root.append(svg("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", "font-size": 11, fill: "var(--muted)" }, document.createTextNode(String(v)) as unknown as Element));
  }
  root.append(svg("text", { x: x(0), y: H - 6, "text-anchor": pts.length === 1 ? "middle" : "start", "font-size": 11, fill: "var(--muted)" }, document.createTextNode(weekLabel(pts[0]!.week)) as unknown as Element));
  if (pts.length > 1) root.append(svg("text", { x: x(pts.length - 1), y: H - 6, "text-anchor": "end", "font-size": 11, fill: "var(--muted)" }, document.createTextNode("This week") as unknown as Element));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(" ");
  root.append(svg("path", { d, fill: "none", stroke: "var(--amber)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  const last = pts.length - 1;
  root.append(svg("circle", { cx: x(last), cy: y(pts[last]!.total), r: 4, fill: "var(--amber)", stroke: "var(--bg, #0E1626)", "stroke-width": 2 }));
  root.append(svg("text", { x: x(last) + 8, y: y(pts[last]!.total) + 4, "font-size": 13, "font-weight": 600, fill: "var(--ink)" }, document.createTextNode(String(c.total)) as unknown as Element));

  // Hover layer: a crosshair and a tooltip. Hit areas are full-height columns, wider than the line.
  const cross = svg("line", { y1: T, y2: H - B, stroke: "var(--muted)", "stroke-width": 1, "stroke-dasharray": "3 3", visibility: "hidden" });
  const dot = svg("circle", { r: 4, fill: "var(--amber)", visibility: "hidden" });
  root.append(cross, dot);
  const tip = h("div", { "aria-hidden": "true", class: "small tip", style: "position:absolute;top:0;left:0;pointer-events:none;padding:6px 10px;border-radius:10px;background:var(--card);border:1px solid var(--line);color:var(--ink);white-space:nowrap;visibility:hidden" });
  const wrap = h("div", { style: "position:relative" });
  const showAt = (i: number) => {
    cross.setAttribute("x1", String(x(i))); cross.setAttribute("x2", String(x(i))); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", String(x(i))); dot.setAttribute("cy", String(y(pts[i]!.total))); dot.setAttribute("visibility", "visible");
    tip.textContent = `Week of ${weekLabel(pts[i]!.week)}: ${pts[i]!.total}`;
    tip.style.visibility = "visible";
    const px = (x(i) / W) * wrap.clientWidth;
    tip.style.left = `${Math.max(0, Math.min(wrap.clientWidth - tip.offsetWidth, px - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(0, (y(pts[i]!.total) / H) * wrap.clientHeight - 44)}px`;
  };
  const hide = () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); tip.style.visibility = "hidden"; };
  const colW = pts.length === 1 ? W - L - R : (W - L - R) / (pts.length - 1);
  pts.forEach((p, i) => {
    // Pointer only; keyboard and screen reader users get the same numbers in the table view and the chart's label.
    const hit = svg("rect", { x: x(i) - colW / 2, y: T, width: colW, height: H - T - B, fill: "transparent", "aria-hidden": "true", "data-week": p.week });
    hit.addEventListener("pointerenter", () => showAt(i));
    hit.addEventListener("pointerleave", hide);
    root.append(hit);
  });
  wrap.append(root as unknown as HTMLElement, tip);
  return wrap;
}

async function load(host: CurveHost): Promise<void> {
  const c = await fetch("/api/curve", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Curve | null;
  const frame = (...kids: Array<HTMLElement | null>) => h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Compounding Curve"),
        h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(), h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...kids));
  if (!c) { host.show(frame(h("p", { role: "status" }, "That did not load. Try again."))); return; }
  const weeks = c.points;
  host.show(frame(
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, "It only goes up."),
    h("p", {}, c.line),
    h("div", { class: "card", style: "padding:14px 10px 8px" }, chart(c)),
    h("p", { class: "small muted" }, "Every check-in, evening review, win, closed thread and Snap kit catch adds one. A skipped day costs nothing: the line stays flat, it never drops."),
    h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" },
      ...c.kinds.map((k) => h("div", { class: "card", style: "padding:10px 12px;display:flex;flex-direction:column;gap:2px" },
        h("span", { style: "font-size:22px;font-weight:600" }, String(k.count)), h("span", { class: "small muted" }, k.label)))),
    h("details", {},
      h("summary", { style: "min-height:44px;display:flex;align-items:center;cursor:pointer" }, "Show as a table"),
      h("table", { class: "small", style: "width:100%;border-collapse:collapse" },
        h("thead", {}, h("tr", {}, h("th", { style: "text-align:left;padding:4px 0" }, "Week of"), h("th", { style: "text-align:right;padding:4px 0" }, "Total"))),
        h("tbody", {}, ...weeks.map((p) => h("tr", {}, h("td", { style: "padding:4px 0" }, weekLabel(p.week)), h("td", { style: "text-align:right;padding:4px 0" }, String(p.total))))))),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderCurve(host: CurveHost): boolean {
  if (!/^#curve(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  void load(host);
  return true;
}
