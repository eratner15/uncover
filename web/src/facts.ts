// Check the facts + opposite action (M4 item 5, DBT emotion regulation). #facts or #facts/<from>. About a minute:
//   1. Name the feeling and how strong it is (1 to 10).  2. Say what happened (voice or text).
//   3. Facts (what a camera would see) and story (what you tell yourself). Does the feeling fit the facts?
//   4. Pick one action (opposite action when it does not fit) and rate the feeling again.  Done: the change in plain words.
// No score, no streak. Crisis-checked here and on the server; stored only encrypted. The app never sends anything to anyone.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { actionsFor, EMOTIONS, factsText, FITS, intensityLine, type Emotion, type FactsDraft, type Fits } from "../../src/shared/facts";

export interface FactsHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

interface State { from: string; emotion: Emotion; before: number; draft: FactsDraft; facts: string; story: string; fits: Fits | null }

const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: FactsHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Check the facts · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

/** A row of radio buttons; one pick at a time, amber when picked. */
function radios<T extends string | number>(label: string, items: Array<{ key: T; label: string }>, picked: T | null, onPick: (k: T) => void, grid: string): HTMLElement {
  const btns: HTMLElement[] = items.map((it) => h("button", { class: "btn", role: "radio", "aria-checked": String(it.key === picked), "data-key": String(it.key), style: `min-height:48px;padding:10px 8px;${it.key === picked ? "border-color:var(--amber);color:var(--amber)" : ""}`, onclick: () => {
    for (const b of btns) { const on = b.dataset.key === String(it.key); b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; b.style.color = on ? "var(--amber)" : ""; }
    onPick(it.key);
  } }, it.label));
  return h("div", { role: "radiogroup", "aria-label": label, style: `display:grid;grid-template-columns:${grid};gap:8px` }, ...btns);
}

const SCALE = Array.from({ length: 10 }, (_, i) => ({ key: i + 1, label: String(i + 1) }));

function stepFeel(host: FactsHost, from: string): void {
  let emotion: Emotion | null = null;
  let before: number | null = null;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  host.show(frame(host, "1 of 4",
    title("Check the facts."),
    h("p", {}, "A strong feeling is real. The question is if it fits the facts. What do you feel most?"),
    radios("What do you feel", EMOTIONS.map((e) => ({ key: e.key, label: e.label })), null, (k) => { emotion = k; status.textContent = ""; }, "repeat(3,minmax(0,1fr))"),
    h("p", { class: "kicker" }, "How strong, 1 to 10?"),
    radios("How strong before", SCALE, null, (k) => { before = k; status.textContent = ""; }, "repeat(5,minmax(0,1fr))"),
    status,
    h("button", { class: "btn primary", onclick: () => {
      if (!emotion || !before) { status.textContent = emotion ? "Pick a number from 1 to 10." : "Pick the feeling first."; return; }
      stepTell(host, from, emotion, before);
    } }, "Next")));
}

function stepTell(host: FactsHost, from: string, emotion: Emotion, before: number): void {
  host.show(frame(host, "2 of 4",
    title("What happened?"),
    h("p", {}, "Say it as it comes. The coach sorts it into facts and story. You check it."),
    sayMore({
      prompt: "What happened?", context: "facts", saveLabel: "Sort it", placeholder: "Sam did not answer my text for 3 hours. He must be angry with me...",
      onText: async (text) => {
        if (suggestsCrisis(text)) { host.show(frame(host, "Care", careCard())); return true; }
        const r = await post<{ draft?: FactsDraft; notice?: string | null; crisis?: Care }>("/api/facts", { emotion, before, text });
        if (!r) return false;
        if (r.crisis) { host.show(frame(host, "Care", careCard(r.crisis))); return true; }
        if (!r.draft) return false;
        stepSort(host, { from, emotion, before, draft: r.draft, facts: r.draft.facts.join("\n"), story: r.draft.story.join("\n"), fits: null }, r.notice ?? null);
        return true;
      },
    })));
}

function stepSort(host: FactsHost, s: State, notice: string | null): void {
  const facts = h("textarea", { "aria-label": "Facts", rows: "3", placeholder: "What a camera would see or hear. One per line.", style: field }) as HTMLTextAreaElement;
  const story = h("textarea", { "aria-label": "Story", rows: "3", placeholder: "What you tell yourself about it. One per line.", style: field }) as HTMLTextAreaElement;
  facts.value = s.facts;
  story.value = s.story;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  host.show(frame(host, "3 of 4",
    title("Facts or story?"),
    notice ? h("p", { class: "small muted" }, notice) : null,
    h("p", { class: "kicker" }, "Facts: what a camera would see"), facts,
    h("p", { class: "kicker" }, "Story: what you tell yourself"), story,
    h("p", { style: "font-weight:600" }, `Does ${s.before} of 10 fit the facts alone?`),
    s.draft.why ? h("p", { class: "small muted" }, s.draft.why) : null,
    radios("Does it fit the facts", FITS.map((f) => ({ key: f.key, label: f.label })), null, (k) => { s.fits = k; status.textContent = ""; }, "1fr"),
    status,
    h("button", { class: "btn primary", onclick: () => {
      s.facts = facts.value; s.story = story.value;
      if (suggestsCrisis(factsText({ facts: [s.facts], story: [s.story] }))) { host.show(frame(host, "Care", careCard())); return; }
      if (!s.fits) { status.textContent = "Pick one. You decide, not the coach."; return; }
      stepAct(host, s);
    } }, "Next")));
}

function stepAct(host: FactsHost, s: State): void {
  const fits = s.fits!;
  const stock = actionsFor(s.emotion, fits);
  const lines = s.draft.action && !stock.includes(s.draft.action) ? [s.draft.action, ...stock] : stock;
  const box = h("textarea", { "aria-label": "Your action", rows: "2", style: field }) as HTMLTextAreaElement;
  box.value = lines[0]!;
  const picks: HTMLElement[] = lines.map((l, i) => h("button", { class: "btn", role: "radio", "aria-checked": String(i === 0), "data-line": String(i), style: `text-align:left;justify-content:flex-start;padding:12px 14px;min-height:48px;${i === 0 ? "border-color:var(--amber)" : ""}`, onclick: () => {
    box.value = l;
    for (const b of picks) { const on = b.dataset.line === String(i); b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; }
  } }, l));
  let after: number | null = null;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const done = h("button", { class: "btn primary" }, "Done");
  done.addEventListener("click", async () => {
    const action = box.value.trim();
    if (!action) { status.textContent = "Write one action first."; return; }
    if (!after) { status.textContent = "Rate it again from 1 to 10."; return; }
    if (suggestsCrisis(action)) { host.show(frame(host, "Care", careCard())); return; }
    done.setAttribute("disabled", "");
    const r = await post<{ ok?: boolean; line?: string; crisis?: Care }>("/api/facts/save", {
      emotion: s.emotion, before: s.before, after, fits, action, facts: s.facts, story: s.story, from: s.from,
    });
    if (r?.crisis) { host.show(frame(host, "Care", careCard(r.crisis))); return; }
    // Offline or a failed save: the skill still worked. Show the change and move on.
    stepDone(host, s, action, after, r?.line ?? intensityLine(s.before, after));
  });
  host.show(frame(host, "4 of 4",
    title(fits === "yes" ? "It fits. Then act on it." : "Act opposite to the urge."),
    h("p", {}, fits === "yes"
      ? "The feeling makes sense here. Pick one small step, or let it pass."
      : "The feeling pushes you one way. Do the opposite, all the way: face, voice and body. Pick one."),
    h("div", { role: "radiogroup", "aria-label": "Actions", style: "display:flex;flex-direction:column;gap:8px" }, ...picks),
    box,
    h("p", { class: "kicker" }, "Do it, or picture it. How strong now, 1 to 10?"),
    radios("How strong after", SCALE, null, (k) => { after = k; status.textContent = ""; }, "repeat(5,minmax(0,1fr))"),
    status, done));
}

function stepDone(host: FactsHost, s: State, action: string, after: number, line: string): void {
  host.show(frame(host, "Done",
    title("You checked it."),
    h("p", { class: "card", style: "padding:14px;font-size:18px;border-color:var(--amber)" }, action),
    h("p", { style: "color:var(--amber);font-weight:600" }, line),
    s.emotion === "guilty" && s.fits === "yes" ? h("button", { class: "btn", onclick: () => { location.hash = "#repair/facts"; } }, "Draft a repair line") : null,
    s.emotion === "angry" && after >= 5 ? h("button", { class: "btn", onclick: () => { location.hash = "#snap/facts"; } }, "Still hot? Open the Snap kit") : null,
    s.fits !== "yes" ? h("button", { class: "btn", onclick: () => { location.hash = "#thought/facts"; } }, "Thought keeps looping? Thought record (3 min)") : null,
    h("p", { class: "small muted" }, "A CBT or DBT therapist can practice this with you, if you ever want that."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderFacts(host: FactsHost): boolean {
  const m = /^#facts(?:\/([a-z0-9_-]{1,30}))?\/?$/.exec(location.hash);
  if (!m) return false;
  stepFeel(host, m[1] ?? "home");
  return true;
}
