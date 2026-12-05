// Morning launch (M2 item 1, MASTER_PROMPT.md section 10.1). One screen, 60 seconds or less:
// your day from the calendars, three taps (energy, sleep, mood), a pre-filled top three to confirm
// or edit, the first physical step for task one, then start the first focus session.
import { h } from "./dom";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { ENERGY, MOOD, SLEEP, firstPhysicalStep, threadForTask } from "../../src/shared/morning";

export interface MorningHost {
  show: (el: HTMLElement) => void;
  feedback: () => HTMLElement;
}

type Ev = { title: string; start: string; end: string; allDay: boolean; location: string | null; source: string };
export type MorningState = {
  date: string;
  timezone: string;
  hour: number;
  launched: boolean;
  checkin: { energy: number | null; sleep: string | null; mood_saved: boolean; top_three: string[] } | null;
  suggested: string[];
  focus: Array<{ id: number; name: string; next_step: string | null }>;
  first_step: string | null;
  calendar: { connected: boolean; sources: Array<{ name: string; ok: boolean }>; events: Ev[]; free: Array<{ start: string; end: string; minutes: number }>; line: string | null };
};

export async function loadMorning(): Promise<MorningState> {
  const res = await fetch("/api/morning", { credentials: "same-origin" });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`Could not load your morning (${res.status}). Check your connection and try again.`);
  return res.json();
}

const leave = () => { location.hash = ""; };

function frame(host: MorningHost, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Morning launch"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:18px" }, ...children));
}

/** Five buttons in a row. `labels[i]` names value i + 1 (or the key, for sleep). */
function taps(label: string, items: Array<{ value: string; big: string; small: string }>, selected: string | null, onPick: (v: string) => void): HTMLElement {
  const row = h("div", { role: "radiogroup", "aria-label": label, style: "display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px" });
  const draw = (sel: string | null) => row.replaceChildren(...items.map((it) => h("button", {
    class: "btn", role: "radio", "aria-checked": sel === it.value ? "true" : "false", "aria-label": `${label}: ${it.small}`,
    style: `min-height:58px;padding:0 2px;display:flex;flex-direction:column;gap:2px;align-items:center;justify-content:center;${sel === it.value ? "border-color:var(--amber);color:var(--amber)" : ""}`,
    onclick: () => { onPick(it.value); draw(it.value); },
  }, h("span", { class: "serif", style: "font-size:19px" }, it.big), h("span", { style: "font-size:10px;line-height:1.2;color:var(--muted);text-align:center" }, it.small))));
  draw(selected);
  return h("div", { style: "display:flex;flex-direction:column;gap:8px" }, h("p", { class: "kicker" }, label), row);
}

function dayCard(s: MorningState): HTMLElement {
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: s.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const c = s.calendar;
  if (!c.connected) {
    return h("div", { class: "note", style: "display:flex;flex-direction:column;gap:6px" },
      h("p", { class: "kicker" }, "Your day"),
      h("p", {}, "Your calendars are not connected yet. Today's plan uses your focus threads only."));
  }
  const failed = c.sources.filter((x) => !x.ok).map((x) => x.name);
  const allDay = c.events.filter((e) => e.allDay);
  const timed = c.events.filter((e) => !e.allDay);
  return h("div", { class: "card", style: "display:flex;flex-direction:column;gap:10px;padding:18px" },
    h("p", { class: "kicker" }, "Your day"),
    h("p", { style: "font-size:15px;line-height:1.45" }, c.line ?? ""),
    allDay.length ? h("p", { class: "small muted" }, `All day: ${allDay.map((e) => e.title).join(", ")}`) : null,
    timed.length
      ? h("ul", { class: "day-list", style: "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px" },
        timed.map((e) => h("li", { style: "display:flex;gap:12px;align-items:baseline" },
          h("span", { class: "small", style: "flex:none;width:66px;color:var(--amber);font-variant-numeric:tabular-nums" }, fmt(e.start)),
          h("span", { style: "font-size:15px;min-width:0;overflow-wrap:anywhere" }, e.title))))
      : null,
    failed.length ? h("p", { class: "small muted", role: "status" }, `Could not read ${failed.join(" and ")} this time. The rest of the plan still works.`) : null);
}

function launched(host: MorningHost, s: MorningState, seconds: number | null, top: string[]): void {
  const one = threadForTask(top[0] ?? "", s.focus);
  host.show(frame(host,
    h("div", { class: "breath-ring", style: "width:120px;height:120px;align-self:center;margin:6px 0", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:100px;height:100px" })),
    h("h1", { style: "text-align:center" }, "Day ", h("em", { class: "gold" }, "launched.")),
    seconds != null ? h("p", { class: "muted", style: "text-align:center" }, `${seconds} ${seconds === 1 ? "second" : "seconds"}.`) : null,
    top[0] ? h("div", { class: "note", style: "display:flex;flex-direction:column;gap:6px" },
      h("p", { class: "kicker" }, "First step, 2 minutes"),
      h("p", { style: "font-size:16px;line-height:1.45" }, firstPhysicalStep(top[0]))) : null,
    h("div", { style: "display:flex;flex-direction:column;gap:10px;margin-top:auto" },
      one ? h("button", { class: "btn primary", onclick: () => { location.hash = `#focus/start/${one.id}`; } }, `Start focus: ${one.name}`) : null,
      h("button", { class: one ? "btn" : "btn primary", onclick: leave }, "Home"))));
}

function plan(host: MorningHost, s: MorningState): void {
  const started = Date.now();
  let energy: number | null = s.checkin?.energy ?? null;
  let sleep: string | null = s.checkin?.sleep ?? null;
  let mood: number | null = null;
  const start = s.checkin?.top_three.length ? s.checkin.top_three : s.suggested;
  // One-line tasks that wrap and grow, so a long task shows in full at 390 px (docs/experiments.md E6).
  const inputs = [0, 1, 2].map((i) => {
    const t = h("textarea", {
      rows: 1, "aria-label": `Task ${i + 1}`, placeholder: i === 0 ? "The one thing that matters most" : "Optional", enterkeyhint: "next",
      style: "min-height:52px;border-radius:14px;line-height:1.4;padding:13px 14px;resize:none;overflow:hidden;box-shadow:none",
    }) as HTMLTextAreaElement;
    t.value = start[i] ?? "";
    const fit = () => { t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; };
    t.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
    t.addEventListener("input", () => { if (/[\r\n]/.test(t.value)) t.value = t.value.replace(/\s*[\r\n]+\s*/g, " "); fit(); });
    requestAnimationFrame(fit);
    return t;
  });
  const step = h("p", { style: "font-size:15px;line-height:1.45" });
  const drawStep = () => { step.textContent = inputs[0]!.value.trim() ? firstPhysicalStep(inputs[0]!.value) : "Write task one, and I will give you a 2-minute first step."; };
  inputs[0]!.addEventListener("input", drawStep);
  drawStep();
  const err = h("p", { class: "error", role: "alert" });
  const slot = h("div", { style: "display:flex;flex-direction:column;gap:10px" });
  const go = h("button", { class: "btn primary", onclick: async () => {
    const top = inputs.map((x) => x.value.trim()).filter(Boolean);
    if (!top.length) { err.textContent = "Write at least task one."; inputs[0]!.focus(); return; }
    if (suggestsCrisis(top.join(" "))) { slot.replaceChildren(careCard()); return; }
    go.setAttribute("disabled", "");
    err.textContent = "";
    const seconds = Math.round((Date.now() - started) / 1000);
    try {
      const res = await fetch("/api/morning", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ energy, sleep, mood, top_three: top, seconds }),
      });
      if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
      if (!res.ok) throw new Error(`Save failed (${res.status}). Check your connection and try again.`);
      const b = (await res.json()) as { crisis?: unknown };
      if (b.crisis) { slot.replaceChildren(careCard()); go.removeAttribute("disabled"); return; }
      navigator.vibrate?.(8);
      launched(host, s, seconds, top);
    } catch (e) {
      err.textContent = (e as Error).message;
      go.removeAttribute("disabled");
    }
  } }, s.launched ? "Save changes" : "Launch the day");

  const nums = (labels: readonly string[]) => labels.map((l, i) => ({ value: String(i + 1), big: String(i + 1), small: l }));
  const greet = s.hour < 12 ? "Good morning" : s.hour < 17 ? "Good afternoon" : "Good evening";
  const when = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${s.date}T12:00:00Z`));
  host.show(frame(host,
    h("div", {},
      h("p", { class: "kicker amber" }, when),
      h("h1", {}, `${greet}, `, h("em", { class: "gold" }, "Evan."))),
    dayCard(s),
    taps("Energy", nums(ENERGY), energy ? String(energy) : null, (v) => { energy = Number(v); }),
    taps("Sleep", SLEEP.map((x, i) => ({ value: x.key, big: ["<5", "5-6", "6-7", "7-8", "8+"][i]!, small: x.label })), sleep, (v) => { sleep = v; }),
    taps("Mood", nums(MOOD), null, (v) => { mood = Number(v); }),
    h("div", { style: "display:flex;flex-direction:column;gap:8px" },
      h("p", { class: "kicker" }, "Top three"),
      h("p", { class: "small muted" }, s.suggested.length ? "I filled these from last night and your focus threads. Edit any line." : "Write up to three. Task one matters most."),
      ...inputs),
    h("div", { class: "note", style: "display:flex;flex-direction:column;gap:6px" },
      h("p", { class: "kicker" }, "First step for task one"), step),
    slot, err, go,
    h("button", { class: "btn text", style: "align-self:center", onclick: leave }, "Skip today")));
}

export function renderMorning(host: MorningHost): boolean {
  if (!/^#morning\/?$/.test(location.hash)) return false;
  host.show(frame(host, h("p", { class: "muted", role: "status" }, "Getting your day...")));
  loadMorning()
    .then((s) => { if (/^#morning\/?$/.test(location.hash)) plan(host, s); })
    .catch((e) => host.show(frame(host, h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => renderMorning(host) }, "Try again"))));
  return true;
}
