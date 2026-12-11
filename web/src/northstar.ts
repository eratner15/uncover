// First Uncover chapter 6 "What success looks like" (M9 item 1). #northstar or #northstar/<from>.
//   Saved: the north stars, with "Change them".
//   New: four prompts, one per screen (voice or text, each can be skipped), then a draft of 3 to 5 north stars
//   (Opus or a plain draft from his words). He edits, removes or adds, then saves. His answers are never stored.
import { h } from "./dom";
import { careCard } from "./care";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { NORTH_MAX, NORTH_PROMPTS, type NorthAnswers } from "../../src/shared/northstar";

export interface NorthHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

const back = () => { location.hash = /^#northstar\/uncover/.test(location.hash) ? "#uncover" : ""; };
const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);
const field = "width:100%;min-height:52px;padding:12px 14px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;resize:vertical";

function frame(host: NorthHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, step ? `Success · ${step}` : "Success"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: back }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!r.ok) throw new Error(`Save failed (${r.status}). Check your connection and try again.`);
  return r.json() as Promise<T>;
}

function saved(host: NorthHost, stars: string[]): void {
  host.show(frame(host, "Yours",
    title("Your north stars."),
    h("p", { class: "muted" }, "Your coach reads these first. Come back when one stops being true."),
    h("ol", { style: "display:flex;flex-direction:column;gap:10px;padding-left:22px;margin:0" },
      ...stars.map((s) => h("li", { class: "serif", style: "font-size:19px;line-height:1.35" }, s))),
    h("button", { class: "btn primary", onclick: back }, "Done"),
    h("button", { class: "btn", onclick: () => ask(host, 0, {}) }, "Change them")));
}

function ask(host: NorthHost, i: number, answers: NorthAnswers): void {
  const p = NORTH_PROMPTS[i];
  if (!p) { void draft(host, answers); return; }
  const next = () => ask(host, i + 1, answers);
  host.show(frame(host, `${i + 1} of ${NORTH_PROMPTS.length}`,
    h("p", { class: "kicker amber" }, p.label),
    title(p.prompt),
    i === 0 ? h("p", { class: "small muted" }, "Say it the way you would to a friend. Your words go to the coach to draft. They are not saved.") : null,
    sayMore({
      prompt: `Your answer: ${p.label}`, context: "northstar", saveLabel: "Next", value: answers[p.key],
      placeholder: i === NORTH_PROMPTS.length - 1 ? "For example: wired at night, behind all the time" : "Numbers help: clients, revenue, a shipped thing",
      onText: async (text) => {
        if (suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return true; }
        answers[p.key] = text;
        next();
        return true;
      },
    }),
    h("button", { class: "btn text", onclick: next }, i === NORTH_PROMPTS.length - 1 ? "Skip this one" : "Skip")));
}

async function draft(host: NorthHost, answers: NorthAnswers): Promise<void> {
  if (!Object.values(answers).some(Boolean)) {
    host.show(frame(host, "Draft", title("Nothing to draft yet."), h("p", {}, "Answer at least one prompt."), h("button", { class: "btn primary", onclick: () => ask(host, 0, answers) }, "Start again")));
    return;
  }
  host.show(frame(host, "Draft", title("Drafting your north stars."), h("div", { class: "breath-ring", style: "width:96px;height:96px;align-self:center", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:86px;height:86px" }))));
  let r: { stars?: string[]; notice?: string | null; crisis?: unknown };
  try {
    r = await call("/api/northstar/draft", { answers });
  } catch (e) {
    host.show(frame(host, "Draft", title("That did not work."), h("p", {}, (e as Error).message), h("button", { class: "btn primary", onclick: () => void draft(host, answers) }, "Try again")));
    return;
  }
  if (r.crisis) { host.show(frame(host, "Care", careCard())); return; }
  edit(host, r.stars ?? [], r.notice ?? null);
}

function edit(host: NorthHost, stars: string[], notice: string | null): void {
  const list = h("div", { style: "display:flex;flex-direction:column;gap:10px" });
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const addBtn = h("button", { class: "btn text", onclick: () => { addRow(""); } }, "Add one");
  const rows: HTMLTextAreaElement[] = [];
  function addRow(v: string): void {
    if (rows.length >= NORTH_MAX) return;
    const n = rows.length + 1;
    const box = h("textarea", { "aria-label": `North star ${n}`, rows: "2", maxlength: "200", style: field }) as HTMLTextAreaElement;
    box.value = v;
    const row = h("div", { style: "display:flex;flex-direction:column;gap:4px" }, box,
      h("button", { class: "btn text small", style: "align-self:flex-end", onclick: () => { rows.splice(rows.indexOf(box), 1); row.remove(); addBtn.hidden = false; } }, "Remove"));
    rows.push(box);
    list.append(row);
    addBtn.hidden = rows.length >= NORTH_MAX;
  }
  for (const s of stars) addRow(s);
  if (!rows.length) addRow("");
  const save = h("button", { class: "btn primary" }, "Save my north stars");
  save.addEventListener("click", async () => {
    const values = rows.map((r) => r.value.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!values.length) { status.textContent = "Keep at least one."; return; }
    if (values.some((v) => v.length < 3)) { status.textContent = "Each one needs a few words."; return; }
    if (new Set(values.map((v) => v.toLowerCase())).size !== values.length) { status.textContent = "Two are the same. Remove one."; return; }
    if (suggestsCrisis(values.join("\n"))) { host.show(frame(host, "Care", careCard())); return; }
    save.setAttribute("disabled", "");
    try {
      const r = await call<{ stars?: string[]; crisis?: unknown }>("/api/northstar/save", { stars: values });
      if (r.crisis) { host.show(frame(host, "Care", careCard())); return; }
      saved(host, r.stars ?? values);
    } catch (e) {
      status.textContent = (e as Error).message;
      save.removeAttribute("disabled");
    }
  });
  host.show(frame(host, "Edit",
    title("Your north stars. Edit them."),
    h("p", { class: "muted" }, "I think these fit what you said. Change any word. Keep 3 to 5 if you can."),
    notice ? h("p", { class: "small", style: "color:var(--amber)" }, notice) : null,
    list, addBtn, status, save));
}

export function renderNorthStar(host: NorthHost): boolean {
  if (!/^#northstar(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  host.show(frame(host, "", h("p", { class: "muted" }, "Loading...")));
  void call<{ stars: string[] }>("/api/northstar").then((r) => (r.stars.length ? saved(host, r.stars) : ask(host, 0, {}))).catch(() => ask(host, 0, {}));
  return true;
}
