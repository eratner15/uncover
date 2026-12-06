// Transition coach screens (M2 item 2).
//   #transition              next switches today, add one by hand, "What slowed you?" for the last one
//   #transition/<key>        wrap up: leave-by countdown, travel, one line "Next step is ___"
//   #transition/<key>/walk   walk out: one slow breath, then "I'm leaving now"
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { sayMore } from "./voice";
import { openProtocol } from "./calm";
import { suggestsCrisis } from "../../src/shared/crisis";
import { FRICTION_TAGS } from "../../src/shared/transition";

export interface TransitionHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Item = { key: string; kind: "event" | "manual"; title: string; start: string; location: string | null; online: boolean; travel: number; skip: boolean; leave_by: string; wrap_at: string; walk_at: string };
type Open = { id: number; label: string; planned_at: string; actual_at: string | null; line: string | null } | null;
type State = { connected: boolean; timezone: string; items: Item[]; travel_choices: number[]; open: Open; session: { thread_id: number; name: string } | null };

let tick: number | undefined;
const stopTick = () => { if (tick !== undefined) clearInterval(tick); tick = undefined; };
const leave = () => { stopTick(); location.hash = ""; };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as T & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `Save failed (${res.status}). Try again.`);
  return b;
}
export const loadTransitions = () => api<State>("/api/transitions");

function frame(host: TransitionHost, back: (() => void) | null, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Transition"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          back ? h("button", { class: "btn text small", onclick: back }, "Back") : null,
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...children));
}

const fmt = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export function until(iso: string, now = Date.now()): string {
  const m = Math.round((Date.parse(iso) - now) / 60000);
  if (m <= 0) return m > -2 ? "now" : `${-m} min ago`;
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60} min`;
}

function chips<T>(label: string, opts: Array<{ value: T; text: string }>, selected: T, onPick: (v: T) => void): HTMLElement {
  const row = h("div", { role: "radiogroup", "aria-label": label, style: "display:flex;flex-wrap:wrap;gap:8px" });
  const draw = (sel: T) => row.replaceChildren(...opts.map((o) => h("button", {
    class: "btn small", role: "radio", "aria-checked": o.value === sel ? "true" : "false",
    style: `min-height:44px;${o.value === sel ? "border-color:var(--amber);color:var(--amber)" : ""}`,
    onclick: () => { draw(o.value); onPick(o.value); },
  }, o.text)));
  draw(selected);
  return h("div", { style: "display:flex;flex-direction:column;gap:8px" }, h("p", { class: "kicker" }, label), row);
}

function afterCard(host: TransitionHost, open: NonNullable<Open>, done: () => void): HTMLElement {
  const picked = new Set<string>();
  const err = h("p", { class: "error", role: "alert" });
  const tags = h("div", { style: "display:flex;flex-wrap:wrap;gap:8px" }, FRICTION_TAGS.map((t) => {
    const b = h("button", { class: "btn small", "aria-pressed": "false", style: "min-height:44px", onclick: () => {
      if (picked.has(t.key)) picked.delete(t.key); else picked.add(t.key);
      b.setAttribute("aria-pressed", String(picked.has(t.key)));
      b.style.borderColor = picked.has(t.key) ? "var(--amber)" : "";
      b.style.color = picked.has(t.key) ? "var(--amber)" : "";
    } }, t.label);
    return b;
  }));
  const fix = h("input", { type: "text", "aria-label": "One fix for next time", placeholder: "One fix for next time (optional)", style: "min-height:48px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px" }) as HTMLInputElement;
  const card = h("div", { class: "card", style: "display:flex;flex-direction:column;gap:12px;padding:18px" },
    h("p", { class: "kicker" }, "Last switch"),
    h("p", { style: "font-size:17px" }, open.line ?? "What slowed you?"),
    h("p", { class: "small muted" }, "What slowed you? Tap any that fit."),
    tags, fix, err,
    h("button", { class: "btn primary", onclick: async () => {
      if (suggestsCrisis(fix.value)) { card.replaceChildren(careCard()); return; }
      try {
        await api("/api/transitions/after", { id: open.id, tags: [...picked], fix: fix.value });
        card.replaceChildren(h("p", { class: "ok" }, "Saved. The weekly review will look for a pattern."));
        setTimeout(done, 900);
      } catch (e) { err.textContent = (e as Error).message; }
    } }, "Save"));
  void host;
  return card;
}

function list(host: TransitionHost, s: State): void {
  stopTick();
  const visible = s.items.filter((i) => !i.skip);
  const add = h("div", {});
  const openAdd = () => {
    let online = false;
    let travel = 20;
    const label = h("input", { type: "text", "aria-label": "What is next", placeholder: "What is next? For example: school pickup", style: "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px" }) as HTMLInputElement;
    const at = h("input", { type: "time", "aria-label": "Start time", style: "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px" }) as HTMLInputElement;
    const err = h("p", { class: "error", role: "alert" });
    add.replaceChildren(h("div", { class: "card", style: "display:flex;flex-direction:column;gap:12px;padding:18px" },
      h("p", { class: "kicker" }, "Add a switch"), label, at,
      chips("Where", [{ value: false, text: "I travel there" }, { value: true, text: "Online or here" }], online, (v) => { online = v; }),
      chips("Travel time", s.travel_choices.filter((m) => m > 0).map((m) => ({ value: m, text: `${m} min` })), travel, (v) => { travel = v; }),
      err,
      h("button", { class: "btn primary", onclick: async () => {
        if (suggestsCrisis(label.value)) { add.replaceChildren(careCard()); return; }
        if (!label.value.trim() || !at.value) { err.textContent = "Write what is next and pick a time."; return; }
        try {
          const r = await api<{ key: string }>("/api/transitions/new", { label: label.value, at: at.value, online, travel: online ? 0 : travel });
          location.hash = `#transition/${r.key}`;
        } catch (e) { err.textContent = (e as Error).message; }
      } }, "Add")));
    label.focus();
  };
  const rows = visible.map((i) => h("button", { class: "btn card-btn switch-row", style: "justify-content:space-between;text-align:left;gap:12px;min-height:64px", onclick: () => { location.hash = `#transition/${i.key}`; } },
    h("span", { style: "display:flex;flex-direction:column;gap:2px;min-width:0" },
      h("span", { style: "font-weight:600;overflow-wrap:anywhere" }, i.title),
      h("span", { class: "small muted" }, `${fmt(i.start, s.timezone)} · ${i.online ? "join" : "leave"} by ${fmt(i.leave_by, s.timezone)}`)),
    h("span", { class: "small", style: "color:var(--amber);flex:none" }, until(i.leave_by))));
  host.show(frame(host, null,
    h("div", {}, h("h1", {}, "Your next ", h("em", { class: "gold" }, "switches.")),
      h("p", { class: "muted small", style: "margin-top:6px" }, "I remind you 20 minutes before you need to go, and again at 5.")),
    s.open?.actual_at ? afterCard(host, s.open, () => void renderTransition(host)) : null,
    visible.length ? h("div", { style: "display:flex;flex-direction:column;gap:10px" }, ...rows)
      : h("p", { class: "note" }, s.connected ? "Nothing else on your calendar in the next 12 hours." : "Your calendars are not connected yet. Add a switch by hand."),
    add,
    h("button", { class: "btn text", style: "align-self:center", onclick: openAdd }, "Add a switch by hand")));
}

function wrap(host: TransitionHost, s: State, it: Item, focus: Array<{ id: number; name: string }>): void {
  stopTick();
  let threadId: number | null = s.session?.thread_id ?? focus[0]?.id ?? null;
  let travel = it.travel;
  const clock = h("p", { class: "serif", style: "font-size:40px;line-height:1.1;color:var(--amber)" });
  const sub = h("p", { class: "muted" });
  const draw = () => {
    clock.textContent = `${it.online ? "Join" : "Leave"} by ${fmt(it.leave_by, s.timezone)}`;
    sub.textContent = `${until(it.leave_by)}. ${it.title} starts at ${fmt(it.start, s.timezone)}.`;
  };
  draw();
  tick = window.setInterval(draw, 30000);
  const threads = [...(s.session ? [{ id: s.session.thread_id, name: s.session.name }] : []), ...focus.filter((f) => f.id !== s.session?.thread_id)];
  const slot = h("div", {});
  const goWalk = (id: number | null) => { location.hash = `#transition/${it.key}/walk${id ? `?log=${id}` : ""}`; };
  const panel = sayMore({
    prompt: "Next step is...", context: "transition:wrap", saveLabel: "Save and wrap up", placeholder: "The first thing to do when you come back",
    onText: async (text) => {
      if (suggestsCrisis(text)) { slot.replaceChildren(careCard()); return true; }
      try {
        const r = await api<{ id: number; crisis?: Care }>("/api/transitions/wrap", { key: it.key, next_step: text, thread_id: threadId });
        if (r.crisis) { slot.replaceChildren(careCard(r.crisis)); return true; }
        goWalk(r.id);
        return true;
      } catch (e) { slot.replaceChildren(h("p", { class: "error", role: "alert" }, (e as Error).message)); return false; }
    },
  });
  host.show(frame(host, () => { location.hash = "#transition"; },
    h("p", { class: "kicker amber" }, "Wrap up"), clock, sub,
    it.online ? null : chips("Travel time", s.travel_choices.filter((m) => m > 0).map((m) => ({ value: m, text: `${m} min` })), travel, async (v) => {
      travel = v;
      await api("/api/transitions/plan", { key: it.key, travel: v }).catch(() => undefined);
      const fresh = (await loadTransitions()).items.find((x) => x.key === it.key);
      if (fresh) { Object.assign(it, fresh); draw(); }
    }),
    threads.length ? chips("Which thread are you leaving?", threads.map((t) => ({ value: t.id as number | null, text: t.name })), threadId, (v) => { threadId = v; }) : null,
    panel, slot,
    h("button", { class: "btn text", style: "align-self:center", onclick: async () => {
      const r = await api<{ id: number }>("/api/transitions/wrap", { key: it.key, thread_id: null }).catch(() => null);
      goWalk(r?.id ?? null);
    } }, "Skip the note"),
    h("button", { class: "btn text small", style: "align-self:center", onclick: async () => {
      await api("/api/transitions/plan", { key: it.key, skip: true }).catch(() => undefined);
      location.hash = "#transition";
    } }, "No reminders for this one")));
}

function walk(host: TransitionHost, s: State, it: Item, logId: number | null): void {
  stopTick();
  let breathed = false;
  const err = h("p", { class: "error", role: "alert" });
  const left = async () => {
    try {
      const id = logId ?? (await api<{ id: number }>("/api/transitions/wrap", { key: it.key, thread_id: null })).id;
      const r = await api<{ line: string }>("/api/transitions/left", { id, breath_used: breathed });
      host.show(frame(host, null,
        h("div", { class: "breath-ring", style: "width:120px;height:120px;align-self:center;margin:6px 0", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:100px;height:100px" })),
        h("h1", { style: "text-align:center" }, h("em", { class: "gold" }, "Go.")),
        h("p", { class: "muted", style: "text-align:center" }, r.line),
        h("p", { class: "small muted", style: "text-align:center" }, "When you are back, I ask one question: what slowed you?"),
        h("button", { class: "btn primary", style: "margin-top:auto", onclick: leave }, "Done")));
    } catch (e) { err.textContent = (e as Error).message; }
  };
  const draw = () => host.show(frame(host, () => { location.hash = `#transition/${it.key}`; },
    h("p", { class: "kicker amber" }, it.online ? "Switch" : "Walk out"),
    h("h1", {}, it.online ? "Close this. " : "Stand up. ", h("em", { class: "gold" }, it.online ? "Open the next." : "Walk out.")),
    h("p", { class: "muted" }, `${it.title} at ${fmt(it.start, s.timezone)}. ${it.online ? "Join" : "Leave"} by ${fmt(it.leave_by, s.timezone)} (${until(it.leave_by)}).`),
    it.online ? null : h("div", { class: "note" }, h("p", {}, "Keys, phone, wallet. One pocket.")),
    h("button", { class: "btn", onclick: () => {
      breathed = true;
      openProtocol("physiological_sigh", { autoStart: true, askMood: false, allowSwitch: false });
    } }, "One slow breath first (2 min)"),
    err,
    h("button", { class: "btn primary", style: "margin-top:auto", onclick: () => void left() }, it.online ? "I'm switching now" : "I'm leaving now")));
  draw();
}

export async function renderTransition(host: TransitionHost): Promise<boolean> {
  const m = /^#transition(?:\/(e[0-9a-f]{16}|m\d{1,12})(\/walk)?(?:\?log=(\d+))?)?\/?$/.exec(location.hash);
  if (!m) return false;
  stopTick();
  host.show(h("div", { class: "screen center" }, h("p", { class: "muted", role: "status" }, "Checking your next switch...")));
  try {
    const [s, f] = await Promise.all([loadTransitions(), fetch("/api/focus", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    if (!m[1]) { list(host, s); return true; }
    const it = s.items.find((i) => i.key === m[1]);
    if (!it) {
      host.show(frame(host, () => { location.hash = "#transition"; }, h("p", { class: "note" }, "That switch is in the past or was removed."),
        h("button", { class: "btn primary", onclick: () => { location.hash = "#transition"; } }, "See your next switches")));
      return true;
    }
    if (m[2]) walk(host, s, it, m[3] ? Number(m[3]) : null);
    else wrap(host, s, it, ((f?.focus ?? []) as Array<{ id: number; name: string }>));
  } catch (e) {
    host.show(frame(host, null, h("p", { class: "error", role: "alert" }, (e as Error).message)));
  }
  return true;
}

export const stopTransition = stopTick;
