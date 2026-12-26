// Your Map v1 (BUILD_LOOP.md M1 item 3, MASTER_PROMPT.md section 7 Chapter 7 and 8.3).
// Constellation (color = status, size = rank, cluster = domain, closed threads faded), the ranked active 7,
// and the synthesis: top 3 patterns, 3 costliest stalls, one first experiment. Every inferred line says
// "I think". The deeper read is one Opus call that Evan starts with one tap.
// Living map (M10 item 3): accept, swap or remove the active 7; park, kill or absorb every other thread (one tap,
// then one confirm); his north stars and "Your days and your brain"; stars glow after recent activity and a
// closed thread fades out (no motion with prefers-reduced-motion).
import { h } from "./dom";
import { careCard } from "./care";
import { feedbackButton } from "./feedback";
import { CRISIS_MESSAGE } from "../../src/shared/crisis";

type StarState = "active" | "stalled" | "parked" | "closed" | "unsure" | "unswept";
interface Star { id: number; name: string; domain: string; state: StarState; rank: number | null; x: number; y: number; size: number; label: boolean; lit?: boolean; fading?: boolean }
interface Other { id: number; name: string; domain: string; state: StarState; due: string | null; can_join: boolean }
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
  seven_status: "recommended" | "changed" | "accepted";
  others: Other[];
  north_stars: string[];
  brain_lines: string[];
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
.uc-map .star{width:44px;height:44px;border:0;padding:0;cursor:pointer;background:transparent;box-shadow:none}
.uc-map .star::after{content:"";position:absolute;inset:calc(22px - var(--radius));border-radius:50%;background:var(--star-color);box-shadow:0 0 12px var(--sc,transparent)}
.uc-map .star[aria-pressed="true"]::after{outline:2px solid var(--amber);outline-offset:3px}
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
.uc-map .seven .acts,.uc-map .other .acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.uc-map .acts .btn{min-height:44px;font-size:14px;padding:0 14px;border-radius:14px}
.uc-map .other{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border-radius:16px;border:1px solid var(--line-2)}
.uc-map .other .name{font-size:15px;color:var(--ink);display:flex;align-items:center;gap:8px}
.uc-map .other .sub{font-size:13px;color:var(--muted)}
.uc-map .stars-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.uc-map .stars-list li{font-size:15px;line-height:1.45;color:var(--ink);padding-left:18px;position:relative}
.uc-map .stars-list li::before{content:"";position:absolute;left:2px;top:.55em;width:7px;height:7px;border-radius:50%;background:var(--amber);box-shadow:0 0 8px var(--amber)}
.uc-map .brain li{font-size:14px;color:var(--ink-2)}
.uc-map .brain li::before{background:var(--muted);box-shadow:none}
.uc-map .star.lit::after{box-shadow:0 0 18px 3px var(--sc,transparent)}
.uc-map .star.lit{animation:uc-lit 1.6s ease-out 1 both,twinkle 4s ease-in-out 1.6s infinite}
.uc-map .star.closed.fading{animation:uc-fade 1.4s ease-in 1 both}
@keyframes uc-lit{0%{transform:scale(1);filter:brightness(1)}35%{transform:scale(1.45);filter:brightness(1.6)}100%{transform:scale(1);filter:brightness(1.15)}}
@keyframes uc-fade{0%{opacity:1;transform:scale(1.6)}100%{opacity:.25;transform:scale(1)}}
@media (prefers-reduced-motion:reduce){.uc-map .star.lit,.uc-map .star.closed.fading{animation:none}}
.map-pick{display:flex;flex-direction:column;gap:8px;max-height:42dvh;overflow:auto;padding:2px}
.map-pick .chip{min-height:44px;width:100%;border-radius:14px}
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

export function renderMap(show: MapHost["show"]): boolean {
  const route = location.hash;
  if (route !== "#map" && route !== "#map/uncover") return false;
  void openMap({
    show: (el) => { if (location.hash === route) show(el); },
    back: () => { location.hash = route === "#map/uncover" ? "#uncover" : ""; },
  });
  return true;
}

async function openMap(h0: MapHost): Promise<void> {
  host = h0;
  injectStyles();
  try {
    const data = await getMap();
    if (host === h0) render(data);
  } catch (e) {
    if (host !== h0) return;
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
      h("span", { class: "kicker" }, `${s.domain} · ${LABEL[s.state]}${s.rank ? ` · Rank ${s.rank}` : ""}`),
      h("span", { class: "serif", style: "font-size:20px;color:var(--ink)" }, s.name),
      seven?.next_step ? h("span", {}, `Next step: ${seven.next_step}`) : null,
      seven?.blocker ? h("span", { class: "small muted" }, `In the way: ${seven.blocker}`) : null));
  };
  d.stars.forEach((s, i) => {
    const glow = s.state === "closed" || s.state === "unswept" ? "transparent" : COLOR[s.state];
    const btn = h("button", {
      class: `star ${s.state}${s.lit ? " lit" : ""}${s.fading ? " fading" : ""}`,
      "data-id": String(s.id),
      "aria-label": `${s.name}, ${LABEL[s.state]}${s.lit ? ", active today" : ""}`,
      "aria-pressed": "false",
      style: `left:${s.x - 22}px;top:${s.y - 22}px;--radius:${s.size / 2}px;--star-color:${COLOR[s.state]};--sc:${glow};opacity:${s.state === "closed" ? 0.25 : 1};animation-delay:${(i % 7) * 0.5}s`,
    });
    btn.addEventListener("click", (e) => {
      // A dense cluster can have overlapping tap areas. Choose the closest center for a
      // pointer, but preserve the focused button for keyboard and assistive activation.
      if (!e.detail) return pick(s, btn);
      const box = el.getBoundingClientRect();
      const distance = (t: Star) => Math.hypot(t.x + box.left + el.clientLeft - e.clientX, t.y + box.top + el.clientTop - e.clientY);
      const nearest = d.stars.reduce((a, b) => distance(a) <= distance(b) ? a : b);
      const target = el.querySelector<HTMLElement>(`[data-id="${nearest.id}"]`)!;
      target.focus({ preventScroll: true });
      pick(nearest, target);
    });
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

async function post(path: string, body: Record<string, unknown>): Promise<{ ok?: boolean; map?: MapData; crisis?: { title: string; body: string; call: string; text: string } }> {
  const res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const out = (await res.json().catch(() => ({}))) as { reason?: string };
  if (!res.ok) throw new Error(out.reason ?? `That did not work (${res.status}). Try again.`);
  return out as never;
}

const dueText = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `Comes back ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
};

interface Pick { label: string; options: Array<{ id: number; name: string; sub: string }> }

/**
 * One confirm sheet for every change. With a pick, he chooses a thread first; the confirm button stays off
 * until he does. Nothing changes until he taps the confirm button.
 */
function confirmSheet(opts: { title: string; body: string; confirm: string; danger?: boolean; pick?: Pick; run: (picked: number | null) => Promise<void> }): void {
  if (document.querySelector(".sheet")) return;
  const back = document.activeElement as HTMLElement | null;
  let picked: number | null = null;
  const dismiss = () => {
    window.removeEventListener("hashchange", dismiss);
    backdrop.remove();
  };
  const close = () => { dismiss(); back?.focus?.(); };
  const msg = h("p", { class: "error", role: "alert" });
  const go = h("button", { class: opts.danger ? "btn" : "btn primary", disabled: !!opts.pick }, opts.confirm);
  const picker = opts.pick ? h("div", { class: "map-pick", role: "radiogroup", "aria-label": opts.pick.label },
    opts.pick.options.map((o) => {
      const b = h("button", { class: "chip", role: "radio", "aria-checked": "false", "data-pick": String(o.id) },
        h("span", {}, o.name), h("span", { class: "small muted" }, ` · ${o.sub}`));
      b.addEventListener("click", () => {
        picker!.querySelectorAll("[role=radio]").forEach((x) => x.setAttribute("aria-checked", "false"));
        b.setAttribute("aria-checked", "true");
        picked = o.id;
        go.removeAttribute("disabled");
      });
      return b;
    })) : null;
  go.addEventListener("click", async () => {
    if (opts.pick && picked === null) return;
    go.setAttribute("disabled", "");
    msg.textContent = "";
    try {
      await opts.run(picked);
      dismiss();
    } catch (e) {
      msg.textContent = (e as Error).message;
      go.removeAttribute("disabled");
    }
  });
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "map-sheet-title" },
    h("h2", { id: "map-sheet-title", style: "font-size:22px" }, opts.title),
    h("p", { class: "muted small" }, opts.body),
    picker, msg, go,
    h("button", { class: "btn text", style: "align-self:center", onclick: close }, "Cancel"));
  const backdrop = h("div", { class: "sheet-backdrop", onclick: (e: Event) => { if (e.target === backdrop) close(); } }, sheet);
  backdrop.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Escape") close(); });
  window.addEventListener("hashchange", dismiss);
  document.body.append(backdrop);
  ((picker?.querySelector("[role=radio]") as HTMLElement | null) ?? go).focus();
}

/** Send a change, then draw the new map in place (same scroll), with a short line that says what changed. */
async function change(path: string, body: Record<string, unknown>, done: string): Promise<void> {
  const r = await post(path, body);
  if (r.crisis) { host.show(h("div", { class: "screen uc-map" }, top(), careCard(r.crisis))); return; }
  if (!r.map) throw new Error("That did not work. Try again.");
  const y = window.scrollY;
  render(r.map);
  window.scrollTo(0, y);
  document.querySelector(".toast")?.remove();
  const t = h("p", { class: "toast", role: "status" }, done);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

const stateLine = (o: { state: StarState; domain: string; due?: string | null }) => [o.domain, LABEL[o.state], dueText(o.due ?? null)].filter(Boolean).join(" · ");

function sevenList(d: MapData): HTMLElement {
  const n = d.active_seven.length;
  const candidates = d.others.filter((o) => o.can_join).map((o) => ({ id: o.id, name: o.name, sub: stateLine(o) }));
  const intro = d.seven_status === "accepted"
    ? "You accepted this set. Home and the coach use this order. Swap or remove a thread at any time."
    : n ? "I recommend these threads. Accept the set, swap one or remove one." : "No thread is in your active 7 now. Add one.";
  const accept = d.seven_status !== "accepted" && n
    ? h("button", { class: "btn primary", onclick: () => confirmSheet({
      title: `Accept these ${n}?`,
      body: "These become your active threads, in this order. Home and the coach use the same order. You can swap or remove one later.",
      confirm: "Accept",
      run: () => change("/api/map/seven", { action: "accept" }, `You accepted your active ${n}.`),
    }) }, n >= 7 ? "Accept these 7" : `Accept these ${n}`)
    : null;
  const add = n < 7 && candidates.length
    ? h("button", { class: "btn", onclick: () => confirmSheet({
      title: "Add a thread to your active 7",
      body: "A parked or unsure thread becomes active again.",
      confirm: "Add",
      pick: { label: "Threads you can add", options: candidates },
      run: (id) => change("/api/map/seven", { action: "add", thread_id: id }, "Added to your active 7."),
    }) }, "Add a thread")
    : null;
  return h("div", { class: "sec", "data-sec": "seven" },
    h("span", { class: "kicker amber" }, n >= 7 ? "Your active 7" : `Your active ${n}`),
    h("p", { class: "small muted" }, intro),
    d.active_seven.map((t, i) => h("div", { class: "seven", "data-seven": String(t.id) },
      h("span", { class: "n" }, String(i + 1)),
      h("div", { class: "body", style: "flex:1" },
        h("span", { class: "name" }, h("i", { class: "dot", style: `width:8px;height:8px;background:${COLOR[t.state]}` }), t.name),
        t.next_step ? h("span", { class: "sub" }, `Next: ${t.next_step}`) : t.blocker ? h("span", { class: "sub" }, `In the way: ${t.blocker}`) : h("span", { class: "sub" }, t.domain),
        h("div", { class: "acts" },
          candidates.length ? h("button", { class: "btn", "aria-label": `Swap ${t.name}`, onclick: () => confirmSheet({
            title: `Swap ${t.name} for which thread?`,
            body: `${t.name} leaves your active 7. It stays open below.`,
            confirm: "Swap",
            pick: { label: "Threads you can swap in", options: candidates },
            run: (id) => change("/api/map/seven", { action: "swap", out_id: t.id, in_id: id }, `Swapped out ${t.name}.`),
          }) }, "Swap") : null,
          h("button", { class: "btn", "aria-label": `Remove ${t.name}`, onclick: () => confirmSheet({
            title: `Remove ${t.name} from your active 7?`,
            body: "It stays open. Park it, kill it or absorb it below.",
            confirm: "Remove",
            run: () => change("/api/map/seven", { action: "remove", thread_id: t.id }, `Removed ${t.name} from your active 7.`),
          }) }, "Remove"))))),
    accept, add);
}

const OTHERS_FIRST = 8;

function othersList(d: MapData): HTMLElement | null {
  if (!d.others.length) return null;
  const targets = [...d.active_seven.map((t) => ({ id: t.id, name: t.name, sub: stateLine(t) })), ...d.others.map((o) => ({ id: o.id, name: o.name, sub: stateLine(o) }))];
  const row = (o: Other) => h("div", { class: "other", "data-other": String(o.id) },
    h("span", { class: "name" }, h("i", { class: "dot", style: `width:8px;height:8px;background:${COLOR[o.state]}` }), o.name),
    h("span", { class: "sub" }, stateLine(o)),
    h("div", { class: "acts" },
      o.state !== "parked" ? h("button", { class: "btn", "aria-label": `Park ${o.name}`, onclick: () => confirmSheet({
        title: `Park ${o.name} for 30 days?`,
        body: "It leaves your open threads. It comes back for a call in 30 days.",
        confirm: "Park",
        run: () => change("/api/map/thread", { action: "park", thread_id: o.id }, `Parked ${o.name}. It comes back in 30 days.`),
      }) }, "Park") : null,
      h("button", { class: "btn", "aria-label": `Kill ${o.name}`, onclick: () => confirmSheet({
        title: `Kill ${o.name}?`,
        body: "Closing a thread is a win. Its star fades on your map.",
        confirm: "Kill",
        danger: true,
        run: () => change("/api/map/thread", { action: "kill", thread_id: o.id }, `Killed ${o.name}. Closing a thread is a win.`),
      }) }, "Kill"),
      h("button", { class: "btn", "aria-label": `Absorb ${o.name}`, onclick: () => confirmSheet({
        title: `Absorb ${o.name} into which thread?`,
        body: "Its next step and project folders move to that thread. You can undo it in Merge threads.",
        confirm: "Absorb",
        pick: { label: "Threads to absorb it into", options: targets.filter((x) => x.id !== o.id) },
        run: (id) => change("/api/map/thread", { action: "absorb", thread_id: o.id, into_id: id }, `Absorbed ${o.name}.`),
      }) }, "Absorb")));
  const first = d.others.slice(0, OTHERS_FIRST).map(row);
  const rest = h("div", { class: "sec" });
  const more = d.others.length > OTHERS_FIRST
    ? h("button", { class: "btn text", style: "align-self:flex-start" }, `Show all ${d.others.length}`)
    : null;
  more?.addEventListener("click", () => { rest.append(...d.others.slice(OTHERS_FIRST).map(row)); more.remove(); (rest.querySelector("button") as HTMLElement | null)?.focus(); });
  return h("div", { class: "sec", "data-sec": "others" },
    h("span", { class: "kicker" }, `Your other ${d.others.length} ${d.others.length === 1 ? "thread" : "threads"}`),
    h("p", { class: "small muted" }, "Make a call on each one. Park it, kill it or absorb it into another thread."),
    first, rest, more);
}

function northStarsCard(d: MapData): HTMLElement | null {
  if (!d.north_stars.length) return null;
  return h("div", { class: "sec", "data-sec": "north" },
    h("span", { class: "kicker amber" }, "Your north stars"),
    h("ul", { class: "stars-list" }, d.north_stars.map((s) => h("li", {}, s))));
}

function brainCard(d: MapData): HTMLElement | null {
  if (!d.brain_lines.length) return null;
  return h("div", { class: "sec", "data-sec": "brain" },
    h("span", { class: "kicker" }, "Your days and your brain"),
    h("ul", { class: "stars-list brain" }, d.brain_lines.map((s) => h("li", {}, s))));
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
    northStarsCard(d),
    sevenList(d),
    othersList(d),
    brainCard(d),
    synthesis(d, deepenSlot(d)),
    h("button", { class: "btn text", style: "align-self:center", onclick: () => host.back() }, "Back to today")));
}
