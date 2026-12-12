// Coach in a box (#coach). A short conversation with the coach, voice or text. It knows his threads,
// focus, beliefs, recent days and calendar. Each reply ends with one question or one action, and it
// may offer one app button (reset, breathe, capture, morning, or start focus on a thread).
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { canRecord, sayMore } from "./voice";
import { talkPanel, type TalkAnswer } from "./talk";
import { suggestsCrisis } from "../../src/shared/crisis";
import { THREAD_DOMAINS, type Action } from "../../src/shared/coach";

export interface CoachHost {
  show: (el: HTMLElement) => void;
  feedback: () => HTMLElement;
}

type Msg = { role: "user" | "assistant"; text: string; action?: Action | null };
type Starter = { key: string; label: string; text: string };
type CoachState = { starters: Starter[]; conversation: { id: number; messages: Msg[] } | null; stored: boolean; ready: boolean };

const leave = () => { location.hash = ""; };

// Thread changes from the chat run only after this tap (M6 item 4). The button names the change in full.
async function threadPost(body: Record<string, unknown>): Promise<{ ok?: boolean; open?: number; crisis?: unknown; reason?: string } | null> {
  try {
    const r = await fetch("/api/coach/thread", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return (await r.json().catch(() => null)) as { ok?: boolean; open?: number; reason?: string } | null;
  } catch { return null; }
}

function confirmChange(label: string, body: Record<string, unknown>, done: string, primary = false): HTMLElement {
  const box = h("div", { style: "display:flex;flex-direction:column;gap:6px" });
  const note = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const btn = h("button", { class: primary ? "btn primary" : "btn", "data-thread-change": String(body.kind) }, label);
  btn.addEventListener("click", async () => {
    btn.setAttribute("disabled", "");
    const r = await threadPost(body);
    if (r?.crisis) { box.replaceChildren(careCard(r.crisis as Care)); return; }
    if (!r?.ok) { btn.removeAttribute("disabled"); note.textContent = r?.reason ? `Not saved: ${r.reason}.` : "Not saved. Try again."; return; }
    btn.remove();
    note.textContent = done;
  });
  box.append(btn, note);
  return box;
}

function newThread(name: string): HTMLElement {
  const box = h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:12px" });
  const ask = h("button", { class: "btn", "data-thread-change": "new" }, `Add a thread: ${name}`);
  ask.addEventListener("click", async () => {
    const open = await fetch("/api/coach/thread", { credentials: "same-origin" }).then((r) => r.json() as Promise<{ open: number }>).catch(() => ({ open: 0 }));
    const note = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
    const pick = (domain: string) => h("button", { class: "btn small", style: "min-height:44px", onclick: async () => {
      const r = await threadPost({ kind: "new", name, domain });
      if (r?.crisis) { box.replaceChildren(careCard(r.crisis as Care)); return; }
      if (!r?.ok) { note.textContent = "Not saved. Try again."; return; }
      box.replaceChildren(h("p", { class: "small", role: "status", style: "color:var(--amber)" }, `Added to ${domain}. You now have ${r.open} open threads.`));
    } }, domain);
    const inbox = h("button", { class: "btn text small", onclick: async () => {
      const r = await fetch("/api/home/capture", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: name }) }).catch(() => null);
      box.replaceChildren(h("p", { class: "small", role: "status", style: "color:var(--amber)" }, r?.ok ? "In the idea inbox. It cools for 72 hours." : "Not saved. Try again."));
    } }, "Put it in the idea inbox instead");
    box.replaceChildren(
      h("p", {}, `You have ${open.open} open threads. Finishing beats starting. Add it anyway? Pick its area.`),
      h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" }, ...THREAD_DOMAINS.map(pick)),
      inbox, note);
  });
  box.append(ask);
  return box;
}

function actionButton(a: Action, names: Map<number, string>): HTMLElement {
  const go = (hash: string) => () => { location.hash = hash; };
  const name = (id: number) => names.get(id) ?? "this thread";
  switch (a.kind) {
    case "park": return confirmChange(`Park ${name(a.threadId)} for 30 days`, { kind: "park", thread_id: a.threadId }, "Parked. It comes back in 30 days.");
    case "kill": return confirmChange(`Kill ${name(a.threadId)}`, { kind: "kill", thread_id: a.threadId }, "Killed. Closing a thread is a win.");
    case "step": return confirmChange(`Set next step for ${name(a.threadId)}: ${a.step}`, { kind: "step", thread_id: a.threadId, step: a.step }, "Saved as the next step.", true);
    case "new": return newThread(a.name);
    case "reset": return h("button", { class: "btn", onclick: go("#reset/coach") }, "Take the 3-minute reset");
    case "snap": return h("button", { class: "btn", onclick: go("#snap/coach") }, "Open the Snap kit");
    case "facts": return h("button", { class: "btn", onclick: go("#facts/coach") }, "Check the facts (1 min)");
    case "thought": return h("button", { class: "btn", onclick: go("#thought/coach") }, "Write a thought record (3 min)");
    case "rsd": return h("button", { class: "btn", onclick: go("#rsd/coach") }, "Look at what stung (2 min)");
    case "breathe": return h("button", { class: "btn", onclick: () => location.assign("/breathe?back=/%23coach") }, "Breathe for 2 minutes");
    case "capture": return h("button", { class: "btn", onclick: leave }, "Park it on Home");
    case "morning": return h("button", { class: "btn", onclick: go("#morning") }, "Open the morning launch");
    case "focus": return h("button", { class: "btn primary", onclick: go(`#focus/start/${a.threadId}`) }, `Start focus: ${names.get(a.threadId) ?? "this thread"}`);
  }
}

function bubble(m: Msg, names: Map<number, string>): HTMLElement {
  const mine = m.role === "user";
  return h("div", { class: `coach-msg ${mine ? "me" : "coach"}`, style: `align-self:${mine ? "flex-end" : "flex-start"};max-width:88%;display:flex;flex-direction:column;gap:8px` },
    h("div", {
      style: `padding:12px 14px;border-radius:18px;font-size:15.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;${mine
        ? "background:color-mix(in oklab,var(--amber) 16%,var(--card-2));border:1px solid color-mix(in oklab,var(--amber) 35%,transparent)"
        : "background:var(--card-2);border:1px solid var(--line-2)"}`,
    }, m.text),
    m.action ? actionButton(m.action, names) : null);
}

export async function loadCoach(): Promise<CoachState> {
  const res = await fetch("/api/coach", { credentials: "same-origin" });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`Could not open the coach (${res.status}). Check your connection and try again.`);
  return res.json();
}

function chat(host: CoachHost, s: CoachState, names: Map<number, string>): void {
  let convId: number | null = s.conversation?.id ?? null;
  let starter: string | null = null;
  const msgs: Msg[] = [...(s.conversation?.messages ?? [])];
  // Talk mode: the composer holds the talk panel instead of the text box.
  let talk: { el: HTMLElement; stop: () => void } | null = null;
  const list = h("div", { class: "coach-list", role: "log", "aria-live": "polite", style: "display:flex;flex-direction:column;gap:12px" });
  const composer = h("div", {});
  const status = h("p", { class: "small muted", role: "status" });
  const starters = h("div", { style: "display:flex;flex-wrap:wrap;gap:8px" },
    s.starters.map((st) => h("button", { class: "btn small", style: "min-height:44px", onclick: () => {
      // Anger needs the body first, not a chat: the snap quick start opens the Snap kit (under 60 seconds).
      if (st.key === "snap") { location.hash = "#snap/coach"; return; }
      // A sting needs a fact and story split before a chat: it opens the RSD reframe.
      if (st.key === "stung") { location.hash = "#rsd/coach"; return; }
      starter = st.key; void send(st.text);
    } }, st.label)));

  // "New" is built once and shown as soon as there is a turn (it was missing until the screen reopened).
  const talkBtn = h("button", { class: "btn text small", onclick: () => {
    if (talk) return;
    status.textContent = "";
    talk = talkPanel({ ask: (t) => turn(t), onExit: () => { talk = null; talkBtn.hidden = false; newComposer(); } });
    talkBtn.hidden = true;
    newComposer();
  } }, "Talk");
  talkBtn.hidden = !canRecord();
  // Leaving the coach by any route turns the mic off.
  const offOnLeave = () => { if (!/^#coach\/?$/.test(location.hash)) { talk?.stop(); talk = null; window.removeEventListener("hashchange", offOnLeave); } };
  window.addEventListener("hashchange", offOnLeave);
  const newBtn = h("button", { class: "btn text small", onclick: () => { convId = null; starter = null; msgs.length = 0; status.textContent = ""; draw(); newComposer(); } }, "New");
  const draw = () => {
    list.replaceChildren(...msgs.map((m) => bubble(m, names)));
    starters.hidden = msgs.length > 0;
    newBtn.hidden = msgs.length === 0;
    requestAnimationFrame(() => composer.scrollIntoView({ block: "end", behavior: "smooth" }));
  };
  // keep: text to put back in the box (a send that failed keeps what he typed).
  const newComposer = (keep = "") => talk ? composer.replaceChildren(talk.el) : composer.replaceChildren(sayMore({
    value: keep,
    prompt: msgs.length ? "Reply" : "What is going on?",
    placeholder: "Type, or tap the mic.",
    saveLabel: "Send",
    context: "coach",
    onText: (t) => send(t),
  }));

  const showCare = (care?: Care) => {
    talk?.stop();
    talk = null;
    talkBtn.hidden = !canRecord();
    composer.replaceChildren(care ? careCard(care) : careCard(), h("button", { class: "btn text", style: "align-self:center", onclick: () => newComposer() }, "Back"));
  };
  async function send(text: string): Promise<boolean> {
    const a = await turn(text);
    return a !== null;
  }
  /** One turn. Resolves with the reply, "crisis" (care shown), or null (error shown, text kept). */
  async function turn(text: string): Promise<TalkAnswer> {
    if (suggestsCrisis(text)) { showCare(); return "crisis"; }
    const history = msgs.slice(-16).map(({ role, text: t }) => ({ role, text: t }));
    msgs.push({ role: "user", text });
    draw();
    if (!talk) composer.replaceChildren(h("div", { class: "note uc-thinking fade", role: "status" },
      h("div", { class: "breath-ring", "aria-hidden": "true" }, h("div", { class: "breath-orb" })), h("span", {}, "Thinking...")));
    try {
      const res = await fetch("/api/coach/message", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, history, conversation_id: convId, starter, ...(talk ? { voice: true } : {}) }),
      });
      const b = (await res.json().catch(() => ({}))) as { reply?: string; action?: Action | null; conversation_id?: number | null; crisis?: Care; error?: string };
      if (b.crisis) {
        msgs.pop();
        draw();
        showCare(b.crisis);
        return "crisis";
      }
      if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
      if (!res.ok || !b.reply) {
        throw new Error(b.error === "budget" ? "The coach is paused: this month's API budget is used up. Everything else still works."
          : b.error === "coach_not_configured" ? "The coach needs the Claude API key on the server."
          : `The coach did not answer (${res.status}). Try again.`);
      }
      convId = b.conversation_id ?? convId;
      msgs.push({ role: "assistant", text: b.reply, action: b.action ?? null });
      status.textContent = "";
      draw();
      if (!talk) newComposer();
      return { reply: b.reply };
    } catch (e) {
      msgs.pop();
      draw();
      if (!talk) newComposer(starter && msgs.length === 0 ? "" : text);
      status.textContent = (e as Error).message;
      return null;
    }
  }

  host.show(h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Coach"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          talkBtn,
          newBtn,
          h("button", { class: "btn text small", onclick: () => { talk?.stop(); leave(); } }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" },
      h("div", {},
        h("h1", {}, "What do you ", h("em", { class: "gold" }, "need?")),
        h("p", { class: "muted small", style: "margin-top:6px" }, "I know your threads, focus and day. One step at a time. I never send anything for you.")),
      s.ready ? null : h("p", { class: "note" }, "The coach needs the Claude API key on the server."),
      starters, list, status, composer)));
  draw();
  newComposer();
}

export function renderCoach(host: CoachHost): boolean {
  if (!/^#coach\/?$/.test(location.hash)) return false;
  host.show(h("div", { class: "screen center" }, h("p", { class: "muted", role: "status" }, "Opening your coach...")));
  Promise.all([loadCoach(), fetch("/api/focus", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)])
    .then(([s, f]) => {
      if (!/^#coach\/?$/.test(location.hash)) return;
      const names = new Map<number, string>();
      for (const t of (f?.others ?? []) as Array<{ id: number; name: string }>) names.set(t.id, t.name);
      for (const t of (f?.focus ?? []) as Array<{ id: number; name: string }>) names.set(t.id, t.name);
      chat(host, s, names);
    })
    .catch((e) => host.show(h("div", { class: "screen" }, h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => renderCoach(host) }, "Try again"))));
  return true;
}
