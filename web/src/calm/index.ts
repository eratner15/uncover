// Calm layer v1: full-screen breathing circle (MASTER_PROMPT.md section 9.1).
// Other screens open a protocol by name:
//
//   import { openProtocol } from "../calm";
//   const result = await openProtocol("sigh", { trigger: "transition", autoStart: true });
//
// Flow: optional mood before (one tap starts) -> breathing circle with phase cue, countdown and cycle
// counter -> mood after (or Skip) -> logged to calm_sessions. Done ends at any time.
// Timing comes from src/shared/breath.ts and a monotonic clock (performance.now()).
import {
  MOODS, PROTOCOLS, PROTOCOL_ORDER, resolveProtocol, stateAt,
  type BreathProtocol, type CalmTrigger, type Mood, type ProtocolId,
} from "../../../src/shared/breath";
import type { CalmKind } from "../../../src/shared/calmTools";
import { logCalmSession } from "./api";
import { injectCalmStyles } from "./styles";
import { closeCalmTool, openCards, openGrounding, openMeditation, openToolByName, type ToolOptions, type ToolResult } from "./tools";

export { PROTOCOLS, PROTOCOL_ORDER, resolveProtocol };
export { closeCalmTool, openCards, openGrounding, openMeditation, openToolByName };
export type { ToolOptions, ToolResult };
export type { ProtocolId, CalmTrigger, Mood };

export interface OpenProtocolOptions {
  /** Why the calm layer opened. Default "manual". */
  trigger?: CalmTrigger;
  /** Skip the mood-before step and start the breath at once (for example from I'm frozen). */
  autoStart?: boolean;
  /** Ask mood before and after. Default true. */
  askMood?: boolean;
  /** Show the protocol chips so Evan can switch before the start. Default true. */
  allowSwitch?: boolean;
  /** Run only this many cycles (for example 1 sigh in the Snap kit). Default: the protocol's own count. */
  cycles?: number;
  /** Close on its own when the last cycle ends (no mood, no Close tap). Default false. */
  closeOnFinish?: boolean;
  /** Element to mount in. Default document.body. */
  parent?: HTMLElement;
  /** Inject a fetch (tests) or set false to skip logging. */
  fetchImpl?: typeof fetch | false;
  /** Clock override for tests. Must be monotonic. */
  now?: () => number;
}

export interface CalmResult {
  /** The breathing protocol, or the v2 tool Evan switched to from the breathe screen. */
  protocol: CalmKind;
  /** True if Evan closed it before the breath started. Nothing is logged then. */
  cancelled: boolean;
  /** True if the full protocol ran to the end. */
  completed: boolean;
  durationSeconds: number;
  moodBefore: Mood | null;
  moodAfter: Mood | null;
  /** True if the session was saved to the server. */
  logged: boolean;
}

type Stage = "ready" | "running" | "after";

let active: { close: () => void } | null = null;

export function listProtocols(): BreathProtocol[] {
  return PROTOCOL_ORDER.map((id) => PROTOCOLS[id]);
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fmtLength(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m === 0 ? `${s} s` : s === 0 ? `${m} min` : `${m} min ${s} s`;
}

/** Open a breathing protocol by id or alias ("box", "4-7-8", "478", "sigh", "coherent"). Resolves when it closes. */
export function openProtocol(name: string, opts: OpenProtocolOptions = {}): Promise<CalmResult> {
  const first = resolveProtocol(name);
  if (!first) return Promise.reject(new Error(`Unknown breathing protocol: ${name}`));
  active?.close();
  injectCalmStyles();

  const trigger: CalmTrigger = opts.trigger ?? "manual";
  const askMood = opts.askMood !== false;
  const allowSwitch = opts.allowSwitch !== false;
  const now = opts.now ?? (() => performance.now());
  const reduced = prefersReducedMotion();

  const sized = (p: BreathProtocol): BreathProtocol => (opts.cycles && opts.cycles > 0 ? { ...p, cycles: Math.min(p.cycles, Math.round(opts.cycles)) } : p);
  let protocol = sized(first);
  let stage: Stage = "ready";
  let startedAt = 0;
  let endedAt = 0;
  let completed = false;
  let moodBefore: Mood | null = null;
  let raf = 0;
  let lastPhaseKey = "";
  let wakeLock: { release: () => Promise<void> } | null = null;
  const previousFocus = document.activeElement as HTMLElement | null;

  // ---- DOM
  const root = el("div", "uc-calm");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Breathe");

  const top = el("div", "uc-calm__top");
  const closeBtn = el("button", "uc-calm__close", "Close");
  closeBtn.type = "button";
  top.append(closeBtn);

  const chips = el("div", "uc-calm__chips");
  chips.setAttribute("role", "radiogroup");
  chips.setAttribute("aria-label", "Breathing pattern");
  const chipBtns = new Map<ProtocolId, HTMLButtonElement>();
  for (const p of listProtocols()) {
    const b = el("button", "uc-calm__chip", p.name);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.protocol = p.id;
    b.addEventListener("click", () => selectProtocol(p.id));
    chipBtns.set(p.id, b);
    chips.append(b);
  }
  chips.hidden = !allowSwitch;

  const stageEl = el("div", "uc-calm__stage");
  const ring = el("div", "uc-calm__ring");
  ring.setAttribute("aria-hidden", "true");
  const orb = el("div", "uc-calm__orb");
  const label = el("div", "uc-calm__label");
  const phaseEl = el("span", "uc-calm__phase");
  const countEl = el("span", "uc-calm__count");
  label.append(phaseEl, countEl);
  ring.append(orb, label);
  stageEl.append(ring);

  const cue = el("p", "uc-calm__cue");
  cue.setAttribute("aria-live", "polite");
  const meta = el("p", "uc-calm__meta");

  const mood = el("div", "uc-calm__mood");
  const ask = el("p", "uc-calm__ask");
  const moods = el("div", "uc-calm__moods");
  moods.setAttribute("role", "group");
  const moodBtns: HTMLButtonElement[] = [];
  for (const m of MOODS) {
    const b = el("button", "uc-calm__moodbtn", m.label);
    b.type = "button";
    b.dataset.mood = String(m.value);
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => onMood(m.value));
    moodBtns.push(b);
    moods.append(b);
  }
  mood.append(ask, moods);

  const actions = el("div", "uc-calm__actions");
  const primary = el("button", "uc-calm__primary");
  primary.type = "button";
  const secondary = el("button", "uc-calm__secondary");
  secondary.type = "button";
  actions.append(primary, secondary);

  // Calm layer v2: other tools, only before the breath starts and only where switching is allowed.
  const more = el("div", "uc-calm__more");
  more.append(el("p", "uc-calm__ask", "Or try another calm tool"));
  const moreRow = el("div", "uc-calm__morerow");
  const tools: [string, (o: ToolOptions) => Promise<ToolResult>][] = [
    ["Grounding", (o) => openGrounding(o)],
    ["Meditate", (o) => openMeditation("reset", o)],
    ["Cards", (o) => openCards(o)],
  ];
  for (const [text, open] of tools) {
    const b = el("button", "uc-calm__chip", text);
    b.type = "button";
    b.addEventListener("click", () => void switchTo(open));
    moreRow.append(b);
  }
  more.append(moreRow);
  more.hidden = !allowSwitch;

  root.append(top, chips, stageEl, cue, meta, mood, actions, more);
  (opts.parent ?? document.body).append(root);

  let resolveFn!: (r: CalmResult) => void;
  const done = new Promise<CalmResult>((res) => (resolveFn = res));

  // ---- Rendering
  function setOrb(scale: number, kind: string | null): void {
    if (reduced) {
      // No movement. The phase shows by brightness and text only.
      orb.style.transform = "scale(0.8)";
      orb.style.opacity = kind === "in" ? "0.95" : kind === "out" ? "0.55" : kind === "hold" ? "0.8" : "0.75";
    } else {
      orb.style.transform = `scale(${scale.toFixed(4)})`;
    }
  }

  function renderReady(): void {
    stage = "ready";
    for (const [id, b] of chipBtns) b.setAttribute("aria-checked", String(id === protocol.id));
    ring.dataset.idle = "true";
    setOrb(0.55, null);
    orb.style.transform = reduced ? "scale(0.8)" : "";
    phaseEl.textContent = "";
    countEl.textContent = "";
    cue.textContent = protocol.intro;
    meta.textContent = `${protocol.name}, ${protocol.lengthLabel}`;
    mood.hidden = !askMood;
    ask.textContent = "How do you feel right now? Tap to start.";
    moods.setAttribute("aria-label", "Mood before");
    for (const b of moodBtns) b.setAttribute("aria-pressed", "false");
    primary.hidden = false;
    primary.textContent = "Start";
    secondary.hidden = true;
  }

  function renderRunning(): void {
    stage = "running";
    chips.hidden = true;
    more.hidden = true;
    ring.dataset.idle = "false";
    mood.hidden = true;
    primary.hidden = false;
    primary.textContent = "Done";
    secondary.hidden = true;
    lastPhaseKey = "";
  }

  function renderAfter(): void {
    stage = "after";
    chips.hidden = true;
    more.hidden = true;
    ring.dataset.idle = "true";
    orb.style.transform = reduced ? "scale(0.8)" : "";
    orb.style.opacity = "";
    phaseEl.textContent = "";
    countEl.textContent = "";
    const secs = Math.round((endedAt - startedAt) / 1000);
    cue.textContent = completed ? "Finished." : "Stopped.";
    meta.textContent = `${protocol.name}, ${fmtLength(secs)}`;
    if (askMood) {
      mood.hidden = false;
      ask.textContent = "How do you feel now?";
      moods.setAttribute("aria-label", "Mood after");
      for (const b of moodBtns) b.setAttribute("aria-pressed", "false");
      primary.hidden = true;
      secondary.hidden = false;
      secondary.textContent = "Skip";
      moodBtns[2]?.focus();
    } else {
      mood.hidden = true;
      primary.hidden = false;
      primary.textContent = "Close";
      secondary.hidden = true;
      primary.focus();
    }
  }

  function tick(): void {
    if (stage !== "running") return;
    const s = stateAt(protocol, now() - startedAt);
    if (s.done) {
      completed = true;
      finish();
      if (opts.closeOnFinish) void close(null);
      return;
    }
    setOrb(s.scale, s.phase.kind);
    const key = `${s.cycle}:${s.phaseIndex}`;
    if (key !== lastPhaseKey) {
      lastPhaseKey = key;
      phaseEl.textContent = s.phase.label;
      cue.textContent = s.phase.cue;
      meta.textContent = `Cycle ${s.cycle} of ${s.cycles}`;
      try {
        navigator.vibrate?.(8);
      } catch {
        /* not supported */
      }
    }
    const c = String(s.countdown);
    if (countEl.textContent !== c) countEl.textContent = c;
    raf = requestAnimationFrame(tick);
  }

  // ---- Actions
  /** Leave the breath screen (nothing logged for it) and run another calm tool. Resolves with that tool's result. */
  async function switchTo(open: (o: ToolOptions) => Promise<ToolResult>): Promise<void> {
    if (stage !== "ready") return;
    document.removeEventListener("keydown", onKey);
    root.remove();
    if (active === handle) active = null;
    const r = await open({ trigger, fetchImpl: opts.fetchImpl, parent: opts.parent, now: opts.now });
    resolveFn({ protocol: r.kind, cancelled: r.cancelled, completed: r.completed, durationSeconds: r.durationSeconds, moodBefore: r.moodBefore, moodAfter: r.moodAfter, logged: r.logged });
  }

  function selectProtocol(id: ProtocolId): void {
    if (stage !== "ready") return;
    protocol = sized(PROTOCOLS[id]);
    renderReady();
  }

  async function start(): Promise<void> {
    renderRunning();
    startedAt = now();
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wakeLock = wl ? await wl.request("screen") : null;
    } catch {
      wakeLock = null;
    }
    tick();
  }

  function finish(): void {
    if (stage !== "running") return;
    cancelAnimationFrame(raf);
    endedAt = now();
    releaseWakeLock();
    renderAfter();
  }

  function releaseWakeLock(): void {
    wakeLock?.release().catch(() => undefined);
    wakeLock = null;
  }

  function onMood(v: number): void {
    const m = v as Mood;
    if (stage === "ready") {
      moodBefore = m;
      for (const b of moodBtns) b.setAttribute("aria-pressed", String(b.dataset.mood === String(v)));
      void start();
    } else if (stage === "after") {
      void close(m);
    }
  }

  async function close(moodAfter: Mood | null, cancelled = false): Promise<void> {
    cancelAnimationFrame(raf);
    releaseWakeLock();
    document.removeEventListener("keydown", onKey);
    root.remove();
    if (active === handle) active = null;
    previousFocus?.focus?.();
    if (stage === "running") {
      endedAt = now();
    }
    const durationSeconds = cancelled ? 0 : Math.max(0, Math.round((endedAt - startedAt) / 1000));
    let logged = false;
    if (!cancelled && opts.fetchImpl !== false) {
      logged = await logCalmSession(
        { protocol: protocol.id, trigger, duration_seconds: durationSeconds, mood_before: moodBefore, mood_after: moodAfter },
        opts.fetchImpl || undefined,
      );
    }
    resolveFn({ protocol: protocol.id, cancelled, completed, durationSeconds, moodBefore, moodAfter, logged });
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      if (stage === "running") finish();
      else if (stage === "after") void close(null);
      else void close(null, true);
    }
  }

  primary.addEventListener("click", () => {
    if (stage === "ready") void start();
    else if (stage === "running") finish();
    else void close(null);
  });
  secondary.addEventListener("click", () => {
    if (stage === "after") void close(null);
  });
  closeBtn.addEventListener("click", () => {
    if (stage === "ready") void close(null, true);
    else if (stage === "running") {
      finish();
    } else void close(null);
  });
  document.addEventListener("keydown", onKey);

  const handle = { close: () => void close(null, stage === "ready") };
  active = handle;

  renderReady();
  if (opts.autoStart) void start();
  else primary.focus();
  return done;
}

/** Close the open calm overlay, if any. */
export function closeCalm(): void {
  active?.close();
  closeCalmTool();
}
