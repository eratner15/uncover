// "Say more": voice first, text always works. Audio goes to /api/voice, which returns a transcript to confirm.
import { h, micIcon } from "./dom";

export function canRecord(): boolean {
  return typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
}

export async function transcribe(blob: Blob, context: string): Promise<string> {
  const res = await fetch(`/api/voice?context=${encodeURIComponent(context)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": blob.type || "audio/webm" },
    body: blob,
  });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(
    res.status === 503 ? "Voice is not set up yet. Type it instead."
    : res.status === 422 ? "I did not hear any words. Try again, closer to the phone."
    : res.status === 413 ? "That recording is too long. Split it in two, or type it."
    : `Voice did not work this time (${res.status}). Try again, or type it.`);
  const body = (await res.json()) as { transcript?: string };
  return body.transcript ?? "";
}

/** Panel with a mic button and a text box. Calls onText with the final text. */
export function sayMore(opts: { prompt: string; onText: (text: string) => Promise<boolean | void>; onCancel?: () => void; context: string; saveLabel?: string; placeholder?: string; value?: string }): HTMLElement {
  const box = h("textarea", { "aria-label": opts.prompt, placeholder: opts.placeholder ?? "Type here, or tap the mic." }) as HTMLTextAreaElement;
  if (opts.value) box.value = opts.value;
  const status = h("p", { class: "muted small", role: "status" });
  const save = h("button", { class: "btn primary", onclick: async () => {
    const text = box.value.trim();
    if (!text) { status.textContent = opts.onCancel ? "Say or type something first, or go back." : "Say or type something first."; return; }
    save.setAttribute("disabled", "");
    // If the save did not go through (offline, or a tap too soon), keep the text and let the user try again.
    const ok = await opts.onText(text);
    if (ok === false && save.isConnected) save.removeAttribute("disabled");
  } }, opts.saveLabel ?? "Save");

  let rec: MediaRecorder | null = null;
  let started = 0;
  // No aria-label: the visible text is the name, so voice control ("tap Tap to talk") works and screen readers hear
  // the recording state when the text changes (WCAG 2.5.3, docs/experiments.md E18).
  const mic = h("button", { class: "btn mic" }, micIcon(), "Tap to talk");
  mic.addEventListener("click", async () => {
    if (rec && rec.state === "recording") { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mic.classList.remove("rec");
        mic.lastChild!.textContent = "Tap to talk again";
        status.textContent = "Listening back...";
        try {
          const text = await transcribe(new Blob(chunks, { type: rec!.mimeType }), opts.context);
          box.value = [box.value.trim(), text].filter(Boolean).join(" ");
          status.textContent = `Got it. ${Math.round((Date.now() - started) / 1000)} s saved. Check the text, then Save.`;
        } catch (e) {
          status.textContent = (e as Error).message;
        }
      };
      started = Date.now();
      rec.start();
      mic.classList.add("rec");
      mic.lastChild!.textContent = "Listening. Tap to stop.";
    } catch {
      status.textContent = "No mic access. Type it instead.";
    }
  });
  const cancel = () => {
    if (rec && rec.state === "recording") rec.stop();
    opts.onCancel?.();
  };
  const panel = h("div", { class: "fade", style: "display:flex;flex-direction:column;gap:10px" },
    h("p", { style: "font-size:15px" }, opts.prompt),
    canRecord() ? mic : null,
    box, status, save,
    opts.onCancel ? h("button", { class: "btn text", style: "align-self:center", onclick: cancel }, "Back") : null);
  if (opts.onCancel) panel.addEventListener("keydown", (e) => { if (e.key === "Escape") cancel(); });
  queueMicrotask(() => box.focus({ preventScroll: true }));
  return panel;
}
