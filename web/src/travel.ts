// Travel day mode (M8, MASTER_PROMPT.md section 10.3). #travel or #travel/<from>.
//   Off: "Travel today?" with an optional departure time and the drive to the airport, or "Not a travel day".
//   On: the leave-by line, then one stage at a time (home, car, security, gate, board, arrive, hotel) with the
//   one-pocket rule. The gate offers a box breath (section 9.2.2, trigger travel). Home shows one thing today.
// The app stores only the departure time and the stages he ticked. Calendar titles never leave the calendar.
import { h } from "./dom";
import { openProtocol } from "./calm";
import { AIRPORT_TRAVEL_CHOICES } from "../../src/shared/travel";

export interface TravelHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Stage = { key: string; title: string; line: string; one_pocket: boolean; done: boolean };
export type TravelState = {
  date: string; timezone: string; on: boolean; source: "calendar" | "manual" | null; turned_off: boolean; calendar_connected: boolean;
  depart_at: string | null; travel_minutes: number; leave_by: string | null; at_airport_by: string | null; line: string | null;
  stages: Stage[]; next: { key: string; title: string; line: string } | null; top_target: number;
};

const leave = () => { location.hash = ""; };

export async function getTravel(): Promise<TravelState | null> {
  return fetch("/api/travel", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
}

async function postTravel(body: unknown): Promise<TravelState> {
  const r = await fetch("/api/travel", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!r.ok) throw new Error(`Save failed (${r.status}). Check your connection and try again.`);
  return r.json();
}

function frame(host: TravelHost, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Travel day"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);
const field = "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px";

function chips(label: string, values: readonly number[], current: number, onPick: (v: number) => void): HTMLElement {
  const wrap = h("div", { class: "chips", role: "radiogroup", "aria-label": label });
  for (const v of values) {
    const c = h("button", { class: "chip", role: "radio", "aria-checked": String(v === current), onclick: () => {
      onPick(v);
      wrap.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === c)));
    } }, `${v} min`);
    wrap.append(c);
  }
  return wrap;
}

function stepOff(host: TravelHost, t: TravelState): void {
  let minutes = t.travel_minutes;
  const time = h("input", { type: "time", "aria-label": "Flight time (optional)", style: field }) as HTMLInputElement;
  const err = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const start = h("button", { class: "btn primary" }, "Start travel day");
  start.addEventListener("click", async () => {
    start.setAttribute("disabled", "");
    try {
      stepOn(host, await postTravel({ action: "on", depart: time.value || undefined, travel_minutes: minutes }));
    } catch (e) {
      err.textContent = (e as Error).message;
      start.removeAttribute("disabled");
    }
  });
  host.show(frame(host,
    title("Travel today?"),
    h("p", {}, "Travel days are hard on routines. Turn this on and the app shows one step at a time, and asks for one thing today, not three."),
    t.turned_off ? h("p", { class: "small muted" }, "You said today is not a travel day. You can still turn it on.") : null,
    h("p", { style: "font-size:15px" }, "Flight time (optional, for your leave-by time):"),
    time,
    h("p", { style: "font-size:15px" }, "Drive to the airport:"),
    chips("Drive to the airport", AIRPORT_TRAVEL_CHOICES, minutes, (v) => { minutes = v; }),
    err, start,
    h("button", { class: "btn text", onclick: () => { void postTravel({ action: "off" }).catch(() => undefined); leave(); } }, "Not a travel day")));
}

function stepOn(host: TravelHost, t: TravelState): void {
  const err = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const list = h("div", { role: "group", "aria-label": "Travel stages", style: "display:flex;flex-direction:column;gap:8px" });
  const heading = title(t.next ? `Next: ${t.next.title}` : "Landed.");
  const render = (s: TravelState) => {
    t = s;
    heading.textContent = s.next ? `Next: ${s.next.title}` : "Landed.";
    list.replaceChildren(...s.stages.flatMap((st) => {
      const current = s.next?.key === st.key;
      const b = h("button", {
        class: "btn", "aria-pressed": String(st.done), "data-stage": st.key,
        style: `justify-content:flex-start;text-align:left;padding:12px 14px;min-height:56px;${current ? "border-color:var(--amber);" : ""}${st.done ? "color:var(--muted)" : ""}`,
        onclick: async () => {
          try { render(await postTravel({ action: "stage", key: st.key, done: !st.done })); err.textContent = ""; } catch (e) { err.textContent = (e as Error).message; }
        },
      },
      h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0" },
        h("span", { style: "font-weight:600" }, `${st.done ? "Done: " : ""}${st.title}`),
        current && st.one_pocket ? h("span", { class: "kicker amber" }, "One-pocket check") : null,
        current ? h("span", { class: "small", style: "font-weight:400" }, st.line) : null));
      // Section 9.2.2: a box breath at the gate, right under the Gate stage. Offer, never force.
      if (current && st.key === "gate") {
        return [b, h("button", { class: "btn", "data-gate-breath": "", onclick: () => void openProtocol("box", { trigger: "travel", allowSwitch: false }).catch(() => undefined) }, "Box breath at the gate (2 min)")];
      }
      return [b];
    }));
    if (!s.next) list.append(h("p", { class: "card", style: "padding:14px;border-color:var(--amber)" }, "You made it. That was a hard day for routines. Rest counts today."));
  };
  render(t);
  host.show(frame(host,
    heading,
    t.line ? h("p", { style: "color:var(--amber);font-weight:600" }, t.line) : addTime(host, err),
    h("p", { class: "small muted" }, "Today, one thing is enough. Home shows one, not three."),
    list, err,
    h("button", { class: "btn primary", onclick: leave }, "Back to Home"),
    h("button", { class: "btn text", onclick: async () => { try { await postTravel({ action: "off" }); } catch { /* keep going */ } leave(); } }, "End travel day")));
}

/** No flight time yet: one field and one button, so the leave-by line can show. */
function addTime(host: TravelHost, err: HTMLElement): HTMLElement {
  const time = h("input", { type: "time", "aria-label": "Flight time", style: field }) as HTMLInputElement;
  const save = h("button", { class: "btn", style: "flex:none" }, "Set time");
  save.addEventListener("click", async () => {
    if (!time.value) { time.focus(); return; }
    try { stepOn(host, await postTravel({ action: "trip", depart: time.value })); } catch (e) { err.textContent = (e as Error).message; }
  });
  return h("div", { style: "display:flex;flex-direction:column;gap:8px" },
    h("p", { class: "small muted" }, "Add your flight time to get a leave-by time."),
    h("div", { class: "row", style: "gap:8px;align-items:stretch" }, time, save));
}

export function renderTravel(host: TravelHost): boolean {
  if (!/^#travel(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  host.show(frame(host, h("p", { class: "muted" }, "Loading...")));
  void getTravel().then((t) => {
    if (!t) { host.show(frame(host, h("p", {}, "Could not load the travel day. Check your connection."))); return; }
    if (t.on) stepOn(host, t);
    else stepOff(host, t);
  });
  return true;
}
