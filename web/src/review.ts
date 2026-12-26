// Weekly review (M2 item 3, MASTER_PROMPT.md section 10.6). About 5 minutes, 4 steps on one route:
//   1. Your week: numbers only, no score, no streak.
//   2. Threads that need a decision: finish, shrink, park or kill (one at a time).
//   3. The coach's read: 3 "I think" observations and one experiment for next week.
//   4. Close the week: accept or skip the experiment, say keep, change or drop for last week's.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";
import { frictionLine, parkedLine, type FlowFriction, type PatternCandidate } from "../../src/shared/review";
import { CATEGORIES, guessCategory, ruleFromExperiment } from "../../src/shared/playbook";
import { LAYERS, OPTION_COST, PARK_DAYS, suggestDecision, type StackAnswers } from "../../src/shared/decision";

export interface ReviewHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Thread = { id: number; name: string; domain: string; status: string; next_step: string | null; stall_reason: string | null; last_activity_at: string | null; why_it_matters?: string | null; decision_due_at?: string | null; second?: boolean };
type Read = { observations: string[]; experiment: { text: string; measure: string } | null; notebook: string };
type Exp = { id: number; hypothesis: string; metric: string | null; start_at: string | null; end_at: string | null; verdict: string | null } | null;
export type ReviewState = {
  week: string; weekday: number; done: boolean;
  mornings: number; evenings: number; wins: string[];
  focus: { sessions: number; minutes: number; done: number; moved: number; stuck: number; switched: number };
  transitions: { count: number; avg_delta: number | null; tags: Array<{ key: string; label: string; count: number }> };
  resets: number; calm: number; mood_avg: number | null;
  calm_helps?: { line: string; rows: Array<{ label: string; lift: number; rated: number }> } | null;
  catches?: { caught: number; caught_early: number; snapped: number; calm: number; kit_catches: number; line: string };
  allocation: { total: number; line: string; rows: Array<{ domain: string; minutes: number; pct: number; target: number }> };
  triage: Thread[]; read: Read | null; read_source: string | null; last_experiment: Exp;
  friction?: FlowFriction[];
  skill?: SkillInfo;
  curve?: { total: number; this_week: number; line: string };
  plateau?: PlateauInfo | null;
  north_stars?: string[];
  patterns?: PatternCandidate[];
  changes?: Change[];
  /** Needs Evan O: the one open experiment. A new one replaces it. */
  open_experiment?: { id: number; hypothesis: string } | null;
};
type Change = { flow: string; label: string; text: string; measure: string };
type PlateauInfo = { state: string; line: string; signals: string[]; proposal: { change: string; rest: string } | null; choice: string | null; rest_until: string | null; ask: boolean };
type SkillInfo = {
  current: { key: string; label: string; what: string; line: string; ready: string | null } | null;
  suggested: string | null; options: Array<{ key: string; label: string; what: string }>; graduated: string[];
};

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as T & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `Save failed (${res.status}). Try again.`);
  return b;
}
export const loadReview = () => api<ReviewState>("/api/review");

const leave = () => { location.hash = ""; };
const STEPS = ["Your week", "Decide", "Coach's read", "Close the week"];

function frame(host: ReviewHost, step: number, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, `Weekly review · ${step + 1} of 4`),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" },
      h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, STEPS[step]!),
      ...children));
}

const stat = (big: string, small: string) =>
  h("div", { class: "card", style: "display:flex;flex-direction:column;gap:2px;padding:12px" },
    h("span", { class: "serif", style: "font-size:24px" }, big), h("span", { class: "small muted" }, small));

/**
 * M10 item 4: one tap writes a suggestion (an experiment or a playbook rule). Nothing is written without the tap.
 * The text comes from the server; the phone sends only which suggestion.
 */
function oneTap(host: ReviewHost, step: number, kicker: string, lines: Array<HTMLElement | null>, label: string, path: string, body: unknown, doneText: string, attr: string): HTMLElement {
  const status = h("p", { class: "small", role: "status" });
  const go = h("button", { class: "btn" }, label);
  const card = h("div", { class: "card", [attr]: "", style: "display:flex;flex-direction:column;gap:8px;padding:14px" }, h("p", { class: "kicker" }, kicker), ...lines, go, status);
  go.addEventListener("click", async () => {
    go.setAttribute("disabled", "");
    try {
      const r = await api<{ ok?: true; crisis?: Care }>(path, body);
      if (r.crisis) { host.show(frame(host, step, careCard(r.crisis))); return; }
      card.replaceChildren(h("p", { class: "kicker" }, kicker), h("p", { class: "small" }, doneText));
    } catch (e) { status.textContent = (e as Error).message; go.removeAttribute("disabled"); }
  });
  return card;
}

/** Needs Evan O: one experiment at a time. A new one replaces the open one. */
const replacesLine = (open: string | null | undefined) =>
  open ? h("p", { class: "small muted", "data-replaces": "" }, `One experiment at a time. This replaces: ${open.replace(/^I think /, "")}`) : null;
const STARTED = "Started. It runs for 7 days. It replaces any open experiment. Next review asks keep, change or drop.";

const patternCard = (host: ReviewHost, p: PatternCandidate, open?: string | null) => p.kind === "thorn"
  ? oneTap(host, 0, "Repeated thorn", [h("p", { class: "small" }, p.line), h("p", { class: "small muted" }, `Experiment: ${p.text.replace(/^I think /, "")}`), replacesLine(open)],
      "Start this experiment", "/api/review/pattern", { kind: p.kind, word: p.word }, STARTED, "data-pattern-thorn")
  : oneTap(host, 0, "Repeated rose", [h("p", { class: "small" }, p.line), h("p", { class: "small muted" }, `Playbook rule: ${p.text}`)],
      "Add to my playbook", "/api/review/pattern", { kind: p.kind, word: p.word }, "Added to your playbook. The coach protects it from now on.", "data-pattern-rose");

const changeCard = (host: ReviewHost, step: number, c: Change, open?: string | null) =>
  oneTap(host, step, `You chose to change ${c.label}`, [h("p", { class: "small" }, c.text.replace(/^I think (.)/, (_m, ch: string) => ch.toUpperCase())), h("p", { class: "small muted" }, `Measure: ${c.measure}`), replacesLine(open)],
    "Start this change", "/api/review/change", { flow: c.flow }, STARTED, "data-change");

/** "switches, on time on average" / "switches, 30 min early on average", never a signed number. */
function switchLine(count: number, avg: number | null): string {
  const noun = count === 1 ? "switch" : "switches";
  if (avg == null) return `${noun} logged`;
  const m = Math.round(Math.abs(avg));
  if (m === 0) return `${noun}, on time on average`;
  return `${noun}, ${m} min ${avg > 0 ? "late" : "early"} on average`;
}

function stepWeek(host: ReviewHost, s: ReviewState): void {
  const tag = s.transitions.tags[0];
  const grid = h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" },
    stat(String(s.mornings), s.mornings === 1 ? "morning launched" : "mornings launched"),
    stat(String(s.evenings), s.evenings === 1 ? "evening review" : "evening reviews"),
    stat(`${s.focus.sessions}`, `${s.focus.sessions === 1 ? "focus session" : "focus sessions"}, ${s.focus.minutes} min`),
    stat(String(s.transitions.count), switchLine(s.transitions.count, s.transitions.avg_delta)),
    stat(String(s.resets + s.calm), s.resets + s.calm === 1 ? "reset or calm break" : "resets and calm breaks"),
    stat(s.mood_avg == null ? "Not yet" : `${s.mood_avg} of 5`, s.mood_avg == null ? "no morning mood logged" : "average morning mood"));
  const split = h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
    h("p", { class: "kicker" }, "Time split, from focus sessions"),
    ...s.allocation.rows.map((r) => h("div", { style: "display:flex;flex-direction:column;gap:4px" },
      h("div", { class: "between small" }, h("span", {}, r.domain), h("span", { class: "muted" }, `${r.pct}% (target ${r.target}%)`)),
      h("div", { "aria-hidden": "true", style: "height:6px;border-radius:3px;background:var(--line);position:relative;overflow:hidden" },
        h("span", { style: `position:absolute;inset:0 auto 0 0;width:${Math.min(100, r.pct)}%;background:var(--amber)` }),
        h("span", { style: `position:absolute;top:0;bottom:0;left:${r.target}%;width:2px;background:var(--ink)` })))),
    h("p", { class: "small" }, s.allocation.line));
  const wins = s.wins.length
    ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
        h("p", { class: "kicker" }, "Wins you wrote down"), ...s.wins.slice(0, 5).map((w) => h("p", { class: "small" }, w)))
    : null;
  const flows = (s.friction ?? []).filter((f) => f.this_week.runs || f.flagged);
  const friction = flows.length
    ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
        h("p", { class: "kicker" }, "How the daily flows went"),
        ...flows.map((f) => h("p", { class: "small", style: f.flagged ? "color:var(--amber)" : "" }, frictionLine(f))),
        flows.some((f) => f.flagged) ? h("p", { class: "small muted" }, "A skip is data, not failure. At the end you pick keep, change or cut.") : null)
    : null;
  // M4 item 2: catches as plain counts, catches first. No score, no streak.
  const c = s.catches;
  const catchCard = c && (c.caught + c.caught_early + c.snapped + c.calm + c.kit_catches) > 0
    ? h("div", { class: "card", "data-catches": "", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
        h("p", { class: "kicker" }, "Catches"), h("p", { class: "small" }, c.line))
    : null;
  // M5 item 2: plateau. Use steady, benefit flat for 3 weeks: say so plainly. The choice is in step 4.
  const pl = s.plateau;
  const plateauCard = pl?.ask
    ? h("div", { class: "card", "data-plateau": "", style: "display:flex;flex-direction:column;gap:6px;padding:14px;border-color:var(--amber)" },
        h("p", { class: "kicker amber" }, "Is it still helping?"),
        h("p", {}, pl.line),
        ...pl.signals.map((x) => h("p", { class: "small" }, x)),
        h("p", { class: "small muted" }, "That is not a failure. At the end you pick a change or a rest."))
    : null;
  // M7 item 4 (section 9.2): which calm tools lift his mood most, last 4 weeks. Averages only.
  const ch = s.calm_helps;
  const calmCard = ch
    ? h("div", { class: "card", "data-calm-helps": "", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
        h("p", { class: "kicker" }, "Calm that helps you (last 4 weeks)"),
        h("p", { class: "small" }, ch.line),
        ...ch.rows.map((r) => h("p", { class: "small muted" }, `${r.label}: mood ${r.lift > 0 ? "up" : r.lift < 0 ? "down" : "same"}${r.lift ? ` ${Math.abs(r.lift)}` : ""}, ${r.rated} rated`)))
    : null;
  // M10 item 4d: his north stars as context, only when saved.
  const stars = s.north_stars?.length
    ? h("div", { class: "card", "data-north-stars": "", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
        h("p", { class: "kicker" }, "Your north stars"),
        h("ul", { style: "margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px" }, ...s.north_stars.map((x) => h("li", { class: "small" }, x))))
    : null;
  // M10 item 4a: repeated thorns and roses from the last 4 weeks. One tap each; he can ignore them.
  const pats = s.patterns ?? [];
  host.show(frame(host, 0, stars, grid, plateauCard, catchCard, calmCard, split, friction,
    tag && tag.key !== "none" ? h("p", { class: "small" }, `Most common thing that slowed a switch: ${tag.label} (${tag.count}).`) : null,
    wins,
    pats.length ? h("p", { class: "small muted" }, "Your evening reviews repeat these words. A tap starts one. You can skip them.") : null,
    ...pats.map((p) => patternCard(host, p, s.open_experiment?.hypothesis)),
    s.curve ? h("button", { class: "btn text small", style: "align-self:flex-start;text-align:left", onclick: () => { location.hash = "#curve/review"; } }, `Compounding Curve: ${s.curve.line}`) : null,
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { location.hash = "#summary/review"; } }, "One-page summary for a clinician"),
    h("button", { class: "btn text small", style: "align-self:flex-start", onclick: () => { location.hash = "#review/decisions"; } }, "Decision log"),
    h("button", { class: "btn primary", onclick: () => stepTriage(host, s, 0) }, s.triage.length ? `Next: ${s.triage.length} ${s.triage.length === 1 ? "thread needs" : "threads need"} a decision` : "Next")));
}

function stepTriage(host: ReviewHost, s: ReviewState, i: number): void {
  const t = s.triage[i];
  if (!t) { void stepRead(host, s); return; }
  const days = t.last_activity_at ? Math.floor((Date.now() - Date.parse(t.last_activity_at)) / 86400000) : null;
  const msg = h("p", { class: "small", role: "status" });
  const input = h("input", { type: "text", style: "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px", maxlength: "300", placeholder: "Next step is ...", value: t.next_step ?? "", "aria-label": "Next step" }) as HTMLInputElement;
  const stepBox = h("div", { hidden: true, style: "display:flex;flex-direction:column;gap:8px" }, input);
  let chosen: string | null = null;
  const save = h("button", { class: "btn primary", hidden: true }, "Save decision");
  const send = async (decision: string) => {
    const step = input.value.trim();
    if (step && suggestsCrisis(step)) { host.show(frame(host, 1, careCard())); return; }
    if ((decision === "finish" || decision === "shrink" || decision === "restart") && !step) { msg.textContent = "Write the next step first."; input.focus(); return; }
    save.setAttribute("disabled", "");
    try {
      const r = await api<{ ok?: true; crisis?: Care }>("/api/review/triage", { thread_id: t.id, decision, step: step || undefined });
      if (r.crisis) { host.show(frame(host, 1, careCard(r.crisis))); return; }
      stepTriage(host, s, i + 1);
    } catch (e) { msg.textContent = (e as Error).message; save.removeAttribute("disabled"); }
  };
  save.addEventListener("click", () => { if (chosen) void send(chosen); });
  // M10 item 1: a parked thread whose 30 days are up asks keep parked, restart or kill.
  const parked = t.status === "parked" && !!t.decision_due_at;
  const choices: Array<[string, string, string]> = parked ? [
    ["park", "Keep it parked", `Ask again in ${PARK_DAYS} days`],
    ["restart", "Restart it", "Write the first step back"],
    ["kill", "Kill it", "Let it go on purpose"],
  ] : [
    ["finish", "Finish", "Do the last step this week"],
    ["shrink", "Shrink", "Make it smaller and keep going"],
    ["park", "Park", "Stop for now, keep the notes"],
    ["kill", "Kill", "Let it go on purpose"],
  ];
  const pick = (key: string) => {
    chosen = key;
    buttons.forEach((b, j) => {
      const on = choices[j]![0] === key;
      b.setAttribute("aria-pressed", String(on));
      b.style.borderColor = on ? "var(--amber)" : "";
    });
    stepBox.hidden = !(key === "finish" || key === "shrink" || key === "restart");
    input.placeholder = key === "shrink" ? "The smaller next step is ..." : key === "restart" ? "The first step back is ..." : "The last step is ...";
    save.hidden = false;
    msg.textContent = "";
  };
  const buttons: HTMLElement[] = choices.map(([key, label, hint]) => h("button", {
    class: "btn", "aria-pressed": "false", "data-decision": key,
    style: "display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:3px;text-align:left;padding:12px 14px;line-height:1.3",
    onclick: () => pick(key),
  }, h("span", { style: "font-weight:600" }, label), h("span", { class: "small muted" }, hint)));
  host.show(frame(host, 1,
    h("p", { class: "kicker" }, `Thread ${i + 1} of ${s.triage.length}`),
    t.second ? h("p", { class: "small", style: "color:var(--amber)" }, "Second review in a row with no call. This time it gets one. Not now parks it.") : null,
    parked ? h("p", { "data-parked-due": "", style: "font-weight:600" }, parkedLine(t.decision_due_at!, PARK_DAYS)) : null,
    h("div", { class: "card", style: "display:flex;flex-direction:column;gap:4px;padding:14px" },
      h("p", { class: "serif", style: "font-size:21px;overflow-wrap:anywhere" }, t.name),
      h("p", { class: "small muted" }, parked ? `${t.domain} · parked` : `${t.domain} · ${days == null ? "no activity logged" : `no activity for ${days} days`}`),
      t.next_step ? h("p", { class: "small" }, `Last next step: ${t.next_step}`) : null,
      t.stall_reason ? h("p", { class: "small" }, `Why it stalled: ${t.stall_reason}`) : null),
    h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" }, ...buttons),
    stepBox, save, msg,
    h("button", { class: "btn", onclick: () => stackStep(host, s, i, 0, {}) }, "Hard call? Use the Decision Stack"),
    // Skip stays one tap (section 1.7), but a second stall in a row cannot stay open (10.6.3): the skip parks it.
    t.second
      ? h("button", { class: "btn text small", style: "align-self:center", onclick: () => void send("park") }, "Not now. Park it.")
      : h("button", { class: "btn text small", style: "align-self:center", onclick: () => stepTriage(host, s, i + 1) }, "Skip this one")));
}

const DECISION_LABEL: Record<string, string> = { finish: "Finish", shrink: "Shrink", park: "Park", kill: "Kill" };

/** Decision Stack (M3 item 6): STAKES, SIGNAL, VALUES, OPTIONS, COMMIT, one per screen. Ends in a triage decision. */
function stackStep(host: ReviewHost, s: ReviewState, i: number, layer: number, a: Partial<StackAnswers>, chosen?: string): void {
  const t = s.triage[i]!;
  const names = ["Stakes", "Signal", "Values", "Options", "Commit"];
  const head = (n: number) => h("div", { style: "display:flex;flex-direction:column;gap:4px" },
    h("p", { class: "kicker amber" }, `Decision Stack · ${n + 1} of 5 · ${names[n]}`),
    h("p", { class: "small muted", style: "overflow-wrap:anywhere" }, t.name));
  const back = h("button", { class: "btn text small", style: "align-self:center", onclick: () => (layer === 0 ? stepTriage(host, s, i) : stackStep(host, s, i, layer - 1, a)) }, layer === 0 ? "Back to the 4 choices" : "Back");
  if (layer < 3) {
    const L = LAYERS[layer]!;
    host.show(frame(host, 1, head(layer),
      h("p", { class: "serif", style: "font-size:22px;line-height:1.25" }, L.q),
      L.key === "values" && t.why_it_matters ? h("p", { class: "small muted" }, `You said before: ${t.why_it_matters}`) : null,
      L.key === "signal" ? h("p", { class: "small muted" }, t.last_activity_at ? `Last activity ${Math.floor((Date.now() - Date.parse(t.last_activity_at)) / 86400000)} days ago.` : "No activity logged.") : null,
      ...L.opts.map(([v, label]) => h("button", { class: "btn opt", "aria-pressed": String(a[L.key] === v), onclick: () => stackStep(host, s, i, layer + 1, { ...a, [L.key]: v }) }, label)),
      back));
    return;
  }
  const answers = a as StackAnswers;
  if (layer === 3) {
    const sug = suggestDecision(answers);
    host.show(frame(host, 1, head(3),
      h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px;border-color:var(--amber)" },
        h("p", {}, `I think: ${DECISION_LABEL[sug.decision]}. ${sug.why[0]!.toUpperCase()}${sug.why.slice(1)}.`),
        h("p", { class: "small muted" }, "You decide.")),
      ...(["finish", "shrink", "park", "kill"] as const).map((d) => h("button", {
        class: "btn card-btn", "data-stack-decision": d, style: `flex-direction:column;align-items:flex-start;gap:3px;text-align:left${d === sug.decision ? ";border-color:var(--amber)" : ""}`,
        onclick: () => stackStep(host, s, i, 4, a, d),
      }, h("span", { style: "font-weight:600" }, DECISION_LABEL[d]!), h("span", { class: "small muted" }, OPTION_COST[d])) ),
      back));
    return;
  }
  const d = chosen!;
  const needsStep = d === "finish" || d === "shrink";
  const msg = h("p", { class: "small", role: "status" });
  const input = h("input", { type: "text", maxlength: "300", "aria-label": d === "kill" ? "Lesson" : "Next step", value: needsStep ? t.next_step ?? "" : "",
    placeholder: d === "kill" ? "What I learned is ... (optional)" : d === "shrink" ? "The smaller next step is ..." : "The last step is ...",
    style: "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px" }) as HTMLInputElement;
  const commit = h("button", { class: "btn primary" }, d === "kill" ? "Let it go" : d === "park" ? "Park it" : "Commit");
  commit.addEventListener("click", async () => {
    const step = input.value.trim();
    if (step && suggestsCrisis(step)) { host.show(frame(host, 1, careCard())); return; }
    if (needsStep && !step) { msg.textContent = "Write the next step first."; input.focus(); return; }
    commit.setAttribute("disabled", "");
    try {
      const r = await api<{ ok?: true; crisis?: Care }>("/api/review/stack", { thread_id: t.id, decision: d, step: step || undefined, ...answers });
      if (r.crisis) { host.show(frame(host, 1, careCard(r.crisis))); return; }
      stepTriage(host, s, i + 1);
    } catch (e) { msg.textContent = (e as Error).message; commit.removeAttribute("disabled"); }
  });
  host.show(frame(host, 1, head(4),
    h("p", { class: "serif", style: "font-size:22px;line-height:1.25" },
      d === "park" ? `Park it. It comes back in ${PARK_DAYS} days.` : d === "kill" ? "Let it go. Closing is a win." : needsStep ? "Say the next step in one line." : ""),
    d === "park" ? null : input,
    commit, msg, back));
}

function readView(host: ReviewHost, s: ReviewState, read: Read, notice: string | null): void {
  host.show(frame(host, 2,
    notice ? h("p", { class: "small muted" }, notice) : null,
    ...read.observations.map((o) => h("div", { class: "card", style: "padding:14px" }, h("p", {}, o))),
    read.experiment
      ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px;border-color:var(--amber)" },
          h("p", { class: "kicker amber" }, "One experiment for next week"),
          h("p", {}, read.experiment.text),
          read.experiment.measure ? h("p", { class: "small muted" }, `Measure: ${read.experiment.measure}`) : null)
      : null,
    read.notebook ? patternNote(host, read.notebook) : null,
    h("p", { class: "small muted" }, "These are guesses from your own data. You decide."),
    h("button", { class: "btn primary", onclick: () => stepDone(host, s, read) }, "Next")));
}

/** M6 item 6: the coach's pattern note goes into its memory only after Evan approves it. He can fix the words first. */
function patternNote(host: ReviewHost, note: string): HTMLElement {
  const box = h("textarea", { "aria-label": "Pattern note for your coach", rows: "3", maxlength: "600",
    style: "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;resize:vertical" }) as HTMLTextAreaElement;
  box.value = note;
  const status = h("p", { class: "small", role: "status", style: "color:var(--amber)" });
  const send = (decision: "approve" | "reject") => async () => {
    if (decision === "approve" && suggestsCrisis(box.value)) { host.show(frame(host, 2, careCard())); return; }
    try {
      const r = await api<{ ok?: true; approved?: boolean; crisis?: Care }>("/api/review/notebook", { decision, notes: decision === "approve" ? box.value : undefined });
      if (r.crisis) { host.show(frame(host, 2, careCard(r.crisis))); return; }
      card.replaceChildren(h("p", { class: "kicker" }, "Pattern note"), h("p", { class: "small" }, r.approved ? "Saved. Your coach uses it from now on." : "Left out. Your coach does not use it."));
    } catch (e) { status.textContent = (e as Error).message; }
  };
  const card = h("div", { class: "card", "data-pattern-note": "", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
    h("p", { class: "kicker" }, "Pattern note for your coach"),
    h("p", { class: "small muted" }, "Your coach reads this next week, only if you say yes. Fix any word."),
    box,
    h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" },
      h("button", { class: "btn", onclick: send("approve") }, "Yes, use it"),
      h("button", { class: "btn", onclick: send("reject") }, "Leave it out")),
    status);
  return card;
}

async function stepRead(host: ReviewHost, s: ReviewState): Promise<void> {
  if (s.read) { readView(host, s, s.read, null); return; }
  host.show(frame(host, 2, h("p", { class: "muted", role: "status" }, "Your coach is reading the week...")));
  try {
    const r = await api<{ read?: Read; notice?: string | null; crisis?: Care }>("/api/review/read", {});
    if (r.crisis) { host.show(frame(host, 2, careCard(r.crisis))); return; }
    s.read = r.read!;
    readView(host, s, r.read!, r.notice ?? null);
  } catch (e) {
    host.show(frame(host, 2, h("p", { class: "error", role: "alert" }, (e as Error).message), h("button", { class: "btn", onclick: () => void stepRead(host, s) }, "Try again")));
  }
}

function stepDone(host: ReviewHost, s: ReviewState, read: Read): void {
  const last = s.last_experiment && !s.last_experiment.verdict && s.last_experiment.hypothesis !== read.experiment?.text ? s.last_experiment : null;
  let verdict: string | null = null;
  let accept = !!read.experiment;
  const msg = h("p", { class: "small", role: "status" });
  const pills = (label: string, opts: Array<[string, string]>, pick: (v: string) => void, initial: string | null) => {
    const row = h("div", { role: "radiogroup", "aria-label": label, class: "row", style: "gap:8px;flex-wrap:wrap" });
    const draw = (sel: string | null) => row.replaceChildren(...opts.map(([v, l]) => h("button", {
      class: "btn small", role: "radio", "aria-checked": String(sel === v), style: sel === v ? "border-color:var(--amber);color:var(--amber)" : "",
      onclick: () => { pick(v); draw(v); },
    }, l)));
    draw(initial);
    return h("div", { style: "display:flex;flex-direction:column;gap:8px" }, h("p", { class: "kicker" }, label), row);
  };
  // Keep -> offer the experiment as a playbook rule, in his words.
  let ruleText = "";
  try { ruleText = last ? ruleFromExperiment(last.hypothesis) : ""; } catch { ruleText = ""; }
  let ruleCat: string = guessCategory(ruleText);
  const ruleInput = h("input", { type: "text", maxlength: "200", "aria-label": "Rule for your playbook", style: "min-height:52px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px" }) as HTMLInputElement;
  ruleInput.value = ruleText;
  const ruleBox = h("div", { hidden: true, style: "display:flex;flex-direction:column;gap:8px" },
    h("p", { class: "kicker" }, "Add it to your playbook"), ruleInput);
  const flagged = (s.friction ?? []).filter((f) => f.flagged);
  const friction: Record<string, string> = {};
  // M4 item 9: one skill of the week. Graduate only when the evidence says it is automatic; Evan decides.
  const sk = s.skill;
  let skillChoice: { action: string; key?: string } | null = sk?.current ? { action: "keep" } : sk?.suggested ? { action: "start", key: sk.suggested } : null;
  const nextBox = h("div", { hidden: true, style: "display:flex;flex-direction:column;gap:8px" });
  const nextPills = (forAction: string) => {
    const opts = (sk?.options ?? []).filter((o) => o.key !== sk?.current?.key);
    const pick = sk?.suggested && opts.some((o) => o.key === sk.suggested) ? sk.suggested : opts[0]?.key ?? null;
    skillChoice = { action: forAction, key: pick ?? undefined };
    const items: Array<[string, string]> = opts.map((o) => [o.key, o.label]);
    if (forAction === "graduate") items.push(["", "None for now"]);
    nextBox.replaceChildren(pills("Next skill", items, (v) => { skillChoice = { action: forAction, key: v || undefined }; }, pick));
    nextBox.hidden = !items.length;
  };
  const skillCard = !sk || (!sk.current && !sk.options.length) ? null
    : h("div", { class: "card", "data-skill": "", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
      h("p", { class: "kicker" }, "Skill of the week"),
      ...(sk.current
        ? [
          h("p", { style: "font-weight:600" }, sk.current.label),
          h("p", { class: "small muted" }, sk.current.line),
          sk.current.ready ? h("p", { class: "small", style: "color:var(--amber)" }, sk.current.ready) : null,
          pills("This week's skill", [["keep", "Keep practicing"], ...(sk.current.ready ? [["graduate", "Graduate it"] as [string, string]] : []), ["switch", "Switch"]], (v) => {
            if (v === "keep") { skillChoice = { action: "keep" }; nextBox.hidden = true; } else nextPills(v);
          }, "keep"),
          nextBox,
        ]
        : [
          h("p", { class: "small" }, "One skill at a time. Practice it this week; it shows on Home."),
          pills("Pick one skill for this week", [...sk.options.map((o) => [o.key, o.label] as [string, string]), ["", "Not this week"]], (v) => { skillChoice = v ? { action: "start", key: v } : null; }, sk.suggested ?? null),
        ]),
      sk.graduated.length ? h("p", { class: "small muted" }, `Automatic now: ${sk.graduated.join(", ")}.`) : null);
  // M5 item 2: change, rest or keep after a plateau. A rest is a valid outcome.
  const pl = s.plateau?.ask && s.plateau.proposal ? s.plateau : null;
  let plateauChoice: string | null = null;
  const plateauCard = pl
    ? h("div", { class: "card", "data-plateau-choice": "", style: "display:flex;flex-direction:column;gap:8px;padding:14px;border-color:var(--amber)" },
        h("p", { class: "small" }, pl.line),
        h("p", { class: "small" }, `Change: ${pl.proposal!.change.replace(/^I think /, "")}`),
        h("p", { class: "small" }, `Rest: ${pl.proposal!.rest.replace(/^Take a rest week: /, "")}`),
        pills("A change or a rest?", [["change", "Try the change"], ["rest", "Take a rest week"], ["keep", "Keep going as is"]], (v) => { plateauChoice = v; }, null))
    : null;
  const finish = h("button", { class: "btn primary" }, "Close the week");
  finish.addEventListener("click", async () => {
    finish.setAttribute("disabled", "");
    try {
      const rule = verdict === "keep" ? ruleInput.value.trim() : "";
      if (rule && suggestsCrisis(rule)) { host.show(frame(host, 3, careCard())); return; }
      const r = await api<{ cut?: string[]; playbook_rule_id?: number | null; plateau?: string | null; skill?: { started: string | null; graduated: string | null }; changes?: Change[] }>("/api/review/done", { accept_experiment: accept, last_experiment_id: last?.id, last_verdict: verdict ?? undefined, friction, playbook_rule: rule ? { rule, category: ruleCat } : undefined, skill: skillChoice ?? undefined, plateau: plateauChoice ?? undefined });
      const label = (k: string | null | undefined) => (k ? sk?.options.find((o) => o.key === k)?.label ?? sk?.current?.label ?? k : null);
      host.show(frame(host, 3,
        h("p", { class: "serif", style: "font-size:22px" }, "Week closed."),
        h("p", {}, accept && read.experiment ? `Your experiment starts now: ${read.experiment.text.replace(/^I think /, "")}` : "No experiment this week. That is fine."),
        r.playbook_rule_id ? h("p", { class: "small" }, "Added to your playbook. The coach uses it from now on.") : null,
        r.plateau === "rest" ? h("p", { class: "small" }, "Rest week. No pings for 7 days. Nothing is lost. Home can end it early.") : null,
        r.plateau === "change" ? h("p", { class: "small" }, "Change it is. The coach knows and backs it.") : null,
        r.skill?.graduated ? h("p", { class: "small" }, `${sk?.current?.label ?? "Your skill"} is automatic now. The app stops prompting for it.`) : null,
        r.skill?.started ? h("p", { class: "small" }, `Skill of the week: ${label(r.skill.started)}. It shows on Home.`) : null,
        ...(r.changes ?? []).map((c) => changeCard(host, 3, c, accept && read.experiment ? read.experiment.text : verdict && s.open_experiment?.id === last?.id ? null : s.open_experiment?.hypothesis)),
        r.cut?.length ? h("p", { class: "small" }, `Cut: ${flagged.filter((f) => r.cut!.includes(f.flow)).map((f) => f.label).join(", ")}. Less app is progress.${r.cut.includes("evening_review") ? " The evening ping is off. Settings can turn it back on." : ""}`) : null,
        reportLinks(s.week),
        h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
    } catch (e) { msg.textContent = (e as Error).message; finish.removeAttribute("disabled"); }
  });
  host.show(frame(host, 3,
    last ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
      h("p", { class: "small muted" }, `Last experiment: ${last.hypothesis}`),
      pills("Keep, change or drop it?", [["keep", "Keep"], ["change", "Change"], ["drop", "Drop"], ["inconclusive", "Not sure"]], (v) => { verdict = v; ruleBox.hidden = v !== "keep" || !ruleText; }, null),
      ruleBox,
      ruleText ? (() => { const p = pills("Category", CATEGORIES.map((c) => [c, c] as [string, string]), (v) => { ruleCat = v; }, ruleCat); ruleBox.append(p); return null; })() : null) : null,
    ...flagged.map((f) => h("div", { class: "card", style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
      h("p", { class: "small" }, `${f.label} was skipped ${Math.round(f.this_week.rate * 100)}% of the time this week and ${Math.round(f.last_week.rate * 100)}% last week.`),
      pills(`Keep, change or cut ${f.label}?`, [["keep", "Keep"], ["change", "Change it"], ["cut", "Cut it"]], (v) => { friction[f.flow] = v; }, null),
      f.flow === "evening_review" ? h("p", { class: "small muted" }, "Cut turns the evening ping off.") : null)),
    plateauCard,
    skillCard,
    read.experiment ? pills("Try the new experiment for 7 days?", [["yes", "Yes, start it"], ["no", "Not this week"]], (v) => { accept = v === "yes"; }, "yes") : null,
    read.experiment ? replacesLine(s.open_experiment && s.open_experiment.id !== last?.id ? s.open_experiment.hypothesis : null) : null,
    finish, msg));
}

/** M11 item 1 (section 10.6.7): the week as one HTML page. He opens, prints or saves it; the app sends it nowhere. */
function reportLinks(week?: string): HTMLElement {
  const q = week ? `?week=${encodeURIComponent(week)}` : "";
  const link = (href: string, text: string, extra: Record<string, string>) =>
    h("a", { class: "btn", href, style: "display:flex;align-items:center;justify-content:center;text-decoration:none", ...extra }, text);
  return h("div", { "data-review-report": "", style: "display:flex;flex-direction:column;gap:8px" },
    link(`/api/review/report${q}`, "Open the week as a page", { target: "_blank", rel: "noopener" }),
    link(`/api/review/report${q}${q ? "&" : "?"}download=1`, "Save the page", { download: "" }));
}

/** M10 item 4c: the decision log. Read only, newest first. */
type LoggedDecision = { id: number; week: string | null; stakes: string; signal: string; value: string; suggested: string | null; decision: string; commitment: string | null; created_at: string; thread: string | null };
const optLabel = (key: "stakes" | "signal" | "values", v: string) => LAYERS.find((l) => l.key === key)?.opts.find(([o]) => o === v)?.[1] ?? v;

function renderDecisionLog(host: ReviewHost): void {
  const back = h("button", { class: "btn", onclick: () => { location.hash = "#review"; } }, "Back to the review");
  const page = (...children: Array<HTMLElement | null>) => h("div", { class: "app-col" },
    h("div", { class: "top" }, h("div", { class: "between kicker" }, h("span", {}, "Weekly review"),
      h("span", { class: "row", style: "gap:14px;flex:none" }, host.feedback(), h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:16px" }, h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Decision log"), ...children));
  host.show(page(h("p", { class: "muted", role: "status" }, "Getting your decisions...")));
  api<{ decisions: LoggedDecision[] }>("/api/review/decisions")
    .then(({ decisions }) => {
      if (location.hash !== "#review/decisions") return;
      if (!decisions.length) { host.show(page(h("p", {}, "No decisions yet. Hard calls you make with the Decision Stack show here."), back)); return; }
      host.show(page(
        h("p", { class: "small muted" }, "Your hard calls, newest first. Read only."),
        h("ol", { "data-decision-log": "", style: "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px" },
          ...decisions.map((d) => h("li", { class: "card", style: "display:flex;flex-direction:column;gap:4px;padding:14px" },
            h("p", { class: "small muted" }, `${new Date(d.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}${d.week ? ` · ${d.week}` : ""}`),
            h("p", { style: "font-weight:600;overflow-wrap:anywhere" }, `${DECISION_LABEL[d.decision] ?? d.decision}: ${d.thread ?? "A thread you deleted"}`),
            h("p", { class: "small" }, `Stakes: ${optLabel("stakes", d.stakes)} Signal: ${optLabel("signal", d.signal)} Reason: ${optLabel("values", d.value)}.`),
            d.suggested && d.suggested !== d.decision ? h("p", { class: "small muted" }, `The stack said ${DECISION_LABEL[d.suggested] ?? d.suggested}. You chose ${DECISION_LABEL[d.decision] ?? d.decision}.`) : null,
            d.commitment ? h("p", { class: "small", style: "overflow-wrap:anywhere" }, d.decision === "kill" ? `Lesson: ${d.commitment}` : `Next step: ${d.commitment}`) : null))),
        back));
    })
    .catch((e) => host.show(page(h("p", { class: "error", role: "alert" }, (e as Error).message), back)));
}

export function renderReview(host: ReviewHost): boolean {
  if (location.hash === "#review/decisions") { renderDecisionLog(host); return true; }
  if (!/^#review\/?$/.test(location.hash)) return false;
  host.show(frame(host, 0, h("p", { class: "muted", role: "status" }, "Getting your week...")));
  loadReview()
    .then((s) => {
      if (!/^#review\/?$/.test(location.hash)) return;
      if (s.done) {
        host.show(frame(host, 3, h("p", {}, "You already closed this week. The next review opens on Friday."),
          ...(s.changes ?? []).map((c) => changeCard(host, 3, c, s.open_experiment?.hypothesis)),
          s.read ? h("div", { style: "display:flex;flex-direction:column;gap:8px" }, ...s.read.observations.map((o) => h("p", { class: "small" }, o))) : null,
          h("button", { class: "btn", onclick: () => stepWeek(host, s) }, "See the numbers again"),
          reportLinks(s.week),
          h("button", { class: "btn primary", onclick: leave }, "Back to Home")));
        return;
      }
      stepWeek(host, s);
    })
    .catch((e) => host.show(frame(host, 0, h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => renderReview(host) }, "Try again"))));
  return true;
}
