// "Is this still serving you?" (M5 item 3, MASTER_PROMPT.md section 1A.5). #serving or #serving/<from>.
// Every 4 weeks: one question per screen, one per active ritual: keep, change or drop. Then bring any dropped one back.
// Dropping is a win: "Less app is success."
import { h } from "./dom";

export interface ServingHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type Ritual = { key: string; label: string; what: string; drop: string; line: string };
type State = { due: boolean; active: Ritual[]; dropped: Array<{ key: string; label: string }> };

const leave = () => { location.hash = ""; };

async function post<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/rituals", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as T & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `Save failed (${res.status}). Try again.`);
  return b;
}

function frame(host: ServingHost, kicker: string, ...kids: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, kicker),
        h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(), h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, ...kids));
}

function intro(host: ServingHost, s: State): void {
  const msg = h("p", { class: "small", role: "status" });
  const later = h("button", { class: "btn text small", style: "align-self:flex-start" }, "Not now");
  later.addEventListener("click", async () => {
    later.setAttribute("disabled", "");
    try { const r = await post<{ line: string }>({ snooze: true }); host.show(frame(host, "Still serving you?", h("p", {}, r.line), h("button", { class: "btn primary", onclick: leave }, "Back to Home"))); }
    catch (e) { msg.textContent = (e as Error).message; later.removeAttribute("disabled"); }
  });
  host.show(frame(host, "Still serving you?",
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, "Is this still serving you?"),
    h("p", {}, `Every 4 weeks, one question per ritual: keep it, change it or drop it. ${s.active.length ? `${s.active.length} ${s.active.length === 1 ? "ritual" : "rituals"}, about 1 minute.` : ""}`),
    h("p", { class: "small muted" }, "Dropping a ritual is a good outcome. Less app is success."),
    h("button", { class: "btn primary", onclick: () => ask(host, s, 0, {}) }, "Start"),
    later, msg));
}

function ask(host: ServingHost, s: State, i: number, answers: Record<string, string>): void {
  // A dropped evening review turns its ping off too, so the ping question is skipped.
  const list = s.active.filter((r) => !(r.key === "evening_ping" && answers.evening === "drop"));
  const r = list[i];
  if (!r) { if (s.dropped.length) bringBack(host, s, answers); else void save(host, answers, []); return; }
  const pick = (v: string) => ask(host, s, i + 1, { ...answers, [r.key]: v });
  host.show(frame(host, `Ritual ${i + 1} of ${list.length}`,
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, r.label),
    h("p", {}, r.what),
    h("p", { class: "small muted" }, r.line),
    h("p", { style: "font-weight:600" }, "Is it still serving you?"),
    h("div", { style: "display:flex;flex-direction:column;gap:10px" },
      h("button", { class: "btn", onclick: () => pick("keep") }, "Keep it"),
      h("button", { class: "btn", onclick: () => pick("change") }, "Change it"),
      h("button", { class: "btn", onclick: () => pick("drop") }, "Drop it")),
    h("p", { class: "small muted" }, `If you drop it: ${r.drop}`),
    i > 0 ? h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => ask(host, s, i - 1, answers) }, "Back") : null));
}

function bringBack(host: ServingHost, s: State, answers: Record<string, string>): void {
  const back = new Set<string>();
  const row = h("div", { role: "group", "aria-label": "Bring back", class: "row", style: "gap:8px;flex-wrap:wrap" });
  const draw = () => row.replaceChildren(...s.dropped.map((d) => h("button", {
    class: "btn small", "aria-pressed": String(back.has(d.key)), style: back.has(d.key) ? "border-color:var(--amber);color:var(--amber)" : "",
    onclick: () => { if (back.has(d.key)) back.delete(d.key); else back.add(d.key); draw(); },
  }, d.label)));
  draw();
  host.show(frame(host, "Dropped before",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Bring any back?"),
    h("p", {}, "You dropped these before. Leave them off, or tap one to bring it back."),
    row,
    h("button", { class: "btn primary", onclick: () => void save(host, answers, [...back]) }, "Done")));
}

async function save(host: ServingHost, answers: Record<string, string>, back: string[]): Promise<void> {
  if (!Object.keys(answers).length && !back.length) { host.show(frame(host, "Still serving you?", h("p", {}, "Nothing changed. Next check in 4 weeks."), h("button", { class: "btn primary", onclick: leave }, "Back to Home"))); return; }
  host.show(frame(host, "Still serving you?", h("p", { class: "muted", role: "status" }, "Saving...")));
  try {
    const r = await post<{ line: string }>({ answers, back });
    host.show(frame(host, "Still serving you?",
      h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, Object.values(answers).includes("drop") ? "Less app." : "Done."),
      h("p", {}, r.line),
      h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
  } catch (e) {
    host.show(frame(host, "Still serving you?", h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => void save(host, answers, back) }, "Try again")));
  }
}

export function renderServing(host: ServingHost): boolean {
  if (!/^#serving(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  host.show(frame(host, "Still serving you?", h("p", { class: "muted", role: "status" }, "Loading...")));
  void fetch("/api/rituals", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((s: State | null) => {
    if (!/^#serving/.test(location.hash)) return;
    if (!s) { host.show(frame(host, "Still serving you?", h("p", { role: "status" }, "That did not load. Try again."))); return; }
    if (!s.active.length && !s.dropped.length) { host.show(frame(host, "Still serving you?", h("p", {}, "No rituals to check right now."), h("button", { class: "btn primary", onclick: leave }, "Back to Home"))); return; }
    intro(host, s);
  }).catch(() => host.show(frame(host, "Still serving you?", h("p", { role: "status" }, "That did not load. Try again."))));
  return true;
}
