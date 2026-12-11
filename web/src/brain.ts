// First Uncover chapter 5 "Your days and your brain" (M9 items 2 and 3; MASTER_PROMPT.md section 7.3).
// #brain or #brain/uncover. A hub with six short parts, each saved on its own: the weekday and travel Day Rings,
// the energy curve (one finger), the transition cards, the behavior cards and the tools sweep, plus the ASRS
// screener link. Every drag has a tap or select way too. Parts are stored only encrypted on the server.
import { h } from "./dom";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import {
  BEHAVIORS, BEHAVIOR_SCALE, ENERGY_FROM, ENERGY_POINTS, ENERGY_TO, RING_KINDS, SLOTS, TRANSITIONS,
  arcLine, emptyProfile, emptyRing, energyFromBlocks, energyFromSamples, energyLine, hourTime, paintBetween, paintForward,
  ringArcs, ringTotals, slotAtAngle, slotTime, type BrainProfile, type Part, type Ring, type RingKind,
} from "../../src/shared/brain";

export interface BrainHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type State = { can_save: boolean; profile: BrainProfile; tools: string[] };

const NS = "http://www.w3.org/2000/svg";
const svg = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const leave = () => { location.hash = /^#brain\/uncover/.test(location.hash) ? "#uncover" : ""; };

function frame(host: BrainHost, kicker: string, onBack: (() => void) | null, ...kids: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, kicker),
        h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(),
          h("button", { class: "btn text small", onclick: onBack ?? leave }, onBack ? "Back" : "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...kids));
}

async function load(): Promise<State | null> {
  const r = await fetch("/api/brain", { credentials: "same-origin" }).catch(() => null);
  if (!r || !r.ok) return null;
  return (await r.json()) as State;
}

async function savePart(host: BrainHost, st: State, part: Part, data: unknown, msg: HTMLElement): Promise<void> {
  msg.className = "small muted";
  msg.textContent = "Saving...";
  const r = await fetch(`/api/brain/${part}`, { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ data }) }).catch(() => null);
  const b = (r ? await r.json().catch(() => ({})) : {}) as { saved?: boolean; profile?: BrainProfile };
  if (!r || !r.ok) { msg.className = "error"; msg.textContent = r?.status === 401 ? "Your session ended. Reload to sign in again." : "Not saved. Check your connection and try again."; return; }
  if (!b.saved) { msg.className = "error"; msg.textContent = "Not saved: the app has no encryption key yet."; return; }
  if (b.profile) st.profile = b.profile;
  hub(host, st, "Saved.");
}

// ---------- Hub ----------

function door(title: string, line: string, onclick: () => void): HTMLElement {
  return h("button", { class: "btn", style: "display:flex;justify-content:flex-start;text-align:left;padding:14px 16px;min-height:72px", onclick },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0" },
      h("span", { style: "font-weight:600;font-size:17px" }, title),
      h("span", { class: "small", style: "color:var(--muted)" }, line)));
}

const ringDoorLine = (r: Ring | null, empty: string) => {
  if (!r) return empty;
  return ringTotals(r).map((t) => `${t.label} ${t.hours} h`).join(", ");
};

function hub(host: BrainHost, st: State, note: string | null = null): void {
  const p = st.profile;
  const rated = p.behaviors ? Object.keys(p.behaviors).length : 0;
  host.show(frame(host, "Uncover", null,
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Your days and your brain"),
    h("p", { class: "muted" }, "Short parts. Do any of them, in any order. Each part saves on its own. The coach reads what you save."),
    note ? h("p", { class: "small", role: "status" }, note) : null,
    st.can_save ? null : h("p", { class: "error", role: "alert" }, "The app has no encryption key yet, so nothing saves."),
    todayCard(),
    door("Your typical weekday", ringDoorLine(p.weekday_ring, "Paint it on a 24-hour ring"), () => ringEditor(host, st, "weekday_ring")),
    door("A travel day", ringDoorLine(p.travel_ring, "The same ring, for a day you fly"), () => ringEditor(host, st, "travel_ring")),
    door("Your energy across the day", p.energy ? (energyLine(p.energy) ?? "Saved") : "Draw it with one finger", () => energyEditor(host, st)),
    door("Transitions that hurt", p.transitions ? (p.transitions.length ? `${p.transitions.length} picked` : "None picked") : "Pick the ones that hurt", () => transitionsEditor(host, st)),
    door("Your ADHD patterns", rated ? `${rated} of ${BEHAVIORS.length} rated` : `Rate ${BEHAVIORS.length} patterns, 1 to 5`, () => behaviorsEditor(host, st)),
    door("Tools you started", st.tools.length ? st.tools.slice(0, 3).join(", ") + (st.tools.length > 3 ? ` and ${st.tools.length - 3} more` : "") : "Apps, tools or habits you tried", () => toolsEditor(host, st)),
    door("ADHD screener (optional)", "6 questions. A screener, not a diagnosis", () => { location.hash = "#asrs/brain"; })));
}

// ---------- Today against the plan (M11 item 2) ----------

type Today = { travel: boolean; weekend: boolean; now_min: number; planned: Ring | null; actual: Ring; actual_min: number; line: string };

/** Outer ring: the plan (deep work bright, the rest faint). Inner ring: today's focus sessions. A hand marks now. */
function todayRing(t: Today): SVGElement {
  const label = `${t.travel ? "Travel day" : "Today"}: the outer ring is your plan, the inner ring is the deep work you logged.`;
  const root = svg("svg", { viewBox: "-160 -160 320 320", width: "100%", role: "img", "aria-label": label, style: "display:block;max-width:220px;margin:0 auto" });
  for (let i = 0; i < SLOTS; i++) {
    const k = t.planned?.[i] ?? null;
    root.append(svg("path", { d: segPath(i, 150, 118), fill: kindFill(k), "fill-opacity": k && k !== "deep" ? 0.35 : 1, stroke: "var(--bg)", "stroke-width": 2 }));
    root.append(svg("path", { d: segPath(i, 110, 82), fill: t.actual[i] === "deep" ? "var(--ring-deep)" : "var(--ring-empty)", stroke: "var(--bg)", "stroke-width": 2 }));
  }
  const [x, y] = polar(150, (t.now_min / 1440) * SLOTS);
  root.append(svg("line", { x1: 0, y1: 0, x2: x.toFixed(1), y2: y.toFixed(1), stroke: "var(--ink)", "stroke-width": 2, "stroke-linecap": "round" }));
  return root;
}

/** Loads on its own, so the hub never waits for it. Shows only when there is a plan or logged deep work. */
function todayCard(): HTMLElement {
  const card = h("div", { class: "card", "data-brain-today": "", hidden: "", style: "display:flex;flex-direction:column;gap:10px;padding:14px" });
  void fetch("/api/brain/today", { credentials: "same-origin" })
    .then((r) => (r.ok ? (r.json() as Promise<Today>) : null))
    .then((t) => {
      if (!t || (!t.planned && !t.actual_min)) return;
      card.replaceChildren(...[
        h("p", { class: "kicker" }, t.travel ? "Travel day against your plan" : "Today against your plan"),
        t.planned ? todayRing(t) : null,
        h("p", { class: "small" }, t.line)].filter((x): x is HTMLElement | SVGElement => !!x));
      card.hidden = false;
    })
    .catch(() => { /* the card is extra; the hub works without it */ });
  return card;
}

// ---------- Day Ring ----------

const R_OUT = 140, R_IN = 92;
const polar = (r: number, slot: number) => {
  const a = (slot / SLOTS) * 2 * Math.PI;
  return [r * Math.sin(a), -r * Math.cos(a)] as const;
};
function segPath(slot: number, rOut = R_OUT, rIn = R_IN): string {
  const [x1, y1] = polar(rOut, slot), [x2, y2] = polar(rOut, slot + 1);
  const [x3, y3] = polar(rIn, slot + 1), [x4, y4] = polar(rIn, slot);
  const f = (n: number) => n.toFixed(2);
  return `M${f(x1)} ${f(y1)}A${rOut} ${rOut} 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${rIn} ${rIn} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}
const kindFill = (k: RingKind | null) => (k ? `var(--ring-${k})` : "var(--ring-empty)");

function ringEditor(host: BrainHost, st: State, part: "weekday_ring" | "travel_ring"): void {
  let ring: Ring = (st.profile[part] ?? emptyRing()).slice();
  let brush: RingKind | null = "sleep";
  const title = part === "weekday_ring" ? "Your typical weekday" : "A travel day";

  const root = svg("svg", { viewBox: "-160 -160 320 320", width: "100%", role: "img", "aria-label": `${title}: a 24-hour ring. Midnight is at the top.`, style: "display:block;max-width:340px;margin:0 auto;touch-action:none;user-select:none;-webkit-user-select:none" });
  const segs: SVGElement[] = [];
  for (let i = 0; i < SLOTS; i++) {
    const s = svg("path", { d: segPath(i), fill: kindFill(ring[i] ?? null), stroke: "var(--bg)", "stroke-width": 2 });
    segs.push(s);
    root.append(s);
  }
  for (const [slot, label] of [[0, "midnight"], [12, "6 AM"], [24, "noon"], [36, "6 PM"]] as const) {
    const [x, y] = polar(R_IN - 16, slot);
    const t = svg("text", { x: x.toFixed(1), y: (y + 4).toFixed(1), "text-anchor": "middle", "font-size": 12, fill: "var(--muted)" });
    t.textContent = label;
    root.append(t);
  }
  const center = svg("text", { x: 0, y: 6, "text-anchor": "middle", "font-size": 15, fill: "var(--ink)", "font-weight": 600 });
  root.append(center);

  const list = h("ul", { class: "small", style: "margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px", "aria-live": "polite" });
  const msg = h("p", { class: "small muted", role: "status" });
  const refresh = () => {
    ring.forEach((k, i) => segs[i]!.setAttribute("fill", kindFill(k)));
    const arcs = ringArcs(ring);
    list.replaceChildren(...(arcs.length ? arcs.map((a) => h("li", {}, arcLine(a))) : [h("li", { class: "muted" }, "Nothing painted yet.")]));
    const total = ring.filter(Boolean).length / 2;
    center.textContent = `${total} of 24 h`;
  };

  // Brush chips: one radio group, five kinds and Erase.
  const chips: HTMLElement[] = [];
  const pick = (k: RingKind | null) => { brush = k; chips.forEach((c) => c.setAttribute("aria-checked", String(c.dataset.k === (k ?? "erase")))); };
  for (const k of [...RING_KINDS.map((x) => x.key), null] as Array<RingKind | null>) {
    const label = k ? RING_KINDS.find((x) => x.key === k)!.label : "Erase";
    const c = h("button", { class: "chip", role: "radio", "aria-checked": String(k === brush), "data-k": k ?? "erase", onclick: () => pick(k) },
      h("span", { "aria-hidden": "true", style: `display:inline-block;width:12px;height:12px;border-radius:4px;margin-right:8px;vertical-align:-1px;background:${k ? kindFill(k) : "transparent"};border:${k ? "0" : "1px dashed var(--muted)"}` }), label);
    chips.push(c);
  }

  // Drag to paint. Each move paints the shorter way from the last slot, so a fast finger leaves no gaps.
  let last: number | null = null;
  const slotAt = (e: PointerEvent) => {
    const box = root.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2), y = e.clientY - (box.top + box.height / 2);
    return slotAtAngle(Math.atan2(x, -y));
  };
  root.addEventListener("pointerdown", (e) => {
    (root as unknown as Element).setPointerCapture?.(e.pointerId);
    last = slotAt(e);
    ring = paintBetween(ring, brush, last, last);
    center.textContent = slotTime(last);
    ring.forEach((k, i) => segs[i]!.setAttribute("fill", kindFill(k)));
  });
  root.addEventListener("pointermove", (e) => {
    if (last === null) return;
    const s = slotAt(e);
    if (s === last) return;
    ring = paintBetween(ring, brush, last, s);
    last = s;
    center.textContent = slotTime(s);
    ring.forEach((k, i) => segs[i]!.setAttribute("fill", kindFill(k)));
  });
  const end = () => { if (last !== null) { last = null; refresh(); } };
  root.addEventListener("pointerup", end);
  root.addEventListener("pointercancel", end);

  // The no-drag way: kind, from, to.
  const timeSelect = (id: string, label: string, value: number) => {
    const sel = h("select", { id, class: "input", style: "min-height:48px" }, ...Array.from({ length: SLOTS }, (_, i) => h("option", { value: i, selected: i === value }, slotTime(i)))) as HTMLSelectElement;
    return { sel, el: h("div", { style: "display:flex;flex-direction:column;gap:4px;flex:1" }, h("label", { for: id, class: "small" }, label), sel) };
  };
  const kindSel = h("select", { id: "ring-kind", class: "input", style: "min-height:48px" }, ...RING_KINDS.map((k) => h("option", { value: k.key }, k.label)), h("option", { value: "" }, "Erase")) as HTMLSelectElement;
  const from = timeSelect("ring-from", "From", 46), to = timeSelect("ring-to", "To", 14);
  const byTime = h("details", {},
    h("summary", { style: "min-height:44px;display:flex;align-items:center;color:var(--amber);cursor:pointer" }, "Set times instead of dragging"),
    h("div", { style: "display:flex;flex-direction:column;gap:10px;padding-top:8px" },
      h("div", { style: "display:flex;flex-direction:column;gap:4px" }, h("label", { for: "ring-kind", class: "small" }, "Part of the day"), kindSel),
      h("div", { class: "row", style: "gap:10px" }, from.el, to.el),
      h("button", { class: "btn", onclick: () => {
        const a = Number(from.sel.value), b = Number(to.sel.value);
        if (a === b) { msg.textContent = "Pick two different times."; return; }
        ring = paintForward(ring, (kindSel.value || null) as RingKind | null, a, (b + SLOTS - 1) % SLOTS);
        msg.textContent = "";
        refresh();
      } }, "Add to the ring")));

  const copyWeekday = part === "travel_ring" && st.profile.weekday_ring
    ? h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { ring = st.profile.weekday_ring!.slice(); refresh(); } }, "Start from my weekday")
    : null;

  host.show(frame(host, "Your days", () => hub(host, st),
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15" }, title),
    h("p", { class: "muted" }, "Pick one, then drag around the ring. Midnight is at the top. Rough is fine."),
    h("div", { class: "chips", role: "radiogroup", "aria-label": "What to paint" }, ...chips),
    root as unknown as HTMLElement,
    copyWeekday,
    list,
    byTime,
    msg,
    h("button", { class: "btn primary", onclick: () => {
      if (!ring.some(Boolean)) { msg.textContent = "Paint at least one part of the day first."; return; }
      void savePart(host, st, part, ring, msg);
    } }, "Save"),
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { ring = emptyRing(); refresh(); } }, "Clear the ring")));
  refresh();
}

// ---------- Energy curve ----------

const EW = 320, EH = 200, EL = 40, ER = 12, ET = 12, EB = 28;
const ex = (hour: number) => EL + ((hour - ENERGY_FROM) / (ENERGY_TO - ENERGY_FROM)) * (EW - EL - ER);
const ey = (level: number) => ET + (1 - level / 100) * (EH - ET - EB);

function energyEditor(host: BrainHost, st: State): void {
  let curve: number[] | null = st.profile.energy ? st.profile.energy.slice() : null;
  const root = svg("svg", { viewBox: `0 0 ${EW} ${EH}`, width: "100%", role: "img", "aria-label": "Energy across the day, 6 AM to midnight", style: "display:block;touch-action:none;user-select:none;-webkit-user-select:none;background:var(--card-2);border-radius:14px" });
  for (const [lvl, label] of [[100, "High"], [50, ""], [0, "Low"]] as const) {
    root.append(svg("line", { x1: EL, x2: EW - ER, y1: ey(lvl), y2: ey(lvl), stroke: "var(--line)", "stroke-width": 1 }));
    if (label) { const t = svg("text", { x: EL - 6, y: ey(lvl) + 4, "text-anchor": "end", "font-size": 11, fill: "var(--muted)" }); t.textContent = label; root.append(t); }
  }
  for (const hr of [6, 12, 18, 24]) {
    const t = svg("text", { x: ex(hr), y: EH - 8, "text-anchor": hr === 6 ? "start" : hr === 24 ? "end" : "middle", "font-size": 11, fill: "var(--muted)" });
    t.textContent = hourTime(hr);
    root.append(t);
  }
  const area = svg("path", { d: "", fill: "var(--amber)", opacity: 0.12 });
  const line = svg("path", { d: "", fill: "none", stroke: "var(--amber)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
  const ink = svg("path", { d: "", fill: "none", stroke: "var(--amber)", "stroke-width": 3, opacity: 0.6, "stroke-linecap": "round", "stroke-linejoin": "round" });
  root.append(area, line, ink);
  const said = h("p", { "aria-live": "polite" });
  const msg = h("p", { class: "small muted", role: "status" });

  const draw = () => {
    ink.setAttribute("d", "");
    if (!curve) { line.setAttribute("d", ""); area.setAttribute("d", ""); said.textContent = "Nothing drawn yet."; return; }
    const pts = curve.map((v, i) => `${ex(ENERGY_FROM + i).toFixed(1)} ${ey(v).toFixed(1)}`);
    line.setAttribute("d", `M${pts.join("L")}`);
    area.setAttribute("d", `M${ex(ENERGY_FROM)} ${ey(0)}L${pts.join("L")}L${ex(ENERGY_TO)} ${ey(0)}Z`);
    said.textContent = energyLine(curve) ?? "";
  };

  let samples: Array<{ hour: number; level: number }> | null = null;
  const toData = (e: PointerEvent) => {
    const box = root.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * EW, sy = ((e.clientY - box.top) / box.height) * EH;
    return { hour: ENERGY_FROM + ((sx - EL) / (EW - EL - ER)) * (ENERGY_TO - ENERGY_FROM), level: (1 - (sy - ET) / (EH - ET - EB)) * 100, sx, sy };
  };
  let inkD = "";
  root.addEventListener("pointerdown", (e) => {
    (root as unknown as Element).setPointerCapture?.(e.pointerId);
    const d = toData(e);
    samples = [{ hour: d.hour, level: d.level }];
    inkD = `M${d.sx.toFixed(1)} ${d.sy.toFixed(1)}`;
    ink.setAttribute("d", inkD);
  });
  root.addEventListener("pointermove", (e) => {
    if (!samples) return;
    const d = toData(e);
    samples.push({ hour: d.hour, level: d.level });
    inkD += `L${d.sx.toFixed(1)} ${d.sy.toFixed(1)}`;
    ink.setAttribute("d", inkD);
  });
  const end = () => {
    if (!samples) return;
    const c = energyFromSamples(samples);
    samples = null;
    if (c) { curve = c; msg.textContent = ""; } else msg.textContent = "Draw a longer line, across at least an hour.";
    draw();
  };
  root.addEventListener("pointerup", end);
  root.addEventListener("pointercancel", end);

  // The no-drawing way: six 3-hour blocks, Low, Medium or High.
  const BLOCKS = [6, 9, 12, 15, 18, 21];
  const blockLevel = (i: number) => {
    if (!curve) return 50;
    const v = curve[Math.min(ENERGY_POINTS - 1, i * 3 + 1)] ?? 50;
    return v >= 67 ? 80 : v <= 33 ? 20 : 50;
  };
  const sels = BLOCKS.map((hr, i) => {
    const id = `energy-b${i}`;
    const sel = h("select", { id, class: "input", style: "min-height:48px" },
      ...[[20, "Low"], [50, "Medium"], [80, "High"]].map(([v, l]) => h("option", { value: v!, selected: v === blockLevel(i) }, String(l)))) as HTMLSelectElement;
    return { sel, el: h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:10px" }, h("label", { for: id, class: "small" }, `${hourTime(hr)} to ${hourTime(hr + 3)}`), h("div", { style: "width:140px;flex:none" }, sel)) };
  });
  const blocks = h("details", {},
    h("summary", { style: "min-height:44px;display:flex;align-items:center;color:var(--amber);cursor:pointer" }, "Pick by time blocks instead"),
    h("div", { style: "display:flex;flex-direction:column;gap:8px;padding-top:8px" }, ...sels.map((s) => s.el),
      h("button", { class: "btn", onclick: () => { curve = energyFromBlocks(sels.map((s) => Number(s.sel.value))); msg.textContent = ""; draw(); } }, "Use these")));

  host.show(frame(host, "Your days", () => hub(host, st),
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15" }, "Your energy across the day"),
    h("p", { class: "muted" }, "On a usual weekday, draw one line with your finger, from morning to night. Higher means more energy."),
    root as unknown as HTMLElement,
    said,
    blocks,
    msg,
    h("button", { class: "btn primary", onclick: () => {
      if (!curve) { msg.textContent = "Draw the line first."; return; }
      void savePart(host, st, "energy", curve, msg);
    } }, "Save")));
  draw();
}

// ---------- Transition cards ----------

function transitionsEditor(host: BrainHost, st: State): void {
  const picked = new Set(st.profile.transitions ?? []);
  const msg = h("p", { class: "small muted", role: "status" });
  const cards = TRANSITIONS.map((t) => {
    const b = h("button", { class: "chip", "aria-pressed": String(picked.has(t.key)), style: "min-height:48px", onclick: () => {
      if (picked.has(t.key)) picked.delete(t.key); else picked.add(t.key);
      b.setAttribute("aria-pressed", String(picked.has(t.key)));
    } }, t.label);
    return b;
  });
  host.show(frame(host, "Your brain", () => hub(host, st),
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15" }, "Which transitions hurt?"),
    h("p", { class: "muted" }, "Pick all that are hard for you. The coach plans more help around these."),
    h("div", { class: "chips", role: "group", "aria-label": "Transitions" }, ...cards),
    msg,
    h("button", { class: "btn primary", onclick: () => void savePart(host, st, "transitions", [...picked], msg) }, picked.size ? "Save" : "Save")));
}

// ---------- Behavior cards ----------

function behaviorsEditor(host: BrainHost, st: State): void {
  const ratings: Record<string, number> = { ...(st.profile.behaviors ?? {}) };
  const msg = h("p", { class: "small muted", role: "status" });
  const rows = BEHAVIORS.map((b) => {
    const btns: HTMLElement[] = [];
    const set = (n: number) => { ratings[b.key] = n; btns.forEach((x, i) => x.setAttribute("aria-checked", String(i + 1 === n))); };
    for (let n = 1; n <= 5; n++) {
      btns.push(h("button", { class: "chip", role: "radio", "aria-checked": String(ratings[b.key] === n), "aria-label": `${n}, ${BEHAVIOR_SCALE[n - 1]}`, style: "min-width:48px;padding:0;display:inline-flex;align-items:center;justify-content:center", onclick: () => set(n) }, String(n)));
    }
    const id = `beh-${b.key}`;
    return h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
      h("p", { id, style: "font-weight:600;margin:0" }, b.label),
      h("p", { class: "small muted", style: "margin:0" }, b.hint),
      h("div", { role: "radiogroup", "aria-labelledby": id, style: "display:flex;gap:6px;flex-wrap:wrap" }, ...btns));
  });
  host.show(frame(host, "Your brain", () => hub(host, st),
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15" }, "Your ADHD patterns"),
    h("p", { class: "muted" }, `How often does each one show up for you? 1 is ${BEHAVIOR_SCALE[0].toLowerCase()}, 5 is ${BEHAVIOR_SCALE[4].toLowerCase()}. Skip any you are not sure of.`),
    ...rows,
    msg,
    h("button", { class: "btn primary", onclick: () => {
      if (!Object.keys(ratings).length) { msg.textContent = "Rate at least one first."; return; }
      void savePart(host, st, "behaviors", ratings, msg);
    } }, "Save")));
}

// ---------- Tools sweep ----------

function toolsEditor(host: BrainHost, st: State): void {
  const msg = h("p", { class: "small muted", role: "status" });
  const area = h("textarea", { id: "tools-in", class: "input", rows: 4, style: "min-height:110px;padding:12px", placeholder: "For example: Todoist, a paper planner, morning walks" }) as HTMLTextAreaElement;
  const list = () => (st.tools.length ? h("ul", { style: "margin:0;padding-left:18px" }, ...st.tools.map((t) => h("li", {}, t))) : h("p", { class: "small muted" }, "None named yet."));
  let shown = list();
  const add = async () => {
    const text = area.value.trim();
    if (!text) { msg.textContent = "Type at least one tool."; return; }
    if (suggestsCrisis(text)) { host.show(frame(host, "Care", () => hub(host, st), careCard())); return; }
    msg.textContent = "Saving...";
    const r = await fetch("/api/brain/tools", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ tools: text }) }).catch(() => null);
    const b = (r ? await r.json().catch(() => ({})) : {}) as { tools?: string[]; crisis?: string };
    if (b.crisis) { host.show(frame(host, "Care", () => hub(host, st), careCard())); return; }
    if (!r || !r.ok || !b.tools) { msg.textContent = "Not saved. Each tool needs 2 to 60 characters. Check your connection."; return; }
    st.tools = b.tools;
    area.value = "";
    const next = list();
    shown.replaceWith(next);
    shown = next;
    msg.textContent = "Added.";
  };
  host.show(frame(host, "Your brain", () => hub(host, st),
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15" }, "Tools you started"),
    h("p", { class: "muted" }, "What self-improvement tools, apps or habits have you started? Kept or dropped, both count."),
    shown,
    h("label", { for: "tools-in", class: "small" }, "One per line, or split with commas"),
    area,
    msg,
    h("button", { class: "btn primary", onclick: () => void add() }, "Add to my tools"),
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => hub(host, st) }, "Done")));
}

export function renderBrain(host: BrainHost): boolean {
  if (!/^#brain(?:\/uncover)?\/?$/.test(location.hash)) return false;
  host.show(frame(host, "Uncover", null, h("p", { class: "muted", role: "status" }, "Loading...")));
  void load().then((st) => {
    if (!/^#brain/.test(location.hash)) return;
    if (!st) {
      host.show(frame(host, "Uncover", null, h("p", { class: "error", role: "alert" }, "Could not load. Check your connection."),
        h("button", { class: "btn", onclick: () => void renderBrain(host) }, "Try again")));
      return;
    }
    hub(host, { ...st, profile: { ...emptyProfile(), ...st.profile } });
  });
  return true;
}
