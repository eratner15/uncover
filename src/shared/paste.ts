// Paste import (M3 item 3, MASTER_PROMPT.md section 11.5: "Claude chats: no API exists. Add an import screen
// where Evan pastes a STATUS.md or a summary"). Pure parse rules shared by the Worker, the web bundle and tests.
import { suggestsCrisis } from "./crisis";
import { statusSummary } from "./github";

export const PASTE_MAX = 20000;
export const FIELD_MAX = 280;
export interface PasteDraft { status: string | null; next_step: string | null; blocker: string | null }
export const EMPTY_DRAFT: PasteDraft = { status: null, next_step: null, blocker: null };

export const PASTE_JOB = `Job: Read a pasted project status (a STATUS.md, a Claude chat summary or notes) for one of Evan's threads.
Reply with JSON only, no prose:
{"crisis": false, "status": "...", "next_step": "...", "blocker": "..."}
Rules:
- status: where the project stands now, in one or two short sentences. 200 characters or fewer.
- next_step: the single next physical action, starting with a verb. 120 characters or fewer. null if the text has none.
- blocker: what is in the way, in one short sentence. null if the text names none.
- Use only what the text says. Do not invent. Simplified Technical English. No em dashes.
- Never copy names of clients, account numbers, money amounts or personal data. Leave them out.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

/** One field: plain spaces, no em or en dashes, no list marks, capped. Empty or "none" becomes null. */
export function cleanField(v: unknown, max = FIELD_MAX): string | null {
  if (typeof v !== "string") return null;
  let s = v.replace(/\s*[–—]\s*/g, ", ").replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "").replace(/\s+/g, " ").trim();
  s = s.replace(/^(next step|next|blocker|blocked by|blocked|status)\s*[:\-]\s*/i, "");
  if (!s || /^(none|null|n\/a|nothing)\.?$/i.test(s)) return null;
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Without a model: the status summary, the first "Next" line and the first "Blocked" / "Waiting" line. */
export function plainDraft(text: string): PasteDraft {
  const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "").replace(/^#{1,6}\s+/, "").replace(/[*_`]/g, ""));
  const after = (re: RegExp): string | null => {
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) return null;
    const rest = lines[i]!.replace(re, "").trim();
    if (rest) return rest;
    // A heading like "## Next" with the answer on the next non-empty line.
    return lines.slice(i + 1).find((l) => l) ?? null;
  };
  return {
    status: cleanField(statusSummary(text)),
    next_step: cleanField(after(/^(next steps?|up next|next)\b\s*[:\-]?\s*/i), 120),
    blocker: cleanField(after(/^(blockers?|blocked( by| on)?|waiting on|stuck on)\b\s*[:\-]?\s*/i)),
  };
}

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parsePasteReply(reply: string): PasteDraft | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const d: PasteDraft = { status: cleanField(j.status), next_step: cleanField(j.next_step, 120), blocker: cleanField(j.blocker) };
  if (!d.status && !d.next_step && !d.blocker) return null;
  if ([d.status, d.next_step, d.blocker].some((v) => v && suggestsCrisis(v))) return "crisis";
  return d;
}

/** The thread event for a confirmed paste. */
export function pasteEvent(d: PasteDraft): string {
  return [d.status ? `Pasted status: ${d.status}` : "Pasted a status.", d.next_step ? `Next step: ${d.next_step}` : null, d.blocker ? `In the way: ${d.blocker}` : null]
    .filter(Boolean).join(" ").slice(0, 600);
}
