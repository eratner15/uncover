// Your Map v1 (BUILD_LOOP.md M1 item 3, MASTER_PROMPT.md section 7 Chapter 7 and 8.3).
// Constellation (color = status, size = rank, cluster = domain, closed threads faded), the ranked active 7,
// and the synthesis: top 3 patterns, 3 costliest stalls, one first experiment. Every inferred line says
// "I think". The deeper read is one Opus call that Evan starts with one tap.
import { h } from "./dom";
import { feedbackButton } from "./feedback";
import { CRISIS_MESSAGE } from "../../src/shared/crisis";

type StarState = "active" | "stalled" | "parked" | "closed" | "unsure" | "unswept";
interface Star { id: number; name: string; domain: string; state: StarState; rank: number | null; x: number; y: number; size: number; label: boolean }
interface Seven { id: number; name: string; domain: string; state: StarState; rank: number | null; next_step: string | null; why: string | null; blocker: string | null }
interface Synth {
  source: "opus" | "simple";
  created_at: string | null;
  patterns: Array<{ text: string; evidence: string }>;
  stalls: Array<{ thread_id: number | null; thread: string; reason: string }>;
  experiment: { text: string; measure: string };
}
export interface MapData {
  stars: Star[];
  counts: Record<StarState, number>;
  total: number;
  active_seven: Seven[];
  synthesis: Synth | null;
  can_deepen: boolean;
  running: boolean;
}

export interface MapHost {
  show: (el: HTMLElement) => void;
  back: () => void;
}

const COLOR: Record<StarState, string> = {
  active: "var(--alive)", stalled: "var(--stuck)", parked: "var(--parked)", closed: "var(--dead)", unsure: "var(--unsure)", unswept: "var(--unswept)",
};
const LABEL: Record<StarState, string> = { active: "Alive", stalled: "Stuck", parked: "Parked", closed: "Closed", unsure: "Not sure", unswept: "Not swept yet" };

const CSS = `
.uc-map{gap:18px;padding-top:max(22px,env(safe-area-inset-top))}
.uc-map .sky{margin-top:4px}
.uc-map .star{border:0;padding:0;cursor:pointer}
.uc-map .star::after{content:"";position:absolute;inset:-10px;border-radius:50%}
.uc-map .star[aria-pressed="true"]{outline:2px solid var(--amber);outline-offset:3px}
.uc-map .star.closed{animation:none}
.uc-map .tally{font-size:13px;color:var(--muted);line-height:1.5}
.uc-map .sec{display:flex;flex-direction:column;gap:10px}
.uc-map .seven{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border-radius:16px;border:1px solid var(--line-2);
  background:linear-gradient(180deg,var(--card),var(--card-2));box-shadow:inset 0 1px 0 var(--hi)}
.uc-map .seven .n{width:22px;font-family:Fraunces,Georgia,serif;font-size:18px;color:var(--amber);font-variant-numeric:tabular-nums;flex:none;line-height:1.2}
.uc-map .seven .body{display:flex;flex-direction:column;gap:3px;min-width:0}
.uc-map .seven .name{font-size:16px;color:var(--ink);display:flex;align-items:center;gap:8px}
.uc-map .seven .sub{font-size:13px;color:var(--muted);line-height:1.4}
.uc-map .think{display:flex;flex-direction:column;gap:6px}
.uc-map .think .tag{align-self:flex-start;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--amber);background:var(--tag-think-bg);border-radius:999px;padding:3px 10px}
.uc-map .think p{font-size:15px;line-height:1.5;color:var(--ink)}
.uc-map .think .ev{font-size:13px;color:var(--muted)}
.uc-map .exp{border-color:color-mix(in oklab,var(--amber) 45%,transparent)}
.uc-map .detail{display:flex;flex-direction:column;gap:4px}
`;

let injected = false;
function injectStyles(): void {
  if (injected) return;
  injected = true;
  document.head.append(h("style", { id: "uc-map-styles" }, CSS));
}

async function getMap(): Promise<MapData> {
  const res = await fetch("/api/map", { credentials: "same-origin" });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`Your map did not load (${res.status}). Check your connection and try again.`);
  return (await res.json()) as MapData;
}

async function deepen(): Promise<{ ok?: boolean; reason?: string; map?: MapData; crisis?: boolean; error?: string }> {
  const res = await fetch("/api/map/synthesize", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (res.status === 409) return (await res.json()) as { error: string; reason: string };
  if (!res.ok) throw new Error(`That did not work (${res.status}). Try again later.`);
  return (await res.json()) as { ok: boolean; reason?: string; map?: MapData; crisis?: boolean };
}

let host: MapHost;

export async function openMap(h0: MapHost): Promise<void> {
  host = h0;
  injectStyles();
  try {
    render(await getMap());
  } catch (e) {
    host.show(h("div", { class: "screen uc-map" }, top(),
      h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => void openMap(host) }, "Try again")));
  }
}

function top(): HTMLElement {
  return h("div", { class: "between" },
    h("button", { class: "btn text", onclick: () => host.back() }, "Back"),
    feedbackButton(() => ({ screen: "map", context: {} })));
}

function sky(d: MapData, detail: HTMLElement): HTMLElement {
  const el = h("div", { class: "sky", role: "group", "aria-label": `Constellation of ${d.total} threads. Tap a star.` });
  const pick = (s: Star, btn: HTMLElement) => {
    el.querySelectorAll(".star[aria-pressed]").forEach((b) => b.setAttribute("aria-pressed", "false"));
    btn.setAttribute("aria-pressed", "true");
    const seven = d.active_seven.find((x) => x.id === s.id);
    detail.replaceChildren(h("div", { class: "note detail fade", role: "status" },
      h("span", { class: "kicker", style: `color:${COLOR[s.state]}` }, `${s.domain} · ${LABEL[s.state]}${s.rank ? ` · Rank ${s.rank}` : ""}`),
      h("span", { class: "serif", style: "font-size:20px;color:var(--ink)" }, s.name),
      seven?.next_step ? h("span", {}, `Next step: ${seven.next_step}`) : null,
      seven?.blocker ? h("span", { class: "small muted" }, `In the way: ${seven.blocker}`) : null));
  };
  d.stars.forEach((s, i) => {
    const glow = s.state === "closed" || s.state === "unswept" ? "transparent" : COLOR[s.state];
    const btn = h("button", {
      class: `star ${s.state}`,
      "aria-label": `${s.name}, ${LABEL[s.state]}`,
      "aria-pressed": "false",
      style: `left:${s.x - s.size / 2}px;top:${s.y - s.size / 2}px;width:${s.size}px;height:${s.size}px;background:${COLOR[s.state]};--sc:${glow};opacity:${s.state === "closed" ? 0.25 : 1};animation-delay:${(i % 7) * 0.5}s`,
    });
    btn.addEventListener("click", () => pick(s, btn));
    el.append(btn);
  });
  // Labels for the active 7: right of the star, else left, else none, so names never overlap.
  const boxes: Array<[number, number, number, number]> = [];
  const hit = (b: [number, number, number, number]) =>
    b[0] < 2 || b[2] > 340 || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) ||
    d.stars.some((o) => o.size >= 12 && o.x + o.size / 2 > b[0] && o.x - o.size / 2 < b[2] && o.y + o.size / 2 > b[1] && o.y - o.size / 2 < b[3]);
  for (const s of d.stars.filter((x) => x.label).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))) {
    const w = s.name.length * 6.1 + 2;
    const tries: Array<[number, number, number, number]> = [];
    for (const dy of [0, -12, 12]) {
      tries.push([s.x + s.size / 2 + 4, s.y - 7 + dy, s.x + s.size / 2 + 4 + w, s.y + 7 + dy]);
      tries.push([s.x - s.size / 2 - 4 - w, s.y - 7 + dy, s.x - s.size / 2 - 4, s.y + 7 + dy]);
    }
    const box = tries.find((b) => !hit(b)) ?? null;
    if (!box) continue;
    boxes.push(box);
    el.append(h("span", { class: "star-label", style: `left:${Math.round(box[0])}px;top:${Math.round(box[1])}px` }, s.name));
  }
  return el;
}

function legend(c: Record<StarState, number>): HTMLElement {
  const item = (k: StarState) => h("span", {}, h("i", { class: "dot", style: `background:${COLOR[k]}` }), LABEL[k]);
  return h("div", { class: "legend" }, (["active", "stalled", "parked", "unsure", "closed", "unswept"] as StarState[]).filter((k) => c[k] > 0).map(item));
}

function tally(c: Record<StarState, number>): string {
  const parts = [
    c.active && `${c.active} alive`, c.stalled && `${c.stalled} stuck`, c.parked && `${c.parked} parked`,
    c.unsure && `${c.unsure} not sure`, c.closed && `${c.closed} closed`, c.unswept && `${c.unswept} not swept yet`,
  ].filter(Boolean);
  return parts.join(" · ");
}

function sevenList(d: MapData): HTMLElement | null {
  if (!d.active_seven.length) return null;
  return h("div", { class: "sec" },
    h("span", { class: "kicker amber" }, d.active_seven.length >= 7 ? "Your active 7" : `Your active ${d.active_seven.length}`),
    d.active_seven.map((t, i) => h("div", { class: "seven" },
      h("span", { class: "n" }, String(i + 1)),
      h("div", { class: "body" },
        h("span", { class: "name" }, h("i", { class: "dot", style: `width:8px;height:8px;background:${COLOR[t.state]}` }), t.name),
        t.next_step ? h("span", { class: "sub" }, `Next: ${t.next_step}`) : t.blocker ? h("span", { class: "sub" }, `In the way: ${t.blocker}`) : h("span", { class: "sub" }, t.domain)))));
}

function thinkCard(text: string, sub: string | null, extra = ""): HTMLElement {
  return h("div", { class: `note think ${extra}` },
    h("p", {}, text),
    sub ? h("span", { class: "ev" }, sub) : null);
}

function synthesis(d: MapData, slot: HTMLElement): HTMLElement {
  const s = d.synthesis;
  if (!s) {
    return h("div", { class: "note" }, "Sweep your threads in First Uncover to light up the map. Then I can tell you what I see.");
  }
  const when = s.created_at ? new Date(s.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : null;
  return h("div", { class: "sec" },
    h("span", { class: "kicker amber" }, "What I see"),
    h("p", { class: "small muted" }, s.source === "opus"
      ? `A deeper read of all your answers${when ? `, ${when}` : ""}. These are guesses. Tell me where I am wrong with Feedback.`
      : "A first read from your answers. These are guesses until you confirm them."),
    s.patterns.map((p) => thinkCard(p.text, p.evidence || null)),
    s.stalls.length ? h("span", { class: "kicker", style: "margin-top:6px" }, "The stalls that cost you most") : null,
    s.stalls.map((x) => thinkCard(x.reason, x.thread)),
    h("span", { class: "kicker", style: "margin-top:6px" }, "Your first experiment"),
    thinkCard(s.experiment.text, s.experiment.measure ? `Measure: ${s.experiment.measure}` : null, "exp"),
    slot);
}

function deepenSlot(d: MapData): HTMLElement {
  const slot = h("div", { style: "display:flex;flex-direction:column;gap:10px;margin-top:6px" });
  if (!d.can_deepen || !d.synthesis) return slot;
  const thinking = (text: string) => h("div", { class: "note row", role: "status" },
    h("div", { class: "breath-ring mini", "aria-hidden": "true", style: "width:36px;height:36px;flex:none" }, h("div", { class: "breath-orb", style: "width:30px;height:30px" })),
    h("span", {}, text));
  if (d.running) {
    slot.append(thinking("I am writing your map. Check back in a minute."), h("button", { class: "btn text", onclick: () => void openMap(host) }, "Check again"));
    return slot;
  }
  const label = d.synthesis.source === "opus" ? "Read it again" : "Get a deeper read";
  const btn = h("button", { class: d.synthesis.source === "opus" ? "btn" : "btn primary" }, label);
  btn.addEventListener("click", async () => {
    slot.replaceChildren(thinking("Reading all your answers. This takes about a minute. You can leave and come back."));
    try {
      const r = await deepen();
      if (r.crisis) {
        slot.replaceChildren(h("div", { class: "note care fade", role: "alert", style: "display:flex;flex-direction:column;gap:10px" },
          h("p", { class: "serif", style: "font-size:20px;color:var(--ink)" }, CRISIS_MESSAGE.title),
          h("p", {}, CRISIS_MESSAGE.body),
          h("p", { class: "row", style: "gap:18px" }, h("a", { href: CRISIS_MESSAGE.call }, "Call 988"), h("a", { href: CRISIS_MESSAGE.text }, "Text 988"))));
        return;
      }
      if (r.map) render(r.map, r.ok ? null : r.reason ?? null);
      else void openMap(host);
    } catch (e) {
      slot.replaceChildren(h("p", { class: "error", role: "alert" }, (e as Error).message), btn);
    }
  });
  slot.append(btn);
  if (d.synthesis.source === "simple") slot.append(h("p", { class: "small muted" }, "One read of everything you told me. About a minute."));
  return slot;
}

function render(d: MapData, notice: string | null = null): void {
  const detail = h("div", { "aria-live": "polite" });
  host.show(h("div", { class: "screen uc-map stagger" },
    top(),
    h("div", { style: "display:flex;flex-direction:column;gap:6px" },
      h("h2", {}, "Your ", h("em", { class: "gold" }, "map")),
      h("p", { class: "muted", style: "font-size:14px" }, "All your threads in one view. Color shows status. Size shows rank. Tap a star.")),
    sky(d, detail),
    legend(d.counts),
    h("p", { class: "tally" }, tally(d.counts)),
    detail,
    notice ? h("p", { class: "note", role: "status" }, notice) : null,
    sevenList(d),
    synthesis(d, deepenSlot(d)),
    h("button", { class: "btn text", style: "align-self:center", onclick: () => host.back() }, "Back to today")));
}
