// Feedback sheet: one tap from any screen. Saves the note with the screen and card, so a build
// session can find the exact spot. See docs/IMPROVEMENT_LOG.md for how notes become fixes.
import { getFixes, markFixesSeen, sendFeedback } from "./api";
import { h } from "./dom";
import { sayMore } from "./voice";
import { careCard } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";

const KINDS: Array<[string, string]> = [["bug", "Bug"], ["confusing", "Confusing"], ["idea", "Idea"], ["love", "Love it"]];

/** Where the user is: step name plus the card or thread on screen. */
export type Where = { screen: string; context: Record<string, unknown> };

export function openFeedback(where: () => Where): void {
  if (document.querySelector(".sheet")) return;
  const opener = document.activeElement as HTMLElement | null;
  let kind = "bug";
  const close = () => {
    backdrop.remove();
    opener?.focus({ preventScroll: true });
  };
  const chips = h("div", { class: "chips", role: "radiogroup", "aria-label": "Kind of feedback" },
    KINDS.map(([k, label]) => {
      const chip = h("button", { class: "chip", role: "radio", "aria-checked": k === kind ? "true" : "false", onclick: () => {
        kind = k;
        chips.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", b === chip ? "true" : "false"));
      } }, label);
      return chip;
    }));
  const panel = sayMore({
    prompt: "What should change? Say it or type it.",
    context: "feedback",
    onCancel: close,
    onText: async (text) => {
      // Crisis words: send nothing, show care and 988 in the sheet.
      if (suggestsCrisis(text)) {
        status.replaceWith(careCard());
        return false;
      }
      const w = where();
      try {
        await sendFeedback({ kind, text, screen: w.screen, context: { ...w.context, theme: document.documentElement.dataset.theme, viewport: `${innerWidth}x${innerHeight}` } });
      } catch (e) {
        status.textContent = (e as Error).message;
        return false;
      }
      close();
      toast("Thanks. Your notes come first in the next build.");
      return true;
    },
  });
  const status = h("p", { class: "error", role: "alert" });
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "fb-title" },
    h("span", { class: "kicker amber" }, "Feedback"),
    h("h2", { id: "fb-title", style: "font-size:24px" }, "Make Uncover better"),
    h("p", { class: "muted small" }, "I save the screen you are on with your note."),
    chips, panel, status);
  const backdrop = h("div", { class: "sheet-backdrop", onclick: (e: Event) => { if (e.target === backdrop) close(); } }, sheet);
  backdrop.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Escape") close(); });
  document.body.append(backdrop);
}

export function feedbackButton(where: () => Where): HTMLElement {
  return h("button", { class: "btn text small", onclick: () => openFeedback(where) }, "Feedback");
}

function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const t = h("p", { class: "toast", role: "status" }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

/** "Fixed since last time": each fix shows once on Home, then it is marked seen. */
export async function fixesCard(): Promise<HTMLElement | null> {
  let fixes: Awaited<ReturnType<typeof getFixes>>["fixes"] = [];
  try {
    fixes = (await getFixes()).fixes;
  } catch {
    return null;
  }
  if (!fixes.length) return null;
  void markFixesSeen(fixes.map((f) => f.id)).catch(() => undefined);
  return h("div", { class: "note fade", style: "display:flex;flex-direction:column;gap:8px" },
    h("span", { class: "kicker amber" }, "Fixed since last time"),
    fixes.map((f) => h("p", { style: "font-size:14px;line-height:1.45" }, f.resolution ?? f.text)));
}
