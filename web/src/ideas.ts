// Idea inbox, novelty gate and shiny-object mirror (M10 item 2; MASTER_PROMPT.md sections 1B.3, 1B.4 and 10.7).
// #ideas or #ideas/<from>. The list (newest first, how long each has cooled), then one idea: cooling, score
// (4 taps), add to a thread, or a new thread with one in, one out. Park or kill is one tap.
import { h } from "./dom";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { THREAD_DOMAINS } from "../../src/shared/coach";
import { MIRROR_QUESTION, PASS_SCORE, SCORE_QUESTIONS, type ScoreKey, type ScoreParts } from "../../src/shared/ideas";

export interface IdeasHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Idea = {
  id: number; idea: string; captured_at: string; cooling_until: string; cooling: boolean; age: string;
  score: number | null; parts: ScoreParts | null; verdict: "promote" | "merge" | "park" | null; line: string | null;
  open_count: number; outcome: string | null;
};
type Thread = { id: number; name: string; domain: string; status: string };
type List = { ideas: Idea[]; counts: { inbox: number; ready: number; parked: number }; active_threads: number; open_threads: number; cap: number; one_out: boolean; seven: Thread[]; threads: Thread[]; north_stars: string[] };

const close = () => { location.hash = /^#ideas\/uncover/.test(location.hash) ? "#uncover" : ""; };
const title = (t: string) => h("h1", { class: "serif", style: "font-size:28px;line-height:1.15;overflow-wrap:anywhere" }, t);
const field = "width:100%;min-height:52px;padding:12px 14px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;resize:vertical";

function frame(host: IdeasHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, step ? `Ideas · ${step}` : "Ideas"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: close }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

class CallError extends Error { constructor(msg: string, public body: Record<string, unknown> = {}) { super(msg); } }

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401) throw new CallError("Your session ended. Reload the page to sign in again.");
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new CallError(typeof data.reason === "string" ? `${data.reason[0]!.toUpperCase()}${data.reason.slice(1)}.` : `That did not work (${r.status}). Check your connection and try again.`, data);
  return data as T;
}

/** "Monday at 3:40 PM". */
function readyDay(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { weekday: "long" })} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

function statusLine(i: Idea): string {
  if (i.cooling) return `Cooling. Ready on ${readyDay(i.cooling_until)}.`;
  if (i.score !== null) return `Score ${i.score} of 20.`;
  return "Ready to score.";
}

function failed(host: IdeasHost, e: unknown, retry: () => void): void {
  host.show(frame(host, "", title("That did not work."), h("p", {}, (e as Error).message),
    h("button", { class: "btn primary", onclick: retry }, "Try again"),
    h("button", { class: "btn", onclick: () => void list(host) }, "Back to ideas")));
}

function ideaCard(host: IdeasHost, i: Idea, data: List): HTMLElement {
  return h("button", { class: "btn", style: "display:flex;justify-content:flex-start;text-align:left;padding:14px 16px;min-height:72px;height:auto", onclick: () => void openIdea(host, i.id, data) },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;width:100%" },
      h("span", { style: "font-weight:600;font-size:16px;line-height:1.35;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden" }, i.idea),
      h("span", { class: "small", style: "color:var(--muted)" }, `${i.age}. ${statusLine(i)}`)));
}

export async function list(host: IdeasHost): Promise<void> {
  let data: List;
  try { data = await call<List>("/api/ideas"); } catch (e) { failed(host, e, () => void list(host)); return; }
  const inbox = data.ideas.filter((i) => i.outcome === null);
  const parked = data.ideas.filter((i) => i.outcome === "parked");
  host.show(frame(host, "",
    title("Idea inbox"),
    h("p", { class: "muted" }, "Each idea cools for 72 hours. Then you score it. A new thread needs room in your active 7: one in, one out."),
    h("p", { class: "small muted" }, `Your active 7 has ${data.active_threads} of ${data.cap} threads.`),
    inbox.length ? null : h("p", { class: "card", style: "padding:14px;margin:0" }, "No new ideas. Capture one from Home when it comes. Then go back to your thread."),
    ...inbox.map((i) => ideaCard(host, i, data)),
    parked.length ? h("p", { class: "kicker", style: "margin-top:8px" }, `Parked (${parked.length})`) : null,
    ...parked.map((i) => ideaCard(host, i, data)),
    h("button", { class: "btn text", onclick: close }, "Close")));
}

async function openIdea(host: IdeasHost, id: number, data: List): Promise<void> {
  let r: { idea: Idea; mirror: boolean; week_opens: number };
  try { r = await call("/api/ideas/" + id + "/open", {}); } catch (e) { failed(host, e, () => void openIdea(host, id, data)); return; }
  if (r.mirror) mirror(host, r.idea, r.week_opens, data);
  else detail(host, r.idea, data);
}

/** Shiny-object mirror (section 1B.4). */
function mirror(host: IdeasHost, i: Idea, opens: number, data: List): void {
  host.show(frame(host, "Check",
    h("p", { class: "kicker amber" }, "Shiny-object check"),
    title(MIRROR_QUESTION),
    h("p", { class: "muted" }, `You opened this idea ${opens} times this week.`),
    h("p", { class: "card", style: "padding:14px;margin:0;overflow-wrap:anywhere" }, i.idea),
    h("button", { class: "btn primary", onclick: () => detail(host, i, data) }, "It is better. Show it"),
    i.outcome === "parked"
      ? h("button", { class: "btn", onclick: () => void list(host) }, "It is new. Leave it parked")
      : h("button", { class: "btn", onclick: () => void act(host, i, "park") }, "It is new. Park it")));
}

async function act(host: IdeasHost, i: Idea, action: "park" | "kill"): Promise<void> {
  try { await call(`/api/ideas/${i.id}/${action}`, {}); } catch (e) { failed(host, e, () => void act(host, i, action)); return; }
  done(host, action === "park" ? "Parked." : "Killed.", action === "park" ? "It stays in the inbox under Parked. Back to your thread." : "One less thing to carry. Back to your thread.");
}

function done(host: IdeasHost, head: string, body: string): void {
  host.show(frame(host, "Done", title(head), h("p", {}, body),
    h("button", { class: "btn primary", onclick: () => void list(host) }, "Back to ideas"),
    h("button", { class: "btn", onclick: close }, "Close")));
}

function detail(host: IdeasHost, i: Idea, data: List): void {
  const parkKill = [
    i.outcome === "parked" ? null : h("button", { class: "btn status park", onclick: () => void act(host, i, "park") }, "Park it"),
    h("button", { class: "btn status dead", onclick: () => void act(host, i, "kill") }, "Kill it"),
  ];
  const passes = i.score !== null && i.score >= PASS_SCORE;
  const next: Array<HTMLElement | null> = [];
  if (i.cooling) {
    next.push(h("p", { class: "card", style: "padding:14px;margin:0;color:var(--amber)" }, `Cooling. Ready on ${readyDay(i.cooling_until)}.`),
      h("p", { class: "small muted" }, "New ideas feel best on day one. Look again when it has cooled."));
  } else if (i.score === null) {
    next.push(h("button", { class: "btn primary", onclick: () => score(host, i, data) }, "Score it (4 taps)"));
  } else {
    next.push(h("p", { class: "card", style: "padding:14px;margin:0" }, i.line ?? `Score ${i.score} of 20.`));
    if (i.verdict === "merge") next.push(h("button", { class: "btn primary", onclick: () => merge(host, i, data) }, "Add it to a thread"));
    if (passes) next.push(h("button", { class: i.verdict === "merge" ? "btn" : "btn primary", onclick: () => promote(host, i, data) }, i.verdict === "merge" ? "Make a new thread" : "Make it a thread"));
    next.push(h("button", { class: "btn text", onclick: () => score(host, i, data) }, "Score again"));
  }
  host.show(frame(host, i.outcome === "parked" ? "Parked" : "Idea",
    h("p", { class: "serif", style: "font-size:22px;line-height:1.35;margin:0;overflow-wrap:anywhere" }, i.idea),
    h("p", { class: "small muted" }, `${i.age}. Opened ${i.open_count} ${i.open_count === 1 ? "time" : "times"}.`),
    ...next, ...parkKill,
    h("button", { class: "btn text", onclick: () => void list(host) }, "Back to ideas")));
}

function score(host: IdeasHost, i: Idea, data: List): void {
  const picked: Partial<Record<ScoreKey, number>> = { ...(i.parts ?? {}) };
  const msg = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const rows = SCORE_QUESTIONS.map((q) => {
    const btns: HTMLElement[] = [];
    const set = (n: number) => { picked[q.key] = n; btns.forEach((b, k) => b.setAttribute("aria-checked", String(k + 1 === n))); };
    for (let n = 1; n <= 5; n++) {
      btns.push(h("button", { class: "chip", role: "radio", "aria-checked": String(picked[q.key] === n), "aria-label": n === 1 ? `1, ${q.low}` : n === 5 ? `5, ${q.high}` : String(n), style: "min-width:48px;min-height:48px;padding:0;display:inline-flex;align-items:center;justify-content:center", onclick: () => set(n) }, String(n)));
    }
    const id = `idea-q-${q.key}`;
    return h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
      h("p", { id, style: "font-weight:600;margin:0" }, q.question),
      q.key === "fit" && data.north_stars.length
        ? h("ul", { class: "small muted", style: "margin:0;padding-left:18px" }, ...data.north_stars.map((s) => h("li", {}, s)))
        : q.key === "fit" ? h("p", { class: "small muted", style: "margin:0" }, "No north stars yet. Set them in Uncover, What success looks like.") : null,
      h("div", { role: "radiogroup", "aria-labelledby": id, style: "display:flex;gap:6px;flex-wrap:wrap" }, ...btns),
      h("p", { class: "small muted", style: "margin:0" }, `1 is ${q.low.toLowerCase()}. 5 is ${q.high.toLowerCase()}.`));
  });
  const save = h("button", { class: "btn primary" }, "Save the score");
  save.addEventListener("click", async () => {
    const p = picked as ScoreParts;
    if (!SCORE_QUESTIONS.every((q) => picked[q.key])) { msg.textContent = "Tap a number for each of the 4."; return; }
    save.setAttribute("disabled", "");
    try {
      const r = await call<{ idea: Idea }>(`/api/ideas/${i.id}/score`, p);
      detail(host, r.idea, data);
    } catch (e) { msg.textContent = (e as Error).message; save.removeAttribute("disabled"); }
  });
  host.show(frame(host, "Score",
    title("Score this idea."),
    h("p", { class: "muted", style: "overflow-wrap:anywhere" }, i.idea),
    h("p", { class: "small muted" }, `A small idea that fits and gives you energy scores high. It needs ${PASS_SCORE} of 20 to become a thread. High overlap means: add it to that thread.`),
    ...rows, msg, save,
    h("button", { class: "btn text", onclick: () => detail(host, i, data) }, "Back")));
}

function merge(host: IdeasHost, i: Idea, data: List): void {
  const msg = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  host.show(frame(host, "Add",
    title("Which thread does it belong to?"),
    h("p", { class: "muted", style: "overflow-wrap:anywhere" }, i.idea),
    data.threads.length ? null : h("p", {}, "You have no open threads."),
    ...data.threads.map((t) => h("button", { class: "btn opt", onclick: async () => {
      try {
        const r = await call<{ thread_name: string }>(`/api/ideas/${i.id}/merge`, { thread_id: t.id });
        done(host, "Added.", `The idea is now a note on ${r.thread_name}. No new thread.`);
      } catch (e) { msg.textContent = (e as Error).message; }
    } }, `${t.name} (${t.domain})`)),
    msg,
    h("button", { class: "btn text", onclick: () => detail(host, i, data) }, "Back")));
}

function promote(host: IdeasHost, i: Idea, data: List): void {
  const msg = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const name = h("input", { id: "idea-thread-name", "aria-label": "Thread name", maxlength: "80", style: field }) as HTMLInputElement;
  name.value = i.idea.replace(/\s+/g, " ").trim().slice(0, 80);
  let domain: string | null = null;
  const domBtns = THREAD_DOMAINS.map((d) => {
    const b = h("button", { class: "chip", role: "radio", "aria-checked": "false", style: "min-height:48px", onclick: () => { domain = d; domBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b))); } }, d === "Joy+Revenue" ? "Joy + revenue" : d);
    return b;
  });
  let outId: number | null = null;
  let outDecision: "park" | "finish" | "kill" | null = null;
  const outBtns: HTMLElement[] = [];
  const decBtns: HTMLElement[] = [];
  const outPart = data.one_out ? h("div", { style: "display:flex;flex-direction:column;gap:8px" },
    h("p", { class: "kicker amber", style: "margin:8px 0 0" }, "One in, one out"),
    h("p", { id: "idea-out-label", style: "margin:0" }, `Your active ${data.cap} is full. Pick one of them to close first.`),
    h("div", { role: "radiogroup", "aria-labelledby": "idea-out-label", style: "display:flex;flex-direction:column;gap:6px" },
      ...data.seven.map((t) => {
        const b = h("button", { class: "btn opt", role: "radio", "aria-checked": "false", onclick: () => { outId = t.id; outBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b))); } }, `${t.name} (${t.domain})`);
        outBtns.push(b);
        return b;
      })),
    h("p", { id: "idea-dec-label", style: "margin:4px 0 0" }, "What happens to it?"),
    h("div", { role: "radiogroup", "aria-labelledby": "idea-dec-label", style: "display:flex;gap:6px;flex-wrap:wrap" },
      ...(["park", "finish", "kill"] as const).map((d) => {
        const b = h("button", { class: "chip", role: "radio", "aria-checked": "false", style: "min-height:48px", onclick: () => { outDecision = d; decBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b))); } }, d === "park" ? "Park it" : d === "finish" ? "It is finished" : "Kill it");
        decBtns.push(b);
        return b;
      }))) : null;
  const go = h("button", { class: "btn primary" }, "Make the thread");
  go.addEventListener("click", async () => {
    const n = name.value.replace(/\s+/g, " ").trim();
    if (n.length < 2) { msg.textContent = "Name the thread."; return; }
    if (!domain) { msg.textContent = "Pick an area."; return; }
    if (suggestsCrisis(n)) { host.show(frame(host, "Care", careCard())); return; }
    if (data.one_out && (!outId || !outDecision)) { msg.textContent = "Pick one thread to close, and what happens to it."; return; }
    go.setAttribute("disabled", "");
    try {
      const r = await call<{ crisis?: unknown; out?: string | null }>(`/api/ideas/${i.id}/promote`, { name: n, domain, out: data.one_out ? { thread_id: outId, decision: outDecision } : undefined });
      if (r.crisis) { host.show(frame(host, "Care", careCard())); return; }
      done(host, "New thread.", r.out ? `${n} is now a thread in your active 7. ${r.out} made room for it.` : `${n} is now a thread in your active 7. Give it a first step in Focus.`);
    } catch (e) {
      if (e instanceof CallError && e.body.error === "one_out") {
        // The active 7 changed since this screen loaded: show it again with the one-out step.
        try { promote(host, i, await call<List>("/api/ideas")); } catch (e2) { failed(host, e2, () => void list(host)); }
        return;
      }
      msg.textContent = (e as Error).message;
      go.removeAttribute("disabled");
    }
  });
  host.show(frame(host, "New thread",
    title("Make it a thread."),
    h("label", { for: "idea-thread-name", style: "font-weight:600" }, "Thread name"),
    name,
    h("p", { id: "idea-area-label", style: "font-weight:600;margin:4px 0 0" }, "Area"),
    h("div", { role: "radiogroup", "aria-labelledby": "idea-area-label", style: "display:flex;gap:6px;flex-wrap:wrap" }, ...domBtns),
    outPart, msg, go,
    h("button", { class: "btn text", onclick: () => detail(host, i, data) }, "Back")));
}

export function renderIdeas(host: IdeasHost): boolean {
  if (!/^#ideas(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  host.show(frame(host, "", h("p", { class: "muted" }, "Loading...")));
  void list(host);
  return true;
}
