// RSD reframe (M4 item 7). #rsd or #rsd/<from>. About 2 minutes, for criticism or a moment that felt like rejection:
//   1. How much it stings (1 to 10) and what happened (voice or text).  2. What was said or done (fact) and what it seems
//   to mean (story); pick the most generous reading.  3. One action, or no action; rate the sting again.
// Specific, private, no sarcasm. Stored only encrypted. The app never sends anything to anyone.
import { h } from "./dom";
import { openProtocol } from "./calm";
import { careCard, type Care } from "./care";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { GENEROUS, RSD_ACTIONS, rsdText, stingLine, type RsdActionKey, type RsdDraft } from "../../src/shared/rsd";

export interface RsdHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

interface State { sting: number; draft: RsdDraft; fact: string; story: string; generous: string }

const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: RsdHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `It stung · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);
const care = (host: RsdHost, c?: Care) => host.show(frame(host, "Care", careCard(c)));

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function radios<T extends string | number>(label: string, items: Array<{ key: T; label: string }>, onPick: (k: T) => void, grid: string, left = false): HTMLElement {
  const btns: HTMLElement[] = items.map((it) => h("button", { class: "btn", role: "radio", "aria-checked": "false", "data-key": String(it.key), style: `min-height:48px;padding:10px ${left ? "14px;text-align:left;justify-content:flex-start" : "8px"}`, onclick: () => {
    for (const b of btns) { const on = b.dataset.key === String(it.key); b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; b.style.color = on && !left ? "var(--amber)" : ""; }
    onPick(it.key);
  } }, it.label));
  return h("div", { role: "radiogroup", "aria-label": label, style: `display:grid;grid-template-columns:${grid};gap:8px` }, ...btns);
}

const SCALE = Array.from({ length: 10 }, (_, i) => ({ key: i + 1, label: String(i + 1) }));

function stepTell(host: RsdHost): void {
  let sting: number | null = null;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  host.show(frame(host, "1 of 3",
    title("That stung."),
    h("p", {}, "Criticism or a cold reply can hit hard and fast with ADHD. That is real. Let us look at it before you act."),
    h("p", { class: "kicker" }, "How much does it sting, 1 to 10?"),
    radios("How much it stings", SCALE, (k) => { sting = k; status.textContent = ""; }, "repeat(5,minmax(0,1fr))"),
    status,
    sayMore({
      prompt: "What was said or done?", context: "rsd", saveLabel: "Look at it", placeholder: "In the review Dana said my deck was not ready...",
      onText: async (text) => {
        if (suggestsCrisis(text)) { care(host); return true; }
        if (!sting) { status.textContent = "Pick how much it stings first."; return false; }
        const r = await post<{ draft?: RsdDraft; notice?: string | null; crisis?: Care }>("/api/rsd", { sting, text });
        if (!r) return false;
        if (r.crisis) { care(host, r.crisis); return true; }
        if (!r.draft) return false;
        stepRead(host, { sting, draft: r.draft, fact: r.draft.fact.join("\n"), story: r.draft.story.join("\n"), generous: "" }, r.notice ?? null);
        return true;
      },
    })));
}

function stepRead(host: RsdHost, s: State, notice: string | null): void {
  const fact = h("textarea", { "aria-label": "What was said or done", rows: "2", placeholder: "Only what a camera would record.", style: field }) as HTMLTextAreaElement;
  const story = h("textarea", { "aria-label": "What it seems to mean", rows: "2", placeholder: "They think I... I always...", style: field }) as HTMLTextAreaElement;
  fact.value = s.fact;
  story.value = s.story;
  const readings = s.draft.generous && !GENEROUS.includes(s.draft.generous) ? [s.draft.generous, ...GENEROUS] : GENEROUS;
  const box = h("textarea", { "aria-label": "Most generous reading", rows: "2", placeholder: "Pick one above, or write your own.", style: field }) as HTMLTextAreaElement;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  host.show(frame(host, "2 of 3",
    title("Fact, story, kinder read."),
    notice ? h("p", { class: "small muted" }, notice) : null,
    h("p", { class: "kicker" }, "What was said or done"), fact,
    h("p", { class: "kicker" }, "What my brain says it means"), story,
    h("p", { style: "font-weight:600" }, "What is the most generous reading that could be true?"),
    radios("Generous readings", readings.map((r, i) => ({ key: String(i), label: r })), (k) => { box.value = readings[Number(k)]!; status.textContent = ""; }, "1fr", true),
    box, status,
    h("button", { class: "btn primary", onclick: () => {
      s.fact = fact.value.trim(); s.story = story.value.trim(); s.generous = box.value.trim();
      if (suggestsCrisis(rsdText({ fact: [s.fact], story: [s.story], generous: s.generous }))) { care(host); return; }
      if (!s.generous) { status.textContent = "Pick a reading, or write your own."; return; }
      stepAct(host, s);
    } }, "Next")));
}

function stepAct(host: RsdHost, s: State): void {
  const own = s.draft.action && !RSD_ACTIONS.some((a) => a.label === s.draft.action) ? s.draft.action : null;
  const items: Array<{ key: RsdActionKey; label: string }> = [...RSD_ACTIONS.map((a) => ({ key: a.key as RsdActionKey, label: a.label })), ...(own ? [{ key: "own" as const, label: own }] : [])];
  let actionKey: RsdActionKey | null = null;
  let after: number | null = null;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const done = h("button", { class: "btn primary" }, "Done");
  done.addEventListener("click", async () => {
    if (!actionKey) { status.textContent = "Pick one. No action counts."; return; }
    if (!after) { status.textContent = "Rate the sting again from 1 to 10."; return; }
    const action = items.find((i) => i.key === actionKey)!.label;
    done.setAttribute("disabled", "");
    const r = await post<{ ok?: boolean; line?: string; crisis?: Care }>("/api/rsd/save", {
      sting: s.sting, after, fact: s.fact, story: s.story, generous: s.generous, action_key: actionKey, action,
    });
    if (r?.crisis) { care(host, r.crisis); return; }
    // Offline or a failed save: the reframe still happened. Show it and move on.
    stepDone(host, s, actionKey, action, r?.line ?? stingLine(s.sting, after));
  });
  host.show(frame(host, "3 of 3",
    title("One action, or no action."),
    h("p", {}, "You do not have to answer now. If you write back, you write and send it yourself, when the sting is lower."),
    radios("Your action", items, (k) => { actionKey = k; status.textContent = ""; }, "1fr", true),
    h("p", { class: "kicker" }, `How much does it sting now? (was ${s.sting})`),
    radios("Sting after", SCALE, (k) => { after = k; status.textContent = ""; }, "repeat(5,minmax(0,1fr))"),
    status, done));
}

function stepDone(host: RsdHost, s: State, actionKey: RsdActionKey, action: string, line: string): void {
  host.show(frame(host, "Done",
    title(actionKey === "none" ? "You let it pass." : "You have a plan."),
    h("p", { class: "card", style: "padding:14px;font-size:18px;border-color:var(--amber)" }, s.generous),
    h("p", {}, action),
    h("p", { style: "color:var(--amber);font-weight:600" }, line),
    h("p", { class: "small muted" }, "A therapist who knows ADHD can help with rejection sensitivity, if you ever want that."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home"),
    // Section 9.2.3: after an RSD reframe, offer 4-7-8. Offer, never force.
    h("button", { class: "btn", onclick: () => void openProtocol("4-7-8", { trigger: "rsd", allowSwitch: false }).catch(() => undefined) }, "Calm the sting: 4-7-8 breath (1 min)")));
}

export function renderRsd(host: RsdHost): boolean {
  if (!/^#rsd(?:\/[a-z0-9_-]{1,30})?\/?$/.test(location.hash)) return false;
  stepTell(host);
  return true;
}
