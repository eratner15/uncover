// Evening review v1 screens (M1 item 5). Served at /evening (push tap opens /evening?mic=1) and /wins.
// Flow: prompt -> one voice note (or text) -> parsed card -> "Looks right" or "Fix one field" -> done.
// "Rough day, skip" is one tap and has no follow-up. No streaks, points or badges anywhere.
import { h, micIcon } from "../dom";
import { feedbackButton, type Where } from "../feedback";
import { openMeditation } from "../calm/tools";
import * as api from "./api";
import { CATCH_DAYS, isAngerThorn } from "../../../src/shared/snap";
import { suggestsCrisis } from "../../../src/shared/crisis";
import {
  COLOR, COPY, DOMAINS, LABEL, MAX_RECORD_MS, QUESTION,
  applyFix, cardRows, clock, doneLine, elapsedSeconds, hasContent, ideaLine, pickMime, shortDate, withSuggestedWin,
  type Field, type Fields,
} from "./model";

const SETTLE_MS = 300;

interface Card {
  fields: Fields;
  ideas: string[];
  winDomain: string | null;
  voiceNoteId: number | null;
  transcript: string | null;
  suggested: boolean;
  fixed: Field | null;
}

export function mountEvening(root: HTMLElement, opts: { mic: boolean }): void {
  const startedAt = performance.now();
  let state: api.EveningState | null = null;
  let screen = "loading";
  let card: Card | null = null;
  let topDone: boolean[] = [];
  let catchDay: string | null = null;
  const threadLines = new Map<number, string>(); // M6 item 5: one optional line per thread touched today // M4 item 2: one optional tap, saved with the review
  let busy = false;
  let readyAt = 0;
  let recorder: { stop: () => void; cancel: () => void } | null = null;

  const where = (): Where => ({ screen: `evening:${screen}`, context: card?.fixed ? { field: card.fixed } : {} });

  function show(name: string, ...children: Array<HTMLElement | null>): void {
    screen = name;
    recorder && name !== "recording" && (recorder.cancel(), (recorder = null));
    const bar = h("div", { class: "between", style: "align-items:center;min-height:44px" },
      h("a", { class: "btn text", href: "/", style: "display:inline-flex;align-items:center;text-decoration:none" }, COPY.home),
      feedbackButton(where));
    root.replaceChildren(h("div", { class: "screen ev", style: "padding-top:max(16px,env(safe-area-inset-top))" }, bar, ...children));
    window.scrollTo(0, 0);
    readyAt = performance.now() + SETTLE_MS;
    const heading = root.querySelector("h1,h2") as HTMLElement | null;
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }

  /** One action at a time; a double tap on a new screen does nothing. */
  async function guard(fn: () => Promise<void>): Promise<void> {
    if (busy || performance.now() < readyAt) return;
    busy = true;
    navigator.vibrate?.(8);
    try {
      await fn();
    } finally {
      busy = false;
    }
  }

  const note = (text: string, cls = "muted small") => h("p", { class: cls, role: "status", "aria-live": "polite" }, text);

  // ---- Prompt ----------------------------------------------------------------
  function canRecord(): boolean {
    return !!state?.voice && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  function prompt(message?: string): void {
    const voice = canRecord();
    if (!voice) return textEntry(message ?? (state && !state.voice ? COPY.voiceOff : undefined));
    show("prompt",
      h("div", { class: "ev-center stagger" },
        h("p", { class: "kicker" }, COPY.kicker),
        h("h1", { class: "ev-title" }, "Rose, thorn, bud,", h("br"), "biggest win. ", h("em", { class: "gold" }, "Go.")),
        h("button", { class: "ev-mic", "aria-label": COPY.mic, onclick: () => void startRecording() }, micIcon(40)),
        message ? note(message, "error") : note(COPY.promptHint),
        h("div", { class: "ev-links" },
          h("button", { class: "btn text", onclick: () => textEntry() }, COPY.typeInstead),
          h("button", { class: "btn text", onclick: () => void skip() }, COPY.skip))));
  }

  // ---- Recording ---------------------------------------------------------------
  async function startRecording(): Promise<void> {
    if (recorder) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return textEntry(COPY.noMic);
    }
    const mime = pickMime((t) => MediaRecorder.isTypeSupported(t));
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    let cancelled = false;
    const t0 = performance.now();
    const time = h("p", { class: "num muted", "aria-hidden": "true" }, "0:00");
    const tick = setInterval(() => {
      const ms = performance.now() - t0;
      time.textContent = clock(ms);
      if (ms >= MAX_RECORD_MS && rec.state === "recording") rec.stop();
    }, 250);
    const cleanup = () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
    };
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      cleanup();
      recorder = null;
      if (cancelled) return;
      void sendAudio(new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }));
    };
    recorder = {
      stop: () => rec.state === "recording" && rec.stop(),
      cancel: () => {
        cancelled = true;
        if (rec.state === "recording") rec.stop();
        else cleanup();
      },
    };
    rec.start();
    screen = "recording";
    const stop = h("button", { class: "ev-mic rec", "aria-label": COPY.stop, onclick: () => recorder?.stop() }, stopIcon());
    root.replaceChildren(h("div", { class: "screen ev", style: "padding-top:max(16px,env(safe-area-inset-top))" },
      h("div", { class: "between", style: "align-items:center;min-height:44px" },
        h("button", { class: "btn text", onclick: () => { recorder?.cancel(); recorder = null; prompt(); } }, "Cancel"), h("span")),
      h("div", { class: "ev-center fade" },
        h("p", { class: "kicker amber" }, COPY.listening),
        h("h2", { class: "ev-title", style: "font-size:26px" }, "Rose, thorn, bud, biggest win."),
        stop, time)));
    stop.focus({ preventScroll: true });
  }

  function working(): void {
    show("working", h("div", { class: "ev-center fade" },
      h("div", { class: "breath-ring", style: "width:120px;height:120px", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:110px;height:110px" })),
      h("p", { class: "muted", role: "status" }, COPY.reading)));
  }

  async function sendAudio(blob: Blob): Promise<void> {
    working();
    try {
      const r = await api.sendVoice(blob);
      onParsed(r);
    } catch (e) {
      const code = e instanceof api.ApiError ? e.code : "";
      if (code === "voice_not_configured") return textEntry(COPY.voiceOff);
      prompt(code === "no_speech" ? COPY.noSpeech : COPY.voiceFail);
    }
  }

  // ---- Text fallback -----------------------------------------------------------
  function textEntry(message?: string): void {
    const box = h("textarea", { "aria-label": COPY.textPrompt, placeholder: COPY.textPlaceholder, rows: "6" }) as HTMLTextAreaElement;
    const status = message ? note(message, "error") : note("");
    const read = h("button", { class: "btn primary", onclick: () => guard(async () => {
      const text = box.value.trim();
      if (!text) { status.textContent = COPY.empty; return; }
      working();
      try {
        onParsed(await api.parseText(text));
      } catch {
        textEntry(COPY.saveFail);
        (root.querySelector("textarea") as HTMLTextAreaElement).value = text;
      }
    }) }, COPY.read);
    show("text",
      h("p", { class: "kicker" }, COPY.kicker),
      h("h2", {}, COPY.prompt),
      box, status, read,
      h("div", { class: "ev-links" },
        canRecord() ? h("button", { class: "btn text", onclick: () => prompt() }, "Use the mic") : null,
        h("button", { class: "btn text", onclick: () => void skip() }, COPY.skip)));
    queueMicrotask(() => box.focus({ preventScroll: true }));
  }

  // ---- Parsed card -------------------------------------------------------------
  function onParsed(r: api.Parsed): void {
    if (r.crisis) return crisis();
    const s = withSuggestedWin(r.fields, state?.suggested_win ?? null);
    card = {
      fields: s.fields, ideas: r.ideas, winDomain: r.win_domain, voiceNoteId: r.voice_note_id ?? null,
      transcript: r.transcript ?? null, suggested: s.suggested, fixed: null,
    };
    renderCard();
  }

  function renderCard(picking = false, message?: string): void {
    const c = card!;
    const rows = cardRows(c.fields).map((f, i, all) => {
      const value = c.fields[f];
      const label = h("span", { class: "ev-label", style: `color:${COLOR[f]}` }, LABEL[f]);
      const text = h("span", { class: value ? "ev-value" : "ev-value muted" }, value ?? COPY.notHeard,
        f === "biggest_win" && c.suggested ? h("span", { class: "ev-sugg" }, COPY.suggested) : null);
      const attrs = { class: `ev-row${i === all.length - 1 ? " last" : ""}${picking ? " pick" : ""}` };
      return picking
        ? h("button", { ...attrs, "aria-label": `Fix ${LABEL[f]}`, onclick: () => fixField(f) }, label, text)
        : h("div", attrs, label, text);
    });
    const ideas = ideaLine(c.ideas);
    const tt = state?.top_three;
    if (tt && topDone.length !== tt.items.length) topDone = [...tt.done];
    const top = tt
      ? h("div", { class: "ev-top" },
          h("p", { class: "kicker" }, COPY.topThree),
          tt.items.map((item, i) => {
            const b = h("button", { class: `ev-check${topDone[i] ? " on" : ""}`, role: "checkbox", "aria-checked": topDone[i] ? "true" : "false", onclick: () => {
              topDone[i] = !topDone[i];
              b.classList.toggle("on", topDone[i]);
              b.setAttribute("aria-checked", topDone[i] ? "true" : "false");
              navigator.vibrate?.(8);
            } }, h("span", { class: "ev-tick", "aria-hidden": "true" }), h("span", {}, item));
            return b;
          }))
      : null;
    // M4 item 2: daily catch log. One optional tap. Counts catches, never a score.
    const catchRow = picking ? null : h("div", { class: "ev-top", role: "radiogroup", "aria-label": "Anger today" },
      h("p", { class: "kicker" }, "Anger today"),
      h("div", { style: "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px" },
        ...CATCH_DAYS.map((d) => h("button", { class: "btn small", role: "radio", "aria-checked": String(catchDay === d.key), "data-catch": d.key,
          style: `min-height:48px;${catchDay === d.key ? "border-color:var(--amber);color:var(--amber)" : ""}`,
          onclick: (e: Event) => {
            catchDay = catchDay === d.key ? null : d.key;
            for (const b of (e.currentTarget as HTMLElement).parentElement!.children) {
              const on = (b as HTMLElement).dataset.catch === catchDay;
              b.setAttribute("aria-checked", String(on));
              (b as HTMLElement).style.borderColor = on ? "var(--amber)" : "";
              (b as HTMLElement).style.color = on ? "var(--amber)" : "";
            }
          } }, d.label))));
    // M6 item 5: threads touched today, one optional line each ("where it stands").
    const touched = state?.touched ?? [];
    const threadRows = picking || !touched.length ? null : h("div", { class: "ev-top" },
      h("p", { class: "kicker" }, "Threads you touched today"),
      ...touched.map((t) => {
        const box = h("input", { type: "text", "aria-label": `Where ${t.name} stands`, placeholder: "Where it stands, one line (optional)", maxlength: "200", "data-thread-line": String(t.id),
          style: "width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit" }) as HTMLInputElement;
        box.value = threadLines.get(t.id) ?? "";
        box.addEventListener("input", () => threadLines.set(t.id, box.value));
        return h("label", { style: "display:flex;flex-direction:column;gap:4px" }, h("span", { style: "font-weight:600" }, t.name), box);
      }));
    const actions = picking
      ? h("button", { class: "btn text", style: "align-self:center", onclick: () => renderCard() }, "Back")
      : h("div", { class: "ev-actions", style: "display:grid;gap:10px" + (c.fixed ? "" : ";grid-template-columns:repeat(2,minmax(0,1fr))") },
          c.fixed ? null : h("button", { class: "btn", onclick: () => renderCard(true) }, COPY.fixOne),
          h("button", { class: "btn primary", onclick: () => guard(confirm) }, COPY.looksRight));
    show(picking ? "fix-pick" : "card",
      h("h2", {}, COPY.cardTitle),
      picking ? h("p", { class: "muted small" }, COPY.fixPick) : null,
      h("div", { class: "card ev-card enter" }, rows),
      c.transcript && !picking ? h("p", { class: "ev-quote" }, `"${c.transcript.length > 110 ? c.transcript.slice(0, 107).trimEnd() + "..." : c.transcript}"`) : null,
      ideas && !picking ? h("p", { class: "muted small" }, ideas) : null,
      picking ? null : top,
      catchRow,
      threadRows,
      message ? note(message, "error") : null,
      actions);
  }

  function fixField(f: Field): void {
    const c = card!;
    const box = h("textarea", { "aria-label": QUESTION[f], rows: "3" }) as HTMLTextAreaElement;
    box.value = c.fields[f] ?? "";
    show("fix",
      h("p", { class: "kicker", style: `color:${COLOR[f]}` }, LABEL[f]),
      h("h2", {}, QUESTION[f]),
      box,
      h("button", { class: "btn primary", onclick: () => {
        c.fields = applyFix(c.fields, f, box.value);
        if (f === "biggest_win") c.suggested = false;
        c.fixed = f;
        renderCard();
      } }, COPY.fixSave),
      h("button", { class: "btn text", style: "align-self:center", onclick: () => renderCard(true) }, "Back"));
    queueMicrotask(() => {
      box.focus({ preventScroll: true });
      box.setSelectionRange(box.value.length, box.value.length);
    });
  }

  async function confirm(): Promise<void> {
    const c = card!;
    if (!hasContent(c.fields)) return renderCard(false, COPY.empty);
    const lines = [...threadLines].map(([thread_id, line]) => ({ thread_id, line: line.trim() })).filter((u) => u.line);
    if (lines.some((u) => suggestsCrisis(u.line))) return crisis();
    try {
      const r = await api.saveReview({
        fields: c.fields, ideas: c.ideas, win_domain: c.winDomain, voice_note_id: c.voiceNoteId,
        completion_seconds: elapsedSeconds(startedAt, performance.now()),
        top_three_done: state?.top_three ? topDone : null,
      });
      if (catchDay) await api.saveCatch(catchDay).catch(() => undefined); // the review saved; a lost tap is not worth an error
      if (lines.length) {
        const t = await api.saveThreadLines(lines).catch(() => null);
        if (t && "crisis" in t) return crisis();
      }
      done(doneLine({ skipped: false, win: r.win_id !== null, tomorrow: r.tomorrow_first_step }), false, isAngerThorn(c.fields.thorn) || catchDay === "snapped");
    } catch {
      renderCard(false, COPY.saveFail);
    }
  }

  // ---- Skip, crisis, done --------------------------------------------------------
  async function skip(): Promise<void> {
    await guard(async () => {
      try {
        await api.skipReview(elapsedSeconds(startedAt, performance.now()));
      } catch {
        // A skip that did not save is still a skip. No retry, no nag.
      }
      done(COPY.doneSkip, true);
    });
  }

  function crisis(): void {
    card = null;
    show("crisis", h("div", { class: "ev-center fade", style: "gap:18px" },
      h("h1", { class: "ev-title" }, COPY.crisisTitle),
      h("p", { style: "font-size:17px;line-height:1.5" }, COPY.crisisBody),
      h("p", { class: "ev-care" }, COPY.crisisCall),
      h("div", { class: "grid2", style: "width:100%" },
        h("a", { class: "btn primary ev-a", href: "tel:988" }, COPY.call988),
        h("a", { class: "btn ev-a", href: "sms:988" }, COPY.text988)),
      h("p", { class: "muted" }, COPY.crisisPerson),
      h("a", { class: "btn text ev-a", href: "/" }, COPY.close)));
  }

  function done(line: string, skipped = false, anger = false): void {
    show("done", h("div", { class: "ev-center fade" },
      h("h1", { class: "ev-title" }, "Done.", h("br"), "Go live your ", h("em", { class: "gold" }, "night.")),
      h("p", { class: "muted", style: "font-size:15px;line-height:1.5;max-width:30ch" }, line),
      // M6 item 5: a thorn about a snap gets one calm next step, never a lecture.
      anger ? h("p", { style: "font-size:15px;line-height:1.5;max-width:32ch" }, "Your thorn sounds like a snap. When you have 2 minutes, look at what led to it.") : null,
      anger ? h("div", { class: "ev-stack" },
        h("a", { class: "btn ev-a", href: "/#chain/evening", "data-anger": "chain" }, "Look at the chain (2 min)"),
        h("a", { class: "btn text ev-a", href: "/#repair/evening" }, "Draft a repair line")) : null,
      h("div", { class: "ev-stack" },
        h("button", { class: "btn", onclick: () => void windDown() }, COPY.windDown),
        skipped
          ? h("div", {}, h("p", { class: "muted", style: "font-size:14px;margin:8px 0 0" }, COPY.winsProof),
            h("a", { class: "btn text ev-a", href: "/wins", "data-bad-day": "wins" }, COPY.seeWins))
          : h("a", { class: "btn text ev-a", href: "/wins" }, COPY.winsWall),
        h("a", { class: "btn text ev-a", href: "/" }, COPY.close))));
  }

  async function windDown(): Promise<void> {
    // Section 9.2.5: offer the wind-down after the review (M7: the 5 min guided wind-down, trigger "evening").
    await openMeditation("winddown", { trigger: "evening" }).catch(() => undefined);
  }

  function already(r: NonNullable<api.EveningState["review"]>): void {
    show("already", h("div", { class: "ev-center fade" },
      h("p", { class: "kicker" }, r.skipped ? "Skipped tonight" : COPY.kicker),
      h("h1", { class: "ev-title" }, COPY.already),
      r.biggest_win ? h("p", { class: "muted" }, `Win: ${r.biggest_win}`) : null,
      h("div", { class: "ev-stack" },
        h("button", { class: "btn", onclick: () => void windDown() }, COPY.windDown),
        h("button", { class: "btn text", onclick: () => prompt() }, COPY.redo),
        h("a", { class: "btn text ev-a", href: "/wins" }, COPY.winsWall))));
  }

  // ---- Boot ----------------------------------------------------------------------
  show("loading", h("div", { class: "ev-center" },
    h("div", { class: "breath-ring", style: "width:120px;height:120px", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:110px;height:110px" }))));
  api.getEvening().then((s) => {
    state = s;
    if (s.review) return already(s.review);
    prompt();
    // Push tap: arm the mic. iOS may still need one tap, so the big button stays on the prompt screen.
    if (opts.mic && canRecord()) void startRecording().catch(() => undefined);
  }).catch(() => textEntry(COPY.saveFail));
}

function stopIcon(): SVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  for (const [k, v] of Object.entries({ width: "34", height: "34", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const r = document.createElementNS(ns, "rect");
  for (const [k, v] of Object.entries({ x: "6", y: "6", width: "12", height: "12", rx: "2" })) r.setAttribute(k, v);
  svg.append(r);
  return svg;
}

// ---- Wins Wall ---------------------------------------------------------------------
export function mountWins(root: HTMLElement): void {
  let domain: string | null = null;
  const where = (): Where => ({ screen: "wins", context: domain ? { domain } : {} });

  async function render(): Promise<void> {
    let data: Awaited<ReturnType<typeof api.getWins>>;
    try {
      data = await api.getWins(domain);
    } catch {
      root.replaceChildren(h("div", { class: "screen center" }, h("p", { class: "error" }, COPY.saveFail)));
      return;
    }
    const chips = h("div", { class: "chips", role: "radiogroup", "aria-label": "Filter by area" },
      [null, ...DOMAINS].map((d) => {
        const n = d ? data.by_domain[d] ?? 0 : data.total;
        if (d && n === 0 && d !== domain) return null;
        return h("button", { class: "chip", role: "radio", "aria-checked": d === domain ? "true" : "false", onclick: () => { domain = d; void render(); } },
          `${d ?? COPY.winsAll} ${n}`);
      }));
    const grid = data.wins.length
      ? h("div", { class: "ev-wins stagger" }, data.wins.map((w) =>
          h("div", { class: "ev-win" },
            h("span", { class: "kicker" }, shortDate(w.date), w.domain ? ` · ${w.domain}` : ""),
            h("p", { class: "serif" }, w.text))))
      : h("p", { class: "muted" }, COPY.winsEmpty);
    root.replaceChildren(h("div", { class: "screen ev", style: "padding-top:max(16px,env(safe-area-inset-top))" },
      h("div", { class: "between", style: "align-items:center;min-height:44px" },
        h("a", { class: "btn text", href: "/", style: "display:inline-flex;align-items:center;text-decoration:none" }, COPY.home),
        feedbackButton(where)),
      h("h1", {}, COPY.winsTitle),
      chips, grid));
  }
  void render();
}
