// Talk mode for the coach (Evan, 2026-12-11: "add a voice too that I can talk to").
// Tap, talk, and the app stops listening when you go quiet. Whisper turns the words into text, the coach
// answers in the chat as usual, and the coach voice (Workers AI) reads the answer out loud. Hands-free mode
// listens again after each answer. Tap while it speaks to cut in. If the coach voice is not available
// (no budget, no AI binding, offline), the phone's own voice reads it. No audio is stored.
import { h, micIcon } from "./dom";
import { transcribe } from "./voice";

export type TalkAnswer = { reply: string } | "crisis" | null;
export interface TalkOpts {
  /** Send what he said to the coach. Resolves with the reply, "crisis" (the chat shows care), or null (error shown). */
  ask: (text: string) => Promise<TalkAnswer>;
  /** Leave talk mode for the text box. */
  onExit: () => void;
}
type Phase = "idle" | "listening" | "hearing" | "thinking" | "speaking";

const HANDS_FREE_KEY = "uncover.talk.handsfree";
const SPEECH_LEVEL = 0.035; // RMS of the mic signal that counts as speech
const SILENCE_MS = 1400; // quiet after speech that ends a turn
const NO_SPEECH_MS = 8000; // no speech at all: stop
const MAX_TURN_MS = 90000;

// A 0.05 s silent WAV, played inside the first tap so iPhone Safari lets the app play the coach audio later.
function silentWav(): string {
  const n = 2205, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  let s = "";
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return `data:audio/wav;base64,${btoa(s)}`;
}

function readHandsFree(): boolean {
  try { return localStorage.getItem(HANDS_FREE_KEY) !== "off"; } catch { return true; }
}
function writeHandsFree(on: boolean): void {
  try { localStorage.setItem(HANDS_FREE_KEY, on ? "on" : "off"); } catch { /* storage blocked: the toggle still works now */ }
}

export function talkPanel(opts: TalkOpts): { el: HTMLElement; stop: () => void } {
  let phase: Phase = "idle";
  let active = true;
  let handsFree = readHandsFree();
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let rec: MediaRecorder | null = null;
  let timer: number | null = null;
  let audio: HTMLAudioElement | null = null;
  let audioUrl: string | null = null;
  let stopTurn = () => {};

  const label = h("span", {}, "Tap to talk");
  const main = h("button", { class: "talk-btn", "data-phase": "idle" }, micIcon(34), label);
  const status = h("p", { class: "small muted", role: "status", "aria-live": "polite", style: "text-align:center;min-height:20px" });
  const hands = h("button", { class: "chip", "aria-pressed": String(handsFree), style: "align-self:center" }, "Hands-free");
  hands.addEventListener("click", () => { handsFree = !handsFree; writeHandsFree(handsFree); hands.setAttribute("aria-pressed", String(handsFree)); });

  const set = (p: Phase, text: string, note = "") => {
    phase = p;
    main.setAttribute("data-phase", p);
    label.textContent = text;
    status.textContent = note;
  };

  const clearTimer = () => { if (timer !== null) { clearInterval(timer); timer = null; } };
  const stopAudio = () => {
    if (audio) { audio.pause(); audio.onended = null; audio.onerror = null; }
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    try { window.speechSynthesis?.cancel(); } catch { /* no device voice */ }
  };

  // Inside the first tap: mic, audio context and audio element, so later playback is allowed.
  async function unlock(): Promise<boolean> {
    if (!audio) {
      audio = new Audio();
      audio.setAttribute("playsinline", "");
      audio.src = silentWav();
      void audio.play().catch(() => undefined);
      try { window.speechSynthesis?.speak(new SpeechSynthesisUtterance("")); } catch { /* none */ }
    }
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) ctx = new AC();
    }
    void ctx?.resume().catch(() => undefined);
    if (stream) return true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      set("idle", "Tap to talk", "No mic access. Allow the mic in Settings, or type instead.");
      return false;
    }
    if (ctx) {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
    }
    return true;
  }

  const level = (): number => {
    if (!analyser) return 0;
    const d = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(d);
    let sum = 0;
    for (const x of d) { const v = (x - 128) / 128; sum += v * v; }
    return Math.sqrt(sum / d.length);
  };

  function listen(): void {
    if (!active || !stream) return;
    stopAudio();
    const chunks: Blob[] = [];
    let heard = false, lastSpeech = 0, manual = false;
    // The level meter works only while the audio context runs; otherwise he taps to finish.
    const meter = () => !!analyser && ctx?.state === "running";
    const start = Date.now();
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      clearTimer();
      const type = rec?.mimeType || "audio/webm";
      rec = null;
      if (!active) return;
      if (!heard && !manual) { set("idle", "Tap to talk", "I did not hear you. Tap to talk when you are ready."); return; }
      void hear(new Blob(chunks, { type }));
    };
    stopTurn = () => { manual = true; rec?.stop(); };
    rec.start();
    set("listening", "Listening. Tap when done.", "I stop when you go quiet.");
    // Without an analyser (old browsers) he taps to stop; the timer still caps the turn.
    timer = window.setInterval(() => {
      const now = Date.now();
      if (meter() && level() > SPEECH_LEVEL) { heard = true; lastSpeech = now; }
      if (!rec || rec.state !== "recording") return;
      if ((heard && now - lastSpeech > SILENCE_MS) || (!heard && meter() && now - start > NO_SPEECH_MS) || now - start > MAX_TURN_MS) rec.stop();
    }, 100);
  }

  async function hear(blob: Blob): Promise<void> {
    set("thinking", "Listening back...", "");
    let text: string;
    try {
      text = (await transcribe(blob, "coach:talk")).trim();
    } catch (e) {
      set("idle", "Tap to talk", (e as Error).message);
      return;
    }
    if (!active) return;
    if (!text) { set("idle", "Tap to talk", "I did not catch any words. Try again."); return; }
    set("thinking", "Thinking...", "");
    const a = await opts.ask(text);
    if (!active) return;
    if (a === "crisis") { stop(); return; }
    if (!a) { set("idle", "Tap to talk", ""); return; }
    await speak(a.reply);
  }

  function deviceSpeak(text: string, done: () => void): void {
    try {
      const s = window.speechSynthesis;
      if (!s) { done(); return; }
      s.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = s.getVoices().find((x) => x.lang === "en-US" && /natural|premium|enhanced|samantha/i.test(x.name)) ?? s.getVoices().find((x) => x.lang === "en-US");
      if (v) u.voice = v;
      u.rate = 1;
      // Some phones never fire onend: a time limit from the text length keeps talk mode moving.
      let finished = false;
      const once = () => { if (!finished) { finished = true; clearTimeout(guard); done(); } };
      const guard = setTimeout(once, 3000 + text.length * 90);
      u.onend = once;
      u.onerror = once;
      s.speak(u);
    } catch { done(); }
  }

  async function speak(text: string): Promise<void> {
    set("speaking", "Speaking. Tap to cut in.", "");
    const after = () => {
      if (!active || phase !== "speaking") return;
      if (handsFree) listen(); else set("idle", "Tap to talk", "");
    };
    let r: Response | null = null;
    try {
      r = await fetch("/api/coach/speak", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    } catch { r = null; }
    if (!active || phase !== "speaking") return;
    if (r && r.ok && audio) {
      audioUrl = URL.createObjectURL(await r.blob());
      audio.src = audioUrl;
      audio.onended = after;
      audio.onerror = () => deviceSpeak(text, after);
      try { await audio.play(); return; } catch { /* blocked: fall back to the device voice */ }
    }
    deviceSpeak(text, after);
  }

  main.addEventListener("click", async () => {
    if (phase === "thinking") return;
    if (phase === "listening") { stopTurn(); return; }
    if (phase === "speaking") { stopAudio(); phase = "idle"; }
    if (await unlock()) listen();
  });

  function stop(): void {
    active = false;
    clearTimer();
    try { if (rec && rec.state === "recording") rec.stop(); } catch { /* already stopped */ }
    stopAudio();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    void ctx?.close().catch(() => undefined);
    ctx = null;
  }

  const el = h("div", { class: "fade talk", style: "display:flex;flex-direction:column;align-items:stretch;gap:12px" },
    main, status, hands,
    h("p", { class: "small muted", style: "text-align:center;margin:0" }, "No audio is saved. What you say shows in the chat."),
    h("button", { class: "btn text", style: "align-self:center", onclick: () => { stop(); opts.onExit(); } }, "Type instead"));
  return { el, stop };
}
