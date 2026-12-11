// Home v1 (BUILD_LOOP.md M1 item 4). Flow, copy and look follow the home, I'm frozen and timer screens in
// prototype/Main.dc.html. One screen, top to bottom: greeting with today's one thing, the next step with
// Start, top three (tap to complete), "Tell me anything", I'm frozen / Breathe / Evening, outcome counts
// and Your map. No streaks, points or badges (MASTER_PROMPT.md section 1A).
import { h, micIcon } from "../dom";
import { feedbackButton, fixesCard } from "../feedback";
import { focusCard, loadFocus, type FocusHost } from "../focus";
import { sayMore } from "../voice";
import { openMap } from "../map";
import { closeCalm, openProtocol } from "../calm";
import { suggestsCrisis } from "../../../src/shared/crisis";
import { careCard } from "../care";
import { FROZEN_BREATH_SECONDS, focusState, partOfDay } from "../../../src/shared/home";
import * as api from "./api";
import { injectHomeStyles } from "./styles";

type Star = { id: number; name: string; rating: string | null; closed: boolean };

export interface HomeCtx {
  /** Puts a screen in the app root (main.ts: scroll to top, focus the heading, settle taps). */
  show: (el: HTMLElement) => void;
  firstUncoverOpen: boolean;
  resume: () => void;
  constellation: Star[];
}

let ctx: HomeCtx;
let data: api.HomeData | null = null;

const where = (screen: string, context: Record<string, unknown> = {}) => () => ({ screen, context });

function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const t = h("p", { class: "toast", role: "status" }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

function tick(): void {
  try {
    navigator.vibrate?.(8);
  } catch {
    /* not supported */
  }
}

function thinking(text: string): HTMLElement {
  return h("div", { class: "note uc-thinking fade", role: "status" },
    h("div", { class: "breath-ring", "aria-hidden": "true" }, h("div", { class: "breath-orb" })),
    h("span", {}, text));
}

/** Entry from main.ts. */
export function openHome(c: HomeCtx): void {
  ctx = c;
  injectHomeStyles();
  void renderHome();
}

// ---------------------------------------------------------------- Home

async function renderHome(): Promise<void> {
  try {
    data = await api.getHome();
  } catch (e) {
    data = null;
    ctx.show(h("div", { class: "screen uc-home" }, h("h1", {}, "Hi, ", h("em", { class: "gold" }, "Evan.")), h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => void renderHome() }, "Try again")));
    return;
  }
  ctx.show(homeScreen(data));
}

function homeScreen(d: api.HomeData): HTMLElement {
  const now = new Date();
  const one = d.one_thing;
  const fixesSlot = h("div");
  void fixesCard().then((card) => card && fixesSlot.replaceWith(card));
  // Focus v1: the 3 focus threads with Start for a full session. When the top three were not set
  // today, they are the same threads' next steps, so the focus card takes their place.
  const focusHost: FocusHost = { show: ctx.show, home: () => void renderHome(), feedback: () => feedbackButton(where("focus")) };
  const focusSlot = h("div");

  const greeting = h("div", { style: "display:flex;flex-direction:column;gap:8px" },
    h("div", { class: "between" },
      h("p", { class: "kicker" }, now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })),
      feedbackButton(where("home", { one_thing: one?.thread_id ?? null }))),
    h("h1", {}, `Good ${partOfDay(now.getHours())}, `, h("em", { class: "gold" }, "Evan.")),
    one
      ? h("p", { class: "one" }, "Today's one thing: ", h("b", {}, `${one.name}.`), one.why ? h("span", { class: "small muted", style: "display:block;margin-top:4px" }, one.why) : null)
      : h("p", { class: "one" }, ctx.firstUncoverOpen ? "Finish First Uncover and I will pick today's one thing." : "No active thread yet. Tap I'm frozen to find a first step."));

  // M6 item 7: energy and time available, one tap each. The pick for right now weighs them.
  const ns = d.now_state ?? null;
  const chip = (label: string, on: boolean, body: { energy?: string; minutes?: number }, group: string) => h("button", {
    class: "btn small", role: "radio", "aria-checked": String(on), [`data-${group}`]: String(body.energy ?? body.minutes),
    style: `min-height:44px;padding:0 10px;${on ? "border-color:var(--amber);color:var(--amber)" : ""}`,
    onclick: async () => { try { const nd = await api.saveNow(body); data = nd; ctx.show(homeScreen(nd)); } catch { toast("Not saved. Try again."); } },
  }, label);
  const nowRow = one ? h("div", { style: "display:flex;flex-direction:column;gap:6px" },
    h("div", { role: "radiogroup", "aria-label": "Energy", style: "display:grid;grid-template-columns:auto repeat(3,minmax(0,1fr));gap:6px;align-items:center" },
      h("span", { class: "kicker", style: "min-width:52px" }, "Energy"),
      ...(["low", "medium", "high"] as const).map((e) => chip(e === "medium" ? "Med" : e[0]!.toUpperCase() + e.slice(1), ns?.energy === e, { energy: e }, "energy"))),
    h("div", { role: "radiogroup", "aria-label": "Time available", style: "display:grid;grid-template-columns:auto repeat(4,minmax(0,1fr));gap:6px;align-items:center" },
      h("span", { class: "kicker", style: "min-width:52px" }, "Time"),
      ...([15, 30, 60, 120] as const).map((m) => chip(m === 120 ? "2h+" : m === 60 ? "1h" : `${m}m`, ns?.minutes === m, { minutes: m }, "minutes")))) : null;

  // "Too big" (M6 item 3): one tap turns the next step into its first 2 minutes. Start then uses the small step.
  let shownStep: string | null = null;
  const tooBig = one ? h("button", { class: "btn text small", "data-too-big": "", style: "min-height:44px", onclick: async () => {
    tooBig!.setAttribute("disabled", "");
    try {
      const r = await api.frozenStep({ thread_id: one.thread_id, too_big: one.next_step ?? `Find the next step for ${one.name}.` });
      if ("crisis" in r) { stepCard?.replaceWith(careCard(r)); return; }
      shownStep = r.step;
      const line = stepCard?.querySelector(".txt span:last-child");
      if (line) line.textContent = r.step;
      const kicker = stepCard?.querySelector(".txt .kicker");
      if (kicker) kicker.textContent = "First 2 minutes";
      tooBig!.remove();
    } catch { tooBig!.removeAttribute("disabled"); }
  } }, "Too big") : null;
  const stepCard = one
    ? h("div", { class: "card stepcard" },
        h("div", { class: "breath-ring mini", "aria-hidden": "true" }, h("div", { class: "breath-orb" })),
        h("div", { class: "txt" },
          h("span", { class: "kicker" }, "Next step"),
          h("span", {}, one.next_step ?? "No next step yet. Tap Start and spend 2 minutes to find it.")),
        h("div", { style: "display:flex;flex-direction:column;gap:6px;flex:none" },
          h("button", { class: "btn start", onclick: () => focus({ step: shownStep ?? one.next_step ?? `Find the next step for ${one.name}.`, threadId: one.thread_id, from: "next_step" }) }, "Start"),
          tooBig))
    : null;

  const tops = d.top_three.items.length
    ? h("div", { class: "tops" },
        h("span", { class: "kicker" }, d.top_three.travel ? "Today's one thing" : "Top three"),
        d.top_three.items.map((t, i) => topButton(t, i)))
    : null;

  const captureSlot = h("div", { style: "display:flex;flex-direction:column;gap:10px" });
  const tell = h("button", { class: "btn primary tell", onclick: () => openCapture(captureSlot, tell, one?.name ?? null) }, micIcon(22), "Tell me anything");
  captureSlot.append(tell);

  // Reset: pause, refresh and break a spiral (Evan, 2026-12-05). One tap, about 3 minutes.
  // Snap kit (M4 item 1): one big button, DBT STOP in under 60 seconds.
  const snap = h("button", { class: "btn snap-btn", style: "display:flex;justify-content:flex-start;text-align:left;gap:12px;padding:14px 16px;min-height:68px;border-color:var(--amber)", onclick: () => { location.hash = "#snap/home"; } },
    h("span", { "aria-hidden": "true", class: "serif", style: "font-size:24px;color:var(--amber);width:22px;text-align:center" }, "!"),
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "About to snap?"),
      h("span", { class: "small muted" }, "Give me a second. Stop and choose, under 60 seconds")));

  // Skill of the week (M4 item 9): one quiet line, set in the weekly review. Hidden when there is none.
  const skill = h("button", { class: "btn text small skill-btn", hidden: true, style: "align-self:flex-start;text-align:left" });
  void fetch("/api/skill", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((k: { current: { label: string; hash: string } | null } | null) => {
    if (!k?.current) return;
    skill.textContent = `This week's skill: ${k.current.label}`;
    skill.onclick = () => { location.hash = k.current!.hash.replace("/skill", "/home"); };
    skill.hidden = false;
  }).catch(() => undefined);

  // "Is this still serving you?" (M5 item 3): every 4 weeks, until answered or "Not now".
  const serving = h("button", { class: "btn card-btn serving-btn", hidden: true, style: "justify-content:flex-start;text-align:left", onclick: () => { location.hash = "#serving/home"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Is this still serving you?"),
      h("span", { class: "small muted" }, "Keep, change or drop each ritual. About 1 minute")));
  void fetch("/api/rituals", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((k: { due: boolean } | null) => {
    if (k?.due) serving.hidden = false;
  }).catch(() => undefined);

  // Monthly retro (M5 item 4): the first 7 days of a month, until he opens last month's retro.
  const retro = h("button", { class: "btn card-btn retro-btn", hidden: true, style: "justify-content:flex-start;text-align:left", onclick: () => { location.hash = "#retro/home"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Your month in review"),
      h("span", { class: "small muted" }, "What compounds, what leveled off, what to remove")));
  void fetch("/api/retro/due", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((k: { due: boolean } | null) => {
    if (k?.due) retro.hidden = false;
  }).catch(() => undefined);

  // Rest week (M5 item 2): chosen in the weekly review after a plateau. One quiet line; ending it early is one tap.
  const rest = h("div", { class: "row rest-line", hidden: true, style: "gap:8px;flex-wrap:wrap;align-items:center" });
  void fetch("/api/plateau/rest", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((k: { rest_until: string | null } | null) => {
    if (!k?.rest_until) return;
    const until = new Date(`${k.rest_until}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    const end = h("button", { class: "btn text small", onclick: async () => {
      end.setAttribute("disabled", "");
      const r = await fetch("/api/plateau/end-rest", { method: "POST", credentials: "same-origin" }).catch(() => null);
      if (r?.ok) rest.replaceChildren(h("p", { class: "small muted", role: "status" }, "Rest week ended. Pings are back on."));
      else end.removeAttribute("disabled");
    } }, "End it now");
    rest.replaceChildren(h("p", { class: "small muted", style: "flex:1;min-width:200px" }, `Rest week until ${until}. No pings. Nothing is lost.`), end);
    rest.hidden = false;
  }).catch(() => undefined);

  const reset = h("button", { class: "btn reset-btn", onclick: () => { location.hash = "#reset/home"; } },
    h("span", { class: "breath-ring mini", "aria-hidden": "true" }, h("span", { class: "breath-orb" })),
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Pause and reset"),
      h("span", { class: "small muted" }, "3 minutes to break a spiral")));

  // Morning launch (M2 item 1): shown until the day is launched, before 2 PM.
  const morning = h("button", { class: "btn primary morning-btn", hidden: true, onclick: () => { location.hash = "#morning"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Launch your day"),
      h("span", { class: "small", style: "opacity:.8" }, "60 seconds: calendar, top three, first step")));
  void fetch("/api/morning", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((m: { launched: boolean; hour: number; ritual_off?: boolean } | null) => {
    if (m && !m.launched && !m.ritual_off && m.hour >= 4 && m.hour < 14) morning.hidden = false;
  }).catch(() => undefined);

  // Transition coach (M2 item 2): the next switch in the next 3 hours, or the one question after the last one.
  const switchSlot = h("div", { hidden: true });
  void fetch("/api/transitions", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((t: {
    timezone: string; items: Array<{ key: string; title: string; start: string; leave_by: string; wrap_at: string; online: boolean; skip: boolean }>; open: { actual_at: string | null } | null;
  } | null) => {
    if (!t) return;
    const fmt = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: t.timezone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
    const next = t.items.find((i) => !i.skip && Date.parse(i.leave_by) - Date.now() < 3 * 3600000);
    if (next) {
      // Clock times, not a countdown: Home can stay open for an hour and a countdown goes stale (E12).
      const now = Date.now();
      const verb = next.online ? "Join" : "Leave";
      const leaveLine = Date.parse(next.leave_by) <= now ? `${verb} now for the ${fmt(next.start)}` : `${verb} by ${fmt(next.leave_by)} for the ${fmt(next.start)}`;
      const wrapLine = Date.parse(next.wrap_at) <= now ? "Wrap up now." : `Wrap-up alarm at ${fmt(next.wrap_at)}.`;
      switchSlot.replaceChildren(h("button", { class: "btn card-btn switch-btn", style: "justify-content:flex-start;text-align:left", onclick: () => { location.hash = `#transition/${next.key}`; } },
        h("span", { style: "display:flex;flex-direction:column;gap:2px;min-width:0" },
          h("span", { class: "kicker amber" }, "Next switch"),
          h("span", { style: "font-weight:600;overflow-wrap:anywhere" }, next.title),
          h("span", { style: "color:var(--amber)" }, leaveLine),
          h("span", { class: "small muted" }, next.online ? wrapLine : `${wrapLine} Keys, wallet, phone, bag.`))));
      switchSlot.hidden = false;
    } else if (t.open?.actual_at) {
      switchSlot.replaceChildren(h("button", { class: "btn", onclick: () => { location.hash = "#transition"; } }, "One question about your last switch"));
      switchSlot.hidden = false;
    }
  }).catch(() => undefined);

  // Travel day (M8, section 10.3): a flight in today's calendar or "Travel today?" turns it on. One stage at a
  // time, and one thing today, not three. /api/travel also runs the calendar flight check.
  const travelSlot = h("div", { hidden: true });
  const travelDoor = h("button", { class: "btn text small", style: "align-self:center", onclick: () => { location.hash = "#travel/home"; } }, "Travel today?");
  void fetch("/api/travel", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((t: {
    on: boolean; line: string | null; next: { title: string; line: string } | null; top_target: number;
  } | null) => {
    if (!t?.on) return;
    travelDoor.remove();
    travelSlot.replaceChildren(h("button", { class: "btn card-btn travel-btn", style: "justify-content:flex-start;text-align:left;border-color:var(--amber)", onclick: () => { location.hash = "#travel/home"; } },
      h("span", { style: "display:flex;flex-direction:column;gap:2px;min-width:0" },
        h("span", { class: "kicker amber" }, "Travel day"),
        h("span", { style: "font-weight:600" }, t.next ? `Next: ${t.next.title}` : "Landed. Rest counts today."),
        t.line ? h("span", { style: "color:var(--amber)" }, t.line) : null,
        h("span", { class: "small muted" }, "One thing today is enough."))));
    travelSlot.hidden = false;
    // The first Home load of the day may come before the calendar check turned travel on: trim here too.
    if (tops && !d.top_three.travel) {
      tops.querySelectorAll(".top3").forEach((b, i) => { if (i >= t.top_target) b.remove(); });
      const k = tops.querySelector(".kicker");
      if (k) k.textContent = "Today's one thing";
    }
  }).catch(() => undefined);

  // Weekly review (M2 item 3): Friday to Monday, until this week is closed.
  const review = h("button", { class: "btn card-btn review-btn", hidden: true, style: "justify-content:flex-start;text-align:left", onclick: () => { location.hash = "#review"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Weekly review"),
      h("span", { class: "small muted" }, "5 minutes: your week, decisions, one experiment")));
  void fetch("/api/review", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((w: { done: boolean; weekday: number } | null) => {
    if (w && !w.done && [5, 6, 0, 1].includes(w.weekday)) review.hidden = false;
  }).catch(() => undefined);

  // Behavioral activation (M4 item 8): only after two low mornings in a row, once a day, gone after any answer.
  const lift = h("button", { class: "btn card-btn lift-btn", hidden: true, style: "justify-content:flex-start;text-align:left;border-color:var(--amber)", onclick: () => { location.hash = "#lift/home"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Two low mornings"),
      h("span", { class: "small muted" }, "One small thing that matters to you. Not work. 10 minutes.")));
  void fetch("/api/activation", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((a: { offer: boolean } | null) => {
    if (a?.offer) lift.hidden = false;
  }).catch(() => undefined);

  // Coach in a box (Evan, 2026-12-05): one tap to talk it through.
  const coach = h("button", { class: "btn card-btn coach-btn", style: "justify-content:flex-start;gap:12px;text-align:left", onclick: () => { location.hash = "#coach"; } },
    micIcon(20),
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Talk to your coach"),
      h("span", { class: "small muted" }, "Stuck, too many things, or need a plan")));

  const links = h("div", { class: "grid3 links" },
    h("button", { class: "btn", onclick: () => void frozen() }, "I'm frozen"),
    h("button", { class: "btn", onclick: () => location.assign("/breathe?back=/") }, "Breathe"),
    h("button", { class: "btn", onclick: () => location.assign("/evening") }, "Evening"));
  const planSwitch = h("button", { class: "btn text small", style: "align-self:center", onclick: () => { location.hash = "#transition"; } }, "Plan my next switch");

  // Two spaces, one app (Evan, 2026-12-06): this Home is the daily coach; Uncover is the build path.
  const uncover = h("button", { class: "btn uncover-door", style: "display:flex;justify-content:space-between;align-items:center;gap:12px;text-align:left;padding:12px 16px", onclick: () => { location.hash = "#uncover"; } },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:2px" },
      h("span", { style: "font-weight:600" }, "Uncover: build path"),
      h("span", { class: "small muted" }, "What to build next, merges, restart a project")),
    h("span", { "aria-hidden": "true", style: "color:var(--amber);font-size:20px" }, "\u2192"));

  const foot = h("div", { class: "foot" },
    h("span", { class: "small muted" }, d.outcomes.line ?? ""),
    h("button", { class: "btn text", onclick: () => map() }, "Your map"));

  void loadFocus()
    .then((f) => {
      focusSlot.replaceWith(focusCard(f, focusHost));
      if (f.focus.length && !d.top_three.saved) tops?.remove();
    })
    .catch(() => focusSlot.remove());

  return h("div", { class: "screen uc-home stagger" },
    greeting,
    fixesSlot,
    ctx.firstUncoverOpen ? h("button", { class: "btn primary", onclick: ctx.resume }, "Continue First Uncover") : null,
    ctx.firstUncoverOpen ? null : morning,
    travelSlot,
    switchSlot,
    lift, // a low-mood offer shows even while First Uncover is open
    ctx.firstUncoverOpen ? null : review,
    retro, // due only after a month of use, so it shows even while First Uncover is open
    serving, // due only after 4 weeks of use, so it shows even while First Uncover is open
    nowRow,
    stepCard,
    snap,
    skill,
    rest,
    coach,
    reset,
    focusSlot,
    tops,
    captureSlot,
    links,
    h("div", { class: "row", style: "justify-content:center;gap:8px;flex-wrap:wrap" }, planSwitch, travelDoor),
    uncover,
    foot);
}

function topButton(t: api.TopItem, i: number): HTMLElement {
  let done = t.done;
  let busy = false;
  const b = h("button", { class: "top3", "aria-pressed": String(done) }, h("span", { class: "ring", "aria-hidden": "true" }), h("span", { class: "t" }, t.text));
  b.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    done = !done;
    b.setAttribute("aria-pressed", String(done)); // show it at once; undo if the save fails
    tick();
    try {
      const r = await api.setTop(i, done, t.text);
      const travelDay = !!document.querySelector(".travel-btn"); // M8: one thing is the whole target today
      if (travelDay && done && i === 0) toast("Done. On a travel day, that is enough.");
      else if (r.items.length && r.items.every((x) => x.done) && done) toast("All three done. Go live your day.");
    } catch (e) {
      done = !done;
      b.setAttribute("aria-pressed", String(done));
      toast((e as Error).message);
    } finally {
      busy = false;
    }
  });
  return b;
}

function openCapture(slot: HTMLElement, tell: HTMLElement, backTo: string | null): void {
  slot.querySelector(".ok,.care")?.remove();
  const close = () => {
    panel.remove();
    tell.hidden = false;
    tell.focus({ preventScroll: true });
  };
  const panel = sayMore({
    prompt: "Tell me anything. New ideas wait 72 hours in your inbox.",
    context: "capture",
    onCancel: close,
    onText: async (text) => {
      if (suggestsCrisis(text)) {
        // Care first, at once, even offline. The server logs only that the protocol ran; it stores no text.
        void api.capture(text);
        panel.replaceWith(careCard());
        tell.hidden = false;
        return true;
      }
      const r = await api.capture(text);
      if (r.kind === "error") {
        toast(r.message);
        return false;
      }
      if (r.kind === "crisis") {
        panel.replaceWith(careCard(r.crisis));
        tell.hidden = false;
        return true;
      }
      const msg = r.kind === "saved" ? r.message : `Saved on your phone. It goes to your idea inbox when you are back online.${backTo ? ` Back to ${backTo}.` : ""}`;
      panel.replaceWith(h("p", { class: "ok fade", role: "status" }, msg));
      tell.hidden = false;
      tick();
      return true;
    },
  });
  tell.hidden = true;
  slot.append(panel);
}

// ---------------------------------------------------------------- I'm frozen

async function frozen(): Promise<void> {
  const back = h("button", { class: "btn text", style: "align-self:flex-start", onclick: () => void renderHome() }, "Back");
  const head = h("div", { style: "display:flex;flex-direction:column;gap:10px" },
    h("h2", { style: "font-size:28px;line-height:1.2" }, "That's OK. One question."),
    h("p", { style: "font-size:17px" }, "Which thread feels heaviest right now?"));
  const opts = h("div", { class: "stagger", style: "display:flex;flex-direction:column;gap:10px" });
  const result = h("div", { style: "display:flex;flex-direction:column;gap:14px;flex:1" });
  ctx.show(h("div", { class: "screen uc-home fade" }, h("div", { class: "between" }, back, feedbackButton(where("frozen"))), head, opts, result));

  let threads: Array<{ id: number; name: string; domain: string }> = [];
  try {
    threads = (await api.getFrozen()).threads;
  } catch (e) {
    result.append(h("p", { class: "error", role: "alert" }, (e as Error).message));
  }
  let picked: HTMLElement | null = null;
  const choose = (btn: HTMLElement, pick: { thread_id: number } | { text: string }) => {
    picked?.classList.remove("chosen");
    picked?.setAttribute("aria-pressed", "false");
    picked = btn;
    btn.setAttribute("aria-pressed", "true");
    void getStep(pick, result);
  };
  for (const t of threads) {
    const b = h("button", { class: "btn opt", "aria-pressed": "false" }, t.name);
    b.addEventListener("click", () => choose(b, { thread_id: t.id }));
    opts.append(b);
  }
  const other = h("button", { class: "btn opt", "aria-pressed": "false" }, threads.length ? "Something else" : "Tell me what it is");
  other.addEventListener("click", () => {
    result.replaceChildren(sayMore({
      prompt: "What feels heaviest? A few words is enough.",
      context: "frozen",
      onCancel: () => result.replaceChildren(),
      onText: async (text) => {
        picked?.setAttribute("aria-pressed", "false");
        picked = other;
        other.setAttribute("aria-pressed", "true");
        await getStep({ text }, result);
        return true;
      },
    }));
  });
  opts.append(other);
}

let stepSeq = 0;
async function getStep(pick: { thread_id: number } | { text: string }, result: HTMLElement): Promise<void> {
  const seq = ++stepSeq;
  result.replaceChildren(thinking("Finding one small first step..."));
  if ("text" in pick && suggestsCrisis(pick.text)) {
    void api.frozenStep(pick).catch(() => undefined); // logs only that the protocol ran
    result.replaceChildren(careCard());
    return;
  }
  let r: api.FrozenStep | api.Crisis;
  try {
    r = await api.frozenStep(pick);
  } catch (e) {
    if (seq === stepSeq) result.replaceChildren(h("p", { class: "error", role: "alert" }, (e as Error).message));
    return;
  }
  if (seq !== stepSeq) return; // a newer pick won
  if ("crisis" in r) {
    result.replaceChildren(careCard(r));
    return;
  }
  const s = r;
  const start = h("button", { class: "btn primary", onclick: () => focus({ step: s.step, threadId: s.thread?.id ?? null, from: "frozen" }) }, "Start 2 minutes");
  const breathe = h("button", { class: "btn", onclick: async () => {
    // Optional 90-second breath first (calm layer, physiological sigh: 10 cycles of 9 s). Then back here.
    const stop = setTimeout(() => closeCalm(), FROZEN_BREATH_SECONDS * 1000);
    try {
      await openProtocol("sigh", { trigger: "manual", autoStart: true, askMood: false, allowSwitch: false });
    } catch {
      /* the step still works without the breath */
    } finally {
      clearTimeout(stop);
    }
    start.focus({ preventScroll: true });
  } }, "Breathe 90 s first");
  result.replaceChildren(
    h("div", { class: "card fade", style: "gap:8px;padding:18px 20px;border-radius:22px" },
      h("span", { class: "kicker amber" }, "Your 2-minute first step"),
      h("p", { class: "serif", style: "font-size:21px;line-height:1.3" }, s.step),
      h("p", { class: "small muted" }, "Only this step. Stop after 2 minutes if you want.")),
    h("div", { class: "grid2", style: "margin-top:auto" }, breathe, start));
  start.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- 2-minute focus timer

function focus(opts: { step: string; threadId: number | null; from: "frozen" | "next_step" }): void {
  const R = 104;
  const C = 2 * Math.PI * R;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 220 220");
  svg.setAttribute("width", "220");
  svg.setAttribute("height", "220");
  svg.setAttribute("aria-hidden", "true");
  const circle = (cls: string) => {
    const c = document.createElementNS(ns, "circle");
    for (const [k, v] of Object.entries({ cx: "110", cy: "110", r: String(R), fill: "none", "stroke-width": "3", class: cls })) c.setAttribute(k, v);
    return c;
  };
  const fill = circle("fill");
  fill.setAttribute("stroke-linecap", "round");
  fill.setAttribute("stroke-dasharray", C.toFixed(2));
  svg.append(circle("track"), fill);
  const time = h("span", { class: "time", role: "timer", "aria-live": "off" }, "2:00");
  const cue = h("p", { class: "muted", style: "font-size:14px" }, "Focus. I'm here with you.");
  const doneBtn = h("button", { class: "btn done" }, "I started. Done.");
  const stopBtn = h("button", { class: "btn text", style: "align-self:center" }, "Stop");

  const startedAt = performance.now();
  let timer = 0;
  let finished = false;
  let wake: { release: () => Promise<void> } | null = null;
  void (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock
    ?.request("screen").then((w) => (wake = w)).catch(() => undefined);

  const render = () => {
    const st = focusState(performance.now() - startedAt);
    if (time.textContent !== st.label) time.textContent = st.label;
    fill.setAttribute("stroke-dashoffset", (C * st.progress).toFixed(2));
    if (st.over && cue.dataset.over !== "1") {
      cue.dataset.over = "1";
      cue.textContent = "Two minutes. Keep going, or stop here.";
      tick();
    }
  };
  const end = async (started: boolean) => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    wake?.release().catch(() => undefined);
    const seconds = Math.round((performance.now() - startedAt) / 1000);
    let msg = started ? "You started. That is the hard part." : "Stopped. That is fine. The step will wait.";
    try {
      msg = (await api.focusDone({ thread_id: opts.threadId, step: opts.step, seconds, started, from: opts.from })).message;
    } catch {
      /* the timer still ends; the log is a nice-to-have */
    }
    await renderHome();
    toast(msg);
  };
  doneBtn.addEventListener("click", () => void end(true));
  stopBtn.addEventListener("click", () => void end(false));

  ctx.show(h("div", { class: "screen uc-focus fade" },
    h("h2", { class: "sr-only", style: "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)" }, "2-minute focus"),
    cue,
    h("div", { class: "dial" }, svg, time),
    h("p", { class: "serif", style: "font-size:20px;line-height:1.35" }, opts.step),
    doneBtn, stopBtn));
  render();
  timer = window.setInterval(() => {
    if (!doneBtn.isConnected) {
      clearInterval(timer);
      wake?.release().catch(() => undefined);
      return;
    }
    render();
  }, 250);
}

// ---------------------------------------------------------------- Your map (M1 item 3, web/src/map.ts)

function map(): void {
  void openMap({ show: ctx.show, back: () => void renderHome() });
}
