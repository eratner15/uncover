// Thought record (M4 item 6, CBT). #thought or #thought/<from>. About 3 minutes, voice first:
//   1. Say what happened and what went through your head.  2. Check the draft: situation, hot thought, feeling and
//   how strong, thinking traps.  3. A balanced thought, rate it again.  Done: a calm protocol offer (section 10.5).
// No score, no streak. Crisis-checked here and on the server; stored only encrypted. The app never sends anything to anyone.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { sayMore } from "./voice";
import { suggestsCrisis } from "../../src/shared/crisis";
import { EMOTIONS, intensityLine, type Emotion } from "../../src/shared/facts";
import { BALANCE_QUESTIONS, DISTORTIONS, thoughtText, type Distortion, type ThoughtDraft } from "../../src/shared/thought";

export interface ThoughtHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

interface State { from: string; situation: string; thought: string; emotion: Emotion | null; before: number | null; tags: Set<Distortion>; balanced: string }

const leave = () => { location.hash = ""; };
const field = "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical";

function frame(host: ThoughtHost, step: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Thought record · ${step}`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const title = (t: string) => h("h1", { class: "serif", style: "font-size:30px;line-height:1.15" }, t);
const care = (host: ThoughtHost, c?: Care) => host.show(frame(host, "Care", careCard(c)));

async function call<T>(path: string, body?: unknown): Promise<T | null> {
  try {
    const r = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
}

function radios<T extends string | number>(label: string, items: Array<{ key: T; label: string }>, picked: T | null, onPick: (k: T) => void, grid: string): HTMLElement {
  const btns: HTMLElement[] = items.map((it) => h("button", { class: "btn", role: "radio", "aria-checked": String(it.key === picked), "data-key": String(it.key), style: `min-height:48px;padding:10px 8px;${it.key === picked ? "border-color:var(--amber);color:var(--amber)" : ""}`, onclick: () => {
    for (const b of btns) { const on = b.dataset.key === String(it.key); b.setAttribute("aria-checked", String(on)); b.style.borderColor = on ? "var(--amber)" : ""; b.style.color = on ? "var(--amber)" : ""; }
    onPick(it.key);
  } }, it.label));
  return h("div", { role: "radiogroup", "aria-label": label, style: `display:grid;grid-template-columns:${grid};gap:8px` }, ...btns);
}

const SCALE = Array.from({ length: 10 }, (_, i) => ({ key: i + 1, label: String(i + 1) }));

function stepTell(host: ThoughtHost, from: string): void {
  const pattern = h("p", { class: "small muted" });
  void call<{ traps?: Array<{ label: string; count: number }> }>("/api/thought").then((r) => {
    const top = r?.traps?.[0];
    if (top && top.count >= 2) pattern.textContent = `Your most common thinking trap this month: ${top.label} (${top.count} times).`;
  });
  host.show(frame(host, "1 of 3",
    title("Write the thought down."),
    h("p", {}, "Say what happened and what went through your head. Messy is fine. The coach drafts it; you fix it."),
    sayMore({
      prompt: "What happened, and what went through your head?", context: "thought", saveLabel: "Draft it", placeholder: "My boss moved our 1:1. I thought: he is going to let me go...",
      onText: async (text) => {
        if (suggestsCrisis(text)) { care(host); return true; }
        const r = await call<{ draft?: ThoughtDraft; notice?: string | null; crisis?: Care }>("/api/thought", { text });
        if (!r) return false;
        if (r.crisis) { care(host, r.crisis); return true; }
        if (!r.draft) return false;
        const d = r.draft;
        stepCheck(host, { from, situation: d.situation, thought: d.thought, emotion: d.emotion, before: null, tags: new Set(d.tags), balanced: d.balanced }, r.notice ?? null);
        return true;
      },
    }),
    pattern));
}

function stepCheck(host: ThoughtHost, s: State, notice: string | null): void {
  const situation = h("textarea", { "aria-label": "What happened", rows: "2", placeholder: "Facts only. Who, what, when.", style: field }) as HTMLTextAreaElement;
  const thought = h("textarea", { "aria-label": "The thought", rows: "2", placeholder: "What went through your head, in your words.", style: field }) as HTMLTextAreaElement;
  situation.value = s.situation;
  thought.value = s.thought;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const traps = DISTORTIONS.map((d) => {
    const on = s.tags.has(d.key);
    const b = h("button", { class: "btn", "aria-pressed": String(on), "data-trap": d.key, style: `text-align:left;justify-content:flex-start;padding:10px 14px;min-height:48px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;${on ? "border-color:var(--amber)" : ""}` },
      h("span", { style: "font-weight:600" }, d.label), h("span", { class: "small muted" }, d.hint));
    b.addEventListener("click", () => {
      const now = !s.tags.has(d.key);
      if (now) s.tags.add(d.key); else s.tags.delete(d.key);
      b.setAttribute("aria-pressed", String(now));
      b.style.borderColor = now ? "var(--amber)" : "";
    });
    return b;
  });
  host.show(frame(host, "2 of 3",
    title("Check the draft."),
    notice ? h("p", { class: "small muted" }, notice) : null,
    h("p", { class: "kicker" }, "What happened"), situation,
    h("p", { class: "kicker" }, "The thought"), thought,
    h("p", { class: "kicker" }, "The feeling"),
    radios("The feeling", EMOTIONS.map((e) => ({ key: e.key, label: e.label })), s.emotion, (k) => { s.emotion = k; status.textContent = ""; }, "repeat(3,minmax(0,1fr))"),
    h("p", { class: "kicker" }, "How strong, 1 to 10?"),
    radios("How strong before", SCALE, s.before, (k) => { s.before = k; status.textContent = ""; }, "repeat(5,minmax(0,1fr))"),
    h("p", { class: "kicker" }, "Thinking traps (tap any that fit)"),
    s.tags.size ? h("p", { class: "small muted" }, "I think the ones marked fit. You decide.") : null,
    h("div", { role: "group", "aria-label": "Thinking traps", style: "display:flex;flex-direction:column;gap:8px" }, ...traps),
    status,
    h("button", { class: "btn primary", onclick: () => {
      s.situation = situation.value.trim(); s.thought = thought.value.trim();
      if (suggestsCrisis(thoughtText(s))) { care(host); return; }
      if (!s.situation || !s.thought) { status.textContent = "Fill in what happened and the thought."; return; }
      if (!s.emotion) { status.textContent = "Pick the feeling."; return; }
      if (!s.before) { status.textContent = "Pick a number from 1 to 10."; return; }
      stepBalance(host, s);
    } }, "Next")));
}

function stepBalance(host: ThoughtHost, s: State): void {
  const box = h("textarea", { "aria-label": "Balanced thought", rows: "3", placeholder: "A thought you can believe. Keep what is true. Drop the trap.", style: field }) as HTMLTextAreaElement;
  box.value = s.balanced;
  let after: number | null = null;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const save = h("button", { class: "btn primary" }, "Save it");
  save.addEventListener("click", async () => {
    s.balanced = box.value.trim();
    if (!s.balanced) { status.textContent = "Write one balanced thought first."; return; }
    if (suggestsCrisis(s.balanced)) { care(host); return; }
    save.setAttribute("disabled", "");
    const r = await call<{ ok?: boolean; saved?: boolean; line?: string | null; crisis?: Care }>("/api/thought/save", {
      situation: s.situation, thought: s.thought, emotion: s.emotion, before: s.before, tags: [...s.tags], balanced: s.balanced, after: after ?? undefined,
    });
    if (r?.crisis) { care(host, r.crisis); return; }
    if (!r?.ok) { save.removeAttribute("disabled"); status.textContent = "That did not save. Try again."; return; }
    stepDone(host, s, r.line ?? (after ? intensityLine(s.before!, after) : null), r.saved === true);
  });
  host.show(frame(host, "3 of 3",
    title("A more balanced thought."),
    h("p", { class: "card", style: "padding:12px 14px" }, `“${s.thought}”`),
    h("ul", { class: "small muted", style: "margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px" }, ...BALANCE_QUESTIONS.map((q) => h("li", {}, q))),
    box,
    h("p", { class: "kicker" }, `Read it. How strong is the feeling now? (was ${s.before})`),
    radios("How strong after", SCALE, null, (k) => { after = k; }, "repeat(5,minmax(0,1fr))"),
    status, save));
}

function stepDone(host: ThoughtHost, s: State, line: string | null, saved: boolean): void {
  const traps = DISTORTIONS.filter((d) => s.tags.has(d.key)).map((d) => d.label);
  host.show(frame(host, "Done",
    title("Written down."),
    h("p", { class: "card", style: "padding:14px;font-size:18px;border-color:var(--amber)" }, s.balanced),
    line ? h("p", { style: "color:var(--amber);font-weight:600" }, line) : null,
    traps.length ? h("p", { class: "small muted" }, `Traps you spotted: ${traps.join(", ")}. Spotting them is the skill.`) : null,
    saved ? null : h("p", { class: "small muted" }, "Not stored: this app has no encryption key yet, so the record stays only on this screen."),
    h("button", { class: "btn", onclick: () => location.assign("/breathe?p=sigh&start=1&back=/") }, "Breathe for 2 minutes"),
    h("p", { class: "small muted" }, "A CBT therapist can go deeper on thoughts like this with you, if you ever want that."),
    h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
}

export function renderThought(host: ThoughtHost): boolean {
  const m = /^#thought(?:\/([a-z0-9_-]{1,30}))?\/?$/.exec(location.hash);
  if (!m) return false;
  stepTell(host, m[1] ?? "home");
  return true;
}
