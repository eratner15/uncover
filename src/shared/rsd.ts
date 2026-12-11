// RSD reframe (M4 item 7). For criticism or perceived rejection (rejection sensitive dysphoria): what was said or done
// (fact), what it seems to mean (story), the most generous reading, then one action or no action. Pure rules shared by
// the Worker, the web bundle and the tests. RSD-aware means specific, private and without sarcasm (section 3.6).
import { suggestsCrisis } from "./crisis";
import { cleanFactLine, cleanLines } from "./facts";

export const RSD_TEXT_MAX = 800;
export const RSD_LINE_MAX = 240;

/** Stock generous readings. Not "it was nothing": each one is a real, common reason. */
export const GENEROUS = [
  "They were busy or tired, and it came out short.",
  "It was about the work, not about me as a person.",
  "They meant to help, and said it badly.",
  "It was about their day, not about me.",
];

/** One action, or no action. "No action" is first: it is a real choice, not a failure. */
export const RSD_ACTIONS = [
  { key: "none", label: "No action. Let it pass." },
  { key: "ask", label: "Ask one clear question to check the story." },
  { key: "keep", label: "Keep what is useful. Drop the rest." },
  { key: "wait", label: "Wait 24 hours before I answer." },
] as const;
export type RsdActionKey = (typeof RSD_ACTIONS)[number]["key"] | "own";
export const isRsdAction = (v: unknown): v is RsdActionKey => v === "own" || (typeof v === "string" && RSD_ACTIONS.some((a) => a.key === v));

export interface RsdDraft { fact: string[]; story: string[]; generous: string | null; action: string | null }

export const RSD_JOB = `Job: Help Evan with a moment of criticism or rejection that stung (rejection sensitive dysphoria). You draft; he edits.
You are a coach, not a therapist. Never diagnose. Be specific, private, warm. No sarcasm. Do not tell him it is nothing or that he is too sensitive.
Reply with JSON only, no prose:
{"crisis": false, "fact": ["..."], "story": ["..."], "generous": "...", "action": "..."}
Rules:
- fact: what was actually said or done, as a camera would record it. 1 or 2 short lines.
- story: what his brain says it means about him ("They think I...", "I always..."). 1 to 3 short lines.
- generous: the most generous reading that is still realistic. One line. Not "they love you", not "it means nothing".
- action: one small action, or "No action. Let it pass." when no action is the wiser choice. If the action is a message, he writes and sends it himself; never draft it to send.
- Each line 25 words or fewer. Simplified Technical English. No em dashes.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parseRsdReply(reply: string): RsdDraft | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const d: RsdDraft = {
    fact: cleanLines(j.fact).slice(0, 2),
    story: cleanLines(j.story).slice(0, 3),
    generous: cleanFactLine(j.generous, RSD_LINE_MAX),
    action: cleanFactLine(j.action, RSD_LINE_MAX),
  };
  if (!d.fact.length && !d.story.length) return null;
  if (suggestsCrisis(rsdText(d))) return "crisis";
  return d;
}

/** Without a model: his words go in "What was said or done"; he writes the story and picks a reading. */
export function plainRsd(text: string): RsdDraft {
  return { fact: cleanLines(text.replace(/\n+/g, " ")).slice(0, 2), story: [], generous: null, action: null };
}

export function rsdText(d: { fact?: string[]; story?: string[]; generous?: string | null; action?: string | null }): string {
  return [...(d.fact ?? []), ...(d.story ?? []), d.generous ?? "", d.action ?? ""].join("\n");
}

/** The sting before and after, in plain words. */
export function stingLine(before: number, after: number): string {
  if (after < before) return `The sting went from ${before} to ${after}.`;
  if (after === before) return `Still ${after}. A sting can take a while. You did not let the story run the show.`;
  return `Up from ${before} to ${after}. That happens. Be kind to yourself tonight.`;
}
