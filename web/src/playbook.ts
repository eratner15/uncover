// Playbook (M3 item 5): rules that work for Evan, by category. Confirm, graduate (automatic now, the app stops
// prompting), drop, or add one by hand. A kept experiment with no rule yet shows first.
//   #playbook
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { CATEGORIES, type PlaybookRule } from "../../src/shared/playbook";

export interface PlaybookHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }
type State = { groups: Array<{ category: string; rules: PlaybookRule[] }>; live: number; graduated: number; pending: { experiment_id: number; rule: string; category: string } | null; crisis?: Care };

async function api(path: string, body?: unknown): Promise<State> {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as State & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `That did not work (${res.status}). Try again.`);
  return b;
}

const field = "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px;width:100%";

function frame(host: PlaybookHost, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Uncover · Playbook"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: () => { location.hash = "#uncover"; } }, "Back")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

function catSelect(initial: string): HTMLSelectElement {
  const s = h("select", { "aria-label": "Category", style: field }, ...CATEGORIES.map((c) => h("option", { value: c }, c))) as HTMLSelectElement;
  s.value = (CATEGORIES as readonly string[]).includes(initial) ? initial : "Other";
  return s;
}

function screen(host: PlaybookHost, st: State, note = ""): void {
  const msg = h("p", { class: "small", role: "status", "aria-live": "polite" }, note);
  const run = async (path: string, body: unknown, done: string) => {
    try {
      const r = await api(path, body);
      if (r.crisis) { host.show(frame(host, careCard(r.crisis))); return; }
      screen(host, r, done);
    } catch (e) { msg.textContent = (e as Error).message; }
  };
  const addForm = (rule = "", category = "Other", experimentId: number | null = null, label = "Add a rule") => {
    const input = h("input", { type: "text", maxlength: "200", "aria-label": "Rule", placeholder: "When the Wrap up ping comes, I stand up.", style: field }) as HTMLInputElement;
    input.value = rule;
    const cat = catSelect(category);
    const save = h("button", { class: "btn primary" }, label);
    save.addEventListener("click", () => {
      const text = input.value.trim();
      if (!text) { msg.textContent = "Write the rule first."; return; }
      if (suggestsCrisis(text)) { host.show(frame(host, careCard())); return; }
      void run("/api/playbook", { rule: text, category: cat.value, experiment_id: experimentId ?? undefined }, "Added.");
    });
    return h("div", { style: "display:flex;flex-direction:column;gap:8px" }, input, cat, save);
  };
  const ruleCard = (r: PlaybookRule) =>
    h("div", { class: "card", style: `display:flex;flex-direction:column;gap:8px;padding:14px${r.graduated ? ";opacity:.85" : ""}` },
      h("p", {}, r.rule),
      h("p", { class: "small muted" }, r.graduated ? "Graduated. Automatic now, so the app stops asking about it." : r.evidence_count ? `Worked ${r.evidence_count} ${r.evidence_count === 1 ? "time" : "times"} so far.` : "Not tested yet."),
      h("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
        r.graduated ? null : h("button", { class: "btn small", onclick: () => void run(`/api/playbook/${r.id}`, { action: "confirm" }, "Noted. It worked again.") }, "It worked again"),
        h("button", { class: "btn small", onclick: () => void run(`/api/playbook/${r.id}`, { action: r.graduated ? "ungraduate" : "graduate" }, r.graduated ? "Back in use." : "Graduated. Less app is success.") }, r.graduated ? "Not automatic yet" : "Graduate"),
        h("button", { class: "btn small", onclick: () => void run(`/api/playbook/${r.id}`, { action: "drop" }, "Dropped. Dropping what does not help is progress.") }, "Drop")));
  const empty = !st.groups.length;
  host.show(frame(host,
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.1" }, "Your playbook"),
    h("p", { class: "muted" }, empty ? "Rules that work for you go here. A kept weekly experiment becomes one. The coach uses them first." : "What works for you. The coach uses these first."),
    st.pending ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px;border-color:var(--amber)" },
      h("p", { class: "kicker amber" }, "You kept this experiment"),
      addForm(st.pending.rule, st.pending.category, st.pending.experiment_id, "Add it as a rule")) : null,
    ...st.groups.map((g) => h("div", { style: "display:flex;flex-direction:column;gap:8px" }, h("h2", { class: "kicker" }, g.category), ...g.rules.map(ruleCard))),
    h("details", { class: "note" }, h("summary", { style: "min-height:44px;display:flex;align-items:center;cursor:pointer" }, "Add a rule by hand"), addForm()),
    msg));
}

export function renderPlaybook(host: PlaybookHost): boolean {
  const here = location.hash;
  if (!/^#playbook\/?$/.test(here)) return false;
  host.show(frame(host, h("p", { class: "muted", role: "status" }, "Loading...")));
  api("/api/playbook")
    .then((st) => { if (location.hash === here) screen(host, st); })
    .catch((e: Error) => { if (location.hash === here) host.show(frame(host, h("p", { class: "error", role: "alert" }, e.message), h("button", { class: "btn", onclick: () => renderPlaybook(host) }, "Try again"))); });
  return true;
}
