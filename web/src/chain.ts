// Chain analysis (M4 item 3, DBT). #chain or #chain/<from>. About 2 minutes, when he is calm:
//   1. Say what happened (voice or text).  2. Check the chain the coach drafted (6 links, one line each),
//   pick the one link to cut next time, and keep or change the rule.  3. Saved, and the rule is in the playbook.
// Looking at it is the skill. No blame, no score. The chain is crisis-checked here and on the server, stored only encrypted.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { CHAIN_LINKS, chainText, STOCK_RULES, type ChainDraft, type LinkKey } from "../../src/shared/chain";

export interface ChainHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: ChainHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Look at the chain · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function stepTell(host: ChainHost, from: string): void {
  host.show(frame(host, "1 of 2",
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, "What happened?"),
    h("p", {}, "Start a bit before it. Say it like you would tell a friend. The coach puts it in a chain for you."),
    sayMore({
      prompt: "What happened?", context: "chain", saveLabel: "Show the chain", placeholder: "I slept 5 hours. At dinner Sam said... I felt hot and I yelled...",
      onText: async (text) => {
        if (suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return true; }
        const r = await post<{ draft?: ChainDraft; notice?: string | null; crisis?: Care }>("/api/chain", { text });
        if (!r) return false;
        if (r.crisis) { host.show(frame(host, "Care", careCard(r.crisis))); return true; }
        if (r.draft) stepCheck(host, from, r.draft, r.notice ?? null);
        return true;
      },
    })));
}

function stepCheck(host: ChainHost, from: string, d: ChainDraft, notice: string | null): void {
  let cut: LinkKey = d.cut;
  const boxes = new Map<LinkKey, HTMLTextAreaElement>();
  const rule = h("textarea", { "aria-label": "Your rule", rows: "3", style: field }) as HTMLTextAreaElement;
  rule.value = d.rule;
  let ruleTouched = false;
  rule.addEventListener("input", () => { ruleTouched = true; });
  const cuts: HTMLElement[] = [];
  const setCut = (k: LinkKey) => {
    cut = k;
    for (const b of cuts) {
      const on = b.dataset.cut === k;
      b.setAttribute("aria-checked", String(on));
      b.style.borderColor = on ? "var(--amber)" : "";
      b.style.color = on ? "var(--amber)" : "";
    }
    if (!ruleTouched) rule.value = k === d.cut ? d.rule : STOCK_RULES[k];
  };
  const rows = CHAIN_LINKS.map((l, i) => {
    const box = h("textarea", { "aria-label": l.label, placeholder: l.ask, rows: "2", style: field }) as HTMLTextAreaElement;
    box.value = d.links[l.key] ?? "";
    boxes.set(l.key, box);
    return h("div", { style: "display:flex;flex-direction:column;gap:4px" },
      h("span", { class: "kicker" }, `${i + 1}. ${l.label}`), box);
  });
  for (const l of CHAIN_LINKS) {
    cuts.push(h("button", { class: "btn small", role: "radio", "aria-checked": "false", "data-cut": l.key, style: "min-height:44px", onclick: () => setCut(l.key) }, l.label));
  }
  setCut(cut);
  const add = h("input", { type: "checkbox", checked: true, id: "chain-add" }) as HTMLInputElement;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const save = h("button", { class: "btn primary" }, "Save the chain");
  save.addEventListener("click", async () => {
    const links = Object.fromEntries(CHAIN_LINKS.map((l) => [l.key, boxes.get(l.key)!.value.trim() || null])) as ChainDraft["links"];
    if (!Object.values(links).some(Boolean)) { status.textContent = "Fill in at least one link."; return; }
    if (suggestsCrisis(chainText({ links, rule: rule.value }))) { host.show(frame(host, "Care", careCard())); return; }
    save.setAttribute("disabled", "");
    const r = await post<{ ok?: boolean; saved?: boolean; rule_id?: number | null; crisis?: Care }>("/api/chain/save", { links, cut, rule: rule.value, add_rule: add.checked, from });
    if (!r) { save.removeAttribute("disabled"); status.textContent = "That did not save. Try again."; return; }
    if (r.crisis) { host.show(frame(host, "Care", careCard(r.crisis))); return; }
    stepDone(host, CHAIN_LINKS.find((l) => l.key === cut)!.label, r.rule_id ? rule.value.trim() : null, !!r.saved);
  });
  host.show(frame(host, "2 of 2",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Here is the chain."),
    notice ? h("p", { class: "small muted" }, notice) : h("p", { class: "small muted" }, "Fix anything that is off. One line each is enough."),
    ...rows,
    h("h2", { class: "kicker", style: "margin-top:6px" }, "One link to cut next time"),
    h("div", { role: "radiogroup", "aria-label": "One link to cut next time", style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" }, ...cuts),
    h("h2", { class: "kicker", style: "margin-top:6px" }, "Your rule"),
    rule,
    h("label", { for: "chain-add", class: "row", style: "gap:10px;min-height:44px" }, add, h("span", {}, "Add it to my playbook")),
    status, save));
}

function stepDone(host: ChainHost, cutLabel: string, rule: string | null, saved: boolean): void {
  host.show(frame(host, "Done",
    h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, "You looked at it."),
    h("p", {}, `That is the skill. Next time, cut it at: ${cutLabel.toLowerCase()}.`),
    rule ? h("p", { class: "card", style: "padding:14px;border-color:var(--amber)" }, rule) : null,
    rule ? h("p", { class: "small muted" }, "It is in your playbook, under Anger.") : null,
    saved ? null : h("p", { class: "small muted" }, "The chain itself was not stored: this app has no encryption key set."),
    h("button", { class: "btn", onclick: () => { location.hash = "#repair/chain"; } }, "Draft a repair line"),
    h("p", { class: "small muted" }, "A DBT therapist does chain analysis with you, if you ever want that."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderChain(host: ChainHost): boolean {
  const m = /^#chain(?:\/([a-z0-9_-]{1,30}))?\/?$/.exec(location.hash);
  if (!m) return false;
  stepTell(host, m[1] ?? "home");
  return true;
}
