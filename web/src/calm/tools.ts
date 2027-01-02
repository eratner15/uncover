// Calm layer v2 (MASTER_PROMPT.md section 9.1): grounding 5-4-3-2-1, guided meditations, protocol cards and 5 Whys.
// Each tool is a full-screen overlay in the calm style (web/src/calm/styles.ts), so it works on the offline
// /breathe page and from any screen:
//
//   import { openGrounding, openMeditation, openCards } from "../calm/tools";
//   await openMeditation("settle", { trigger: "low_mood" });
//
// Logging: one calm_sessions row per tool used (grounding_54321, meditation + variant, card + variant).
// Mood before and after is optional and encrypted by the Worker. Card and 5 Whys words never leave the phone;
// 5 Whys text is only checked for crisis words on the phone (care card, nothing logged).
import { MOODS, type CalmTrigger, type Mood } from "../../../src/shared/breath";
import {
  BODY_ZONES, CARDS, CARD_ORDER, ENERGY_AREAS, GROUNDING, MEDITATIONS, MEDITATION_ORDER, PAUSE_CHOICES,
  PAUSE_FEELINGS, WHYS_MAX, lowestEnergy, meditationAt, resolveMeditation, whyPrompt,
  type CalmKind, type CardId, type EnergyArea, type Meditation, type MeditationId,
} from "../../../src/shared/calmTools";
import { CRISIS_MESSAGE, suggestsCrisis } from "../../../src/shared/crisis";
import { logCalmSession } from "./api";
import { injectCalmStyles } from "./styles";

export interface ToolOptions {
  trigger?: CalmTrigger;
  /** Ask mood before and after (grounding and meditation). Default true. */
  askMood?: boolean;
  /** Start at once (meditation): no mood before, no chooser. */
  autoStart?: boolean;
  /** Show the meditation chips so Evan can switch before the start. Default true. */
  allowSwitch?: boolean;
  parent?: HTMLElement;
  /** Inject a fetch (tests) or set false to skip logging. */
  fetchImpl?: typeof fetch | false;
  now?: () => number;
}

export interface ToolResult {
  kind: CalmKind;
  variant: string | null;
  cancelled: boolean;
  completed: boolean;
  durationSeconds: number;
  moodBefore: Mood | null;
  moodAfter: Mood | null;
  logged: boolean;
}

const VOICE_KEY = "uc_calm_voice";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(cls: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.max(0, Math.round(sec % 60));
  return `${m}:${String(s).padStart(2, "0")}`;
}

let activeTool: { close: () => void } | null = null;

/** Close the open tool overlay, if any (counts as stopped, not cancelled, once it started). */
export function closeCalmTool(): void {
  activeTool?.close();
}

/** Shared frame: a dialog with Close at the top and a body that each screen replaces. */
function frame(label: string, opts: ToolOptions) {
  activeTool?.close();
  injectCalmStyles();
  const root = el("div", "uc-calm uc-calm--tool");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", label);
  const top = el("div", "uc-calm__top");
  const closeBtn = button("uc-calm__close", "Close", () => onClose());
  top.append(closeBtn);
  const body = el("div", "uc-calm__body");
  root.append(top, body);
  (opts.parent ?? document.body).append(root);
  const previousFocus = document.activeElement as HTMLElement | null;
  let onClose: () => void = () => undefined;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };
  document.addEventListener("keydown", onKey);
  return {
    root,
    body,
    setOnClose(fn: () => void) {
      onClose = fn;
      activeTool = { close: fn };
    },
    /** Replace the body with these nodes and focus the first button, or the given element. */
    show(nodes: Node[], focus?: HTMLElement | null) {
      body.replaceChildren(...nodes);
      (focus ?? body.querySelector<HTMLElement>("button, textarea"))?.focus();
    },
    remove() {
      document.removeEventListener("keydown", onKey);
      root.remove();
      if (activeTool && activeTool.close === onClose) activeTool = null;
      previousFocus?.focus?.();
    },
  };
}

function moodPicker(ask: string, onPick: (m: Mood) => void, groupLabel: string): HTMLElement {
  const wrap = el("div", "uc-calm__mood");
  wrap.append(el("p", "uc-calm__ask", ask));
  const row = el("div", "uc-calm__moods");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", groupLabel);
  for (const m of MOODS) {
    const b = button("uc-calm__moodbtn", m.label, () => onPick(m.value as Mood));
    b.dataset.mood = String(m.value);
    row.append(b);
  }
  wrap.append(row);
  return wrap;
}

function heading(text: string): HTMLElement {
  const h = el("h2", "uc-calm__h", text);
  h.tabIndex = -1;
  return h;
}

/** Care card in the calm style (the app's careCard needs app.css, which /breathe does not load). */
function calmCare(): HTMLElement {
  const box = el("div", "uc-calm__care");
  box.setAttribute("role", "alert");
  box.append(el("p", "uc-calm__h", CRISIS_MESSAGE.title), el("p", "", CRISIS_MESSAGE.body));
  const links = el("p", "uc-calm__links");
  const call = el("a", "", "Call 988");
  call.href = CRISIS_MESSAGE.call;
  const text = el("a", "", "Text 988");
  text.href = CRISIS_MESSAGE.text;
  links.append(call, text);
  box.append(links);
  return box;
}

async function log(opts: ToolOptions, kind: CalmKind, variant: string | null, seconds: number, before: Mood | null, after: Mood | null): Promise<boolean> {
  if (opts.fetchImpl === false) return false;
  return logCalmSession(
    { protocol: kind, variant, trigger: opts.trigger ?? "manual", duration_seconds: Math.max(0, Math.round(seconds)), mood_before: before, mood_after: after },
    opts.fetchImpl || undefined,
  );
}

// ---------------------------------------------------------------- grounding 5-4-3-2-1

export function openGrounding(opts: ToolOptions = {}): Promise<ToolResult> {
  const f = frame("Grounding 5-4-3-2-1", opts);
  const now = opts.now ?? (() => performance.now());
  const askMood = opts.askMood !== false;
  let startedAt = 0;
  let started = false;
  let completed = false;
  let moodBefore: Mood | null = null;
  let resolveFn!: (r: ToolResult) => void;
  const done = new Promise<ToolResult>((res) => (resolveFn = res));

  async function end(moodAfter: Mood | null): Promise<void> {
    f.remove();
    const secs = started ? (now() - startedAt) / 1000 : 0;
    const logged = started ? await log(opts, "grounding_54321", null, secs, moodBefore, moodAfter) : false;
    resolveFn({ kind: "grounding_54321", variant: null, cancelled: !started, completed, durationSeconds: Math.round(secs), moodBefore, moodAfter, logged });
  }
  f.setOnClose(() => void end(null));

  function ready(): void {
    const nodes: Node[] = [
      heading("Ground 5-4-3-2-1"),
      el("p", "uc-calm__cue", "Use your senses to come back to the room. Name things in your head. Nothing is typed."),
      el("p", "uc-calm__meta", "About 1 minute"),
    ];
    if (askMood) nodes.push(moodPicker("How do you feel right now? Tap to start.", (m) => { moodBefore = m; begin(); }, "Mood before"));
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Start", () => begin()));
    nodes.push(actions);
    f.show(nodes);
  }

  function begin(): void {
    started = true;
    startedAt = now();
    step(0);
  }

  function step(i: number): void {
    const g = GROUNDING[i]!;
    let count = 0;
    const h = heading(g.prompt);
    const dots = el("div", "uc-calm__dots");
    dots.setAttribute("aria-hidden", "true");
    for (let k = 0; k < g.count; k++) dots.append(el("span", "uc-calm__dot"));
    const live = el("p", "uc-calm__meta");
    live.setAttribute("aria-live", "polite");
    live.textContent = `0 of ${g.count}`;
    const tap = button("uc-calm__tap", g.sense, () => {
      count++;
      dots.children[count - 1]?.classList.add("is-on");
      live.textContent = `${count} of ${g.count}`;
      try { navigator.vibrate?.(8); } catch { /* not supported */ }
      if (count >= g.count) {
        tap.disabled = true;
        setTimeout(() => (i + 1 < GROUNDING.length ? step(i + 1) : after()), 450);
      }
    });
    tap.replaceChildren(el("span", "", g.sense));
    tap.setAttribute("aria-label", `${g.sense}: tap once for each thing`);
    const sense = el("p", "uc-calm__meta", `Step ${i + 1} of ${GROUNDING.length}`);
    f.show([sense, h, el("p", "uc-calm__cue", g.hint), dots, tap, live], tap);
  }

  function after(): void {
    completed = true;
    const nodes: Node[] = [heading("You are here."), el("p", "uc-calm__cue", "15 things, all in this room. Your mind is back with your body.")];
    const actions = el("div", "uc-calm__actions");
    if (askMood) {
      nodes.push(moodPicker("How do you feel now?", (m) => void end(m), "Mood after"));
      actions.append(button("uc-calm__secondary", "Skip", () => void end(null)));
    } else actions.append(button("uc-calm__primary", "Close", () => void end(null)));
    nodes.push(actions);
    f.show(nodes);
  }

  ready();
  return done;
}

// ---------------------------------------------------------------- guided meditations

function voiceOn(): boolean {
  try {
    return localStorage.getItem(VOICE_KEY) === "on";
  } catch {
    return false;
  }
}

function setVoice(on: boolean): void {
  try {
    localStorage.setItem(VOICE_KEY, on ? "on" : "off");
  } catch {
    /* storage can be blocked; the toggle still works for this session */
  }
}

function speak(text: string): void {
  try {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.85;
    u.pitch = 0.95;
    s.speak(u);
  } catch {
    /* no device voice */
  }
}

function stopVoice(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* none */
  }
}

/** Open a guided meditation by id or alias (reset, settle, winddown). Resolves when it closes. */
export function openMeditation(name: string, opts: ToolOptions = {}): Promise<ToolResult> {
  const first = resolveMeditation(name);
  if (!first) return Promise.reject(new Error(`Unknown meditation: ${name}`));
  const f = frame("Meditate", opts);
  const now = opts.now ?? (() => performance.now());
  const askMood = opts.askMood !== false;
  const reduced = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
  let m: Meditation = first;
  let startedAt = 0;
  let endedAt = 0;
  let running = false;
  let started = false;
  let completed = false;
  let moodBefore: Mood | null = null;
  let raf = 0;
  let lastCue = -1;
  let voice = voiceOn();
  let wakeLock: { release: () => Promise<void> } | null = null;
  let resolveFn!: (r: ToolResult) => void;
  const done = new Promise<ToolResult>((res) => (resolveFn = res));

  // Persistent stage: the ring is reused across screens.
  const ring = el("div", "uc-calm__ring");
  ring.setAttribute("aria-hidden", "true");
  const orb = el("div", "uc-calm__orb");
  const label = el("div", "uc-calm__label");
  const phaseEl = el("span", "uc-calm__phase");
  const countEl = el("span", "uc-calm__count");
  label.append(phaseEl, countEl);
  ring.append(orb, label);
  const stage = el("div", "uc-calm__stage");
  stage.append(ring);

  async function end(moodAfter: Mood | null): Promise<void> {
    cancelAnimationFrame(raf);
    stopVoice();
    wakeLock?.release().catch(() => undefined);
    if (running) endedAt = now();
    running = false;
    f.remove();
    const secs = started ? (endedAt - startedAt) / 1000 : 0;
    const logged = started ? await log(opts, "meditation", m.id, secs, moodBefore, moodAfter) : false;
    resolveFn({ kind: "meditation", variant: m.id, cancelled: !started, completed, durationSeconds: Math.round(secs), moodBefore, moodAfter, logged });
  }
  f.setOnClose(() => {
    if (running) stop();
    else void end(null);
  });

  function voiceToggle(): HTMLButtonElement {
    const b = button("uc-calm__toggle", "", () => {
      voice = !voice;
      setVoice(voice);
      paint();
      if (!voice) stopVoice();
    });
    const paint = () => {
      b.textContent = voice ? "Voice guide: on" : "Voice guide: off";
      b.setAttribute("aria-pressed", String(voice));
    };
    paint();
    return b;
  }

  function ready(): void {
    ring.dataset.idle = "true";
    orb.style.transform = reduced ? "scale(0.8)" : "";
    phaseEl.textContent = "";
    countEl.textContent = "";
    const nodes: Node[] = [];
    if (opts.allowSwitch !== false) {
      const chips = el("div", "uc-calm__chips");
      chips.setAttribute("role", "radiogroup");
      chips.setAttribute("aria-label", "Meditation");
      for (const id of MEDITATION_ORDER) {
        const c = button("uc-calm__chip", MEDITATIONS[id].name, () => { m = MEDITATIONS[id]; ready(); });
        c.setAttribute("role", "radio");
        c.setAttribute("aria-checked", String(id === m.id));
        chips.append(c);
      }
      nodes.push(chips);
    }
    nodes.push(stage, el("p", "uc-calm__cue", m.intro), el("p", "uc-calm__meta", `${m.name}. The words change as you go.`), voiceToggle());
    if (askMood) nodes.push(moodPicker("How do you feel right now? Tap to start.", (v) => { moodBefore = v; void begin(); }, "Mood before"));
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Start", () => void begin()));
    nodes.push(actions);
    f.show(nodes, actions.querySelector("button"));
  }

  const cueEl = el("p", "uc-calm__cue");
  cueEl.setAttribute("aria-live", "polite");
  const metaEl = el("p", "uc-calm__meta");
  const progress = el("div", "uc-calm__progress");
  const bar = el("span", "");
  progress.append(bar);
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", "Time");
  progress.setAttribute("aria-valuemin", "0");
  progress.setAttribute("aria-valuemax", "100");

  async function begin(): Promise<void> {
    started = true;
    running = true;
    startedAt = now();
    lastCue = -1;
    ring.dataset.idle = "false";
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Done", () => stop()));
    f.show([stage, cueEl, metaEl, progress, voiceToggle(), actions], actions.querySelector("button"));
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wakeLock = wl ? await wl.request("screen") : null;
    } catch {
      wakeLock = null;
    }
    tick();
  }

  function tick(): void {
    if (!running) return;
    const s = meditationAt(m, now() - startedAt);
    if (s.done) {
      completed = true;
      stop();
      return;
    }
    if (reduced) {
      orb.style.transform = "scale(0.8)";
      orb.style.opacity = s.breath === "in" ? "0.95" : "0.6";
    } else orb.style.transform = `scale(${s.scale.toFixed(4)})`;
    const ph = s.breath === "in" ? "In" : "Out";
    if (phaseEl.textContent !== ph) phaseEl.textContent = ph;
    if (s.cueIndex !== lastCue) {
      lastCue = s.cueIndex;
      cueEl.textContent = s.text;
      if (voice) speak(s.text);
    }
    const left = `${fmtClock(s.remaining)} left`;
    if (metaEl.textContent !== left) metaEl.textContent = left;
    const pct = Math.round(s.progress * 100);
    bar.style.width = `${pct}%`;
    progress.setAttribute("aria-valuenow", String(pct));
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    endedAt = now();
    stopVoice();
    wakeLock?.release().catch(() => undefined);
    wakeLock = null;
    ring.dataset.idle = "true";
    orb.style.transform = reduced ? "scale(0.8)" : "";
    orb.style.opacity = "";
    phaseEl.textContent = "";
    const secs = Math.round((endedAt - startedAt) / 1000);
    const nodes: Node[] = [stage, el("p", "uc-calm__cue", completed ? "Finished." : "Stopped."), el("p", "uc-calm__meta", `${m.name}, ${fmtClock(secs)}`)];
    const actions = el("div", "uc-calm__actions");
    if (askMood) {
      nodes.push(moodPicker("How do you feel now?", (v) => void end(v), "Mood after"));
      actions.append(button("uc-calm__secondary", "Skip", () => void end(null)));
    } else actions.append(button("uc-calm__primary", "Close", () => void end(null)));
    nodes.push(actions);
    f.show(nodes);
  }

  if (opts.autoStart) void begin();
  else ready();
  return done;
}

// ---------------------------------------------------------------- protocol cards and 5 Whys

/** Open the card list, or one card directly. Resolves when it closes. */
export function openCards(opts: ToolOptions & { card?: CardId } = {}): Promise<ToolResult> {
  const f = frame("Calm cards", opts);
  const now = opts.now ?? (() => performance.now());
  let card: CardId | null = null;
  let startedAt = 0;
  let resolveFn!: (r: ToolResult) => void;
  const result = new Promise<ToolResult>((res) => (resolveFn = res));
  let finished = false;

  async function end(completed: boolean, logIt: boolean): Promise<void> {
    if (finished) return;
    finished = true;
    f.remove();
    const secs = card ? (now() - startedAt) / 1000 : 0;
    const logged = card && completed && logIt ? await log(opts, "card", card, secs, null, null) : false;
    resolveFn({ kind: "card", variant: card, cancelled: !card, completed, durationSeconds: Math.round(secs), moodBefore: null, moodAfter: null, logged });
  }
  f.setOnClose(() => void end(false, false));

  function list(): void {
    card = null;
    const nodes: Node[] = [heading("Calm cards"), el("p", "uc-calm__cue", "Short tools for a hard moment. Pick the one that fits.")];
    const wrap = el("div", "uc-calm__list");
    for (const id of CARD_ORDER) {
      const c = CARDS[id];
      const b = button("uc-calm__card", "", () => open(id));
      b.append(el("span", "uc-calm__cardname", `${c.name} (${c.lengthLabel})`), el("span", "uc-calm__cardwhen", c.when));
      wrap.append(b);
    }
    nodes.push(wrap);
    f.show(nodes, wrap.querySelector("button"));
  }

  function open(id: CardId): void {
    card = id;
    startedAt = now();
    if (id === "decision_pause") pauseNotice();
    else if (id === "energy_audit") energy();
    else if (id === "body_scan") body(0);
    else whys(0, []);
  }

  function finish(title: string, line: string, extra: Node[] = []): void {
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Done", () => void end(true, true)));
    f.show([heading(title), el("p", "uc-calm__cue", line), ...extra, actions], actions.querySelector("button"));
  }

  // Decision Pause: Notice, Name, Choose.
  function pauseNotice(): void {
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "I noticed it", () => pauseName()));
    f.show([el("p", "uc-calm__meta", "1 of 3: Notice"), heading("Stop. Notice the pull."), el("p", "uc-calm__cue", "Something wants you to act right now. Say in your head what it is. Take one slow breath."), actions]);
  }
  function pauseName(): void {
    const chips = el("div", "uc-calm__chips");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Name the feeling");
    for (const feel of PAUSE_FEELINGS) chips.append(button("uc-calm__chip", feel, () => pauseChoose(feel)));
    f.show([el("p", "uc-calm__meta", "2 of 3: Name"), heading("Name the feeling."), el("p", "uc-calm__cue", "Naming it makes it a little smaller."), chips]);
  }
  function pauseChoose(feel: string): void {
    // The feeling is shown back once and never stored.
    const wrap = el("div", "uc-calm__list");
    for (const c of PAUSE_CHOICES) wrap.append(button("uc-calm__card", c.label, () => finish(`You chose: ${c.short}.`, c.line)));
    f.show([el("p", "uc-calm__meta", "3 of 3: Choose"), heading("Now choose. Do not react."), el("p", "uc-calm__cue", `You feel ${feel.toLowerCase()}. What is the wise move?`), wrap]);
  }

  // Energy Audit: 4 areas, 1 to 5 each.
  function energy(): void {
    const levels: Partial<Record<EnergyArea, number>> = {};
    const go = button("uc-calm__primary", "See what helps", () => {
      const low = lowestEnergy(levels);
      finish(low ? `Lowest: ${low.label}.` : "Your energy is fine in every area.", low ? low.low : "Nothing is low right now. Keep going, and take a break when you need one.");
    });
    go.disabled = true;
    const rows: Node[] = [];
    for (const a of ENERGY_AREAS) {
      const row = el("div", "uc-calm__level");
      row.append(el("span", "uc-calm__levelname", a.label));
      const g = el("div", "uc-calm__levels");
      g.setAttribute("role", "radiogroup");
      g.setAttribute("aria-label", `${a.label} energy, 1 low to 5 high`);
      for (let v = 1; v <= 5; v++) {
        const b = button("uc-calm__levelbtn", String(v), () => {
          levels[a.key] = v;
          for (const x of g.children) x.setAttribute("aria-checked", String(x === b));
          go.disabled = ENERGY_AREAS.some((e) => levels[e.key] === undefined);
        });
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", "false");
        b.setAttribute("aria-label", `${a.label} ${v}`);
        g.append(b);
      }
      row.append(g);
      rows.push(row);
    }
    const actions = el("div", "uc-calm__actions");
    actions.append(go);
    f.show([heading("Energy Audit"), el("p", "uc-calm__cue", "Rate each area, 1 low to 5 high. Nothing is saved."), ...rows, actions]);
  }

  // Body Scan Express: 8 zones, one tap each.
  function body(i: number): void {
    if (i >= BODY_ZONES.length) {
      finish("Body scan done.", "Notice how your body feels now. Keep the softness as you go back.");
      return;
    }
    const z = BODY_ZONES[i]!;
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", i + 1 < BODY_ZONES.length ? "Soft now. Next" : "Soft now. Finish", () => body(i + 1)));
    f.show([el("p", "uc-calm__meta", `${i + 1} of ${BODY_ZONES.length}`), heading(z.zone), el("p", "uc-calm__cue", z.cue), actions]);
  }

  // 5 Whys: up to 5 rounds of "why", then the root and one small step. Words stay on the phone.
  function whys(round: number, answers: string[]): void {
    const prompt = whyPrompt(round, answers[answers.length - 1] ?? "");
    const ta = el("textarea", "uc-calm__text");
    ta.rows = 3;
    ta.setAttribute("aria-label", round === 0 ? "What is bothering you" : `Why, round ${round}`);
    const careSlot = el("div", "");
    const submit = (root: boolean) => {
      const v = ta.value.trim();
      if (!v) { ta.focus(); return; }
      if (suggestsCrisis(v)) {
        careSlot.replaceChildren(calmCare());
        ta.value = "";
        ta.disabled = true;
        actions.replaceChildren(button("uc-calm__secondary", "Close", () => void end(false, false)));
        return;
      }
      const next = [...answers, v];
      if (root || next.length > WHYS_MAX) rootScreen(next);
      else whys(round + 1, next);
    };
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Next", () => submit(false)));
    if (round >= 2) actions.append(button("uc-calm__secondary", "That is the root", () => submit(true)));
    f.show([
      el("p", "uc-calm__meta", round === 0 ? "5 Whys" : `Why ${round} of ${WHYS_MAX}`),
      heading(prompt),
      el("p", "uc-calm__note", "Your words stay on this phone. Nothing is saved."),
      ta, careSlot, actions,
    ], ta);
  }
  function rootScreen(answers: string[]): void {
    const root = answers[answers.length - 1]!;
    const ta = el("textarea", "uc-calm__text");
    ta.rows = 2;
    ta.setAttribute("aria-label", "One small step for the root");
    const careSlot = el("div", "");
    const actions = el("div", "uc-calm__actions");
    actions.append(button("uc-calm__primary", "Done", () => {
      const v = ta.value.trim();
      if (v && suggestsCrisis(v)) {
        careSlot.replaceChildren(calmCare());
        ta.disabled = true;
        actions.replaceChildren(button("uc-calm__secondary", "Close", () => void end(false, false)));
        return;
      }
      void end(true, true);
    }));
    const thought = button("uc-calm__secondary", "Work it through with a thought record (3 min)", () => {
      void end(true, true).then(() => location.assign("/#thought"));
    });
    actions.append(thought);
    const quote = el("blockquote", "uc-calm__quote", root);
    f.show([heading("The root, in your words:"), quote, el("p", "uc-calm__cue", "What is one small step for it? Optional."), ta, careSlot, actions], ta);
  }

  if (opts.card) open(opts.card);
  else list();
  return result;
}

/** Map a /breathe?p= name to a v2 tool, or null if it is a breathing protocol (or unknown). */
export function openToolByName(name: string, opts: ToolOptions = {}): Promise<ToolResult> | null {
  const k = name.trim().toLowerCase();
  if (k === "ground" || k === "grounding" || k === "54321" || k === "grounding_54321") return openGrounding(opts);
  if (k === "cards") return openCards(opts);
  if (k === "whys" || k === "5whys" || k === "five_whys") return openCards({ ...opts, card: "five_whys" });
  if ((CARD_ORDER as readonly string[]).includes(k)) return openCards({ ...opts, card: k as CardId });
  if (resolveMeditation(k)) return openMeditation(k, opts);
  if (k === "meditate" || k === "meditation") return openMeditation("reset", opts);
  return null;
}

export type { MeditationId, CardId };
