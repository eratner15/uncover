// Repair helper (M4 item 4). After a snap: a short repair line for Evan to say or send himself.
// Draft only. The app never sends anything to anyone. Pure rules shared by the Worker, the web bundle and the tests.
import { suggestsCrisis } from "./crisis";

export const REPAIR_WHAT_MAX = 300;
export const REPAIR_LINE_MAX = 280;

/** What he did, as a short phrase for the stock lines. */
export const REPAIR_ACTS = [
  { key: "snapped", label: "I snapped", past: "snapped at you" },
  { key: "yelled", label: "I yelled", past: "raised my voice at you" },
  { key: "short", label: "I was short", past: "was short with you" },
  { key: "walked_off", label: "I walked off", past: "walked off in the middle of it" },
] as const;
export type RepairAct = (typeof REPAIR_ACTS)[number]["key"];
export const isRepairAct = (v: unknown): v is RepairAct => typeof v === "string" && REPAIR_ACTS.some((a) => a.key === v);

export const REPAIR_MODES = [
  { key: "say", label: "Say it" },
  { key: "text", label: "Text it" },
] as const;
export type RepairMode = (typeof REPAIR_MODES)[number]["key"];

/** Three stock lines: own it, name the cost to them, one next step. No "but", no excuse, no ask for forgiveness. */
export function stockRepairs(act: RepairAct): string[] {
  const did = REPAIR_ACTS.find((a) => a.key === act)!.past;
  return [
    `I ${did}. That was not fair to you. I am sorry.`,
    `I ${did} earlier. That was on me, not you. I am working on it.`,
    `I ${did}. You did not deserve that. Next time I will say "Give me a second." and take a minute.`,
  ];
}

export const REPAIR_JOB = `Job: Draft 3 short repair lines Evan can say or send himself after he snapped at someone. You draft only; he decides whether to use one.
You are a coach, not a therapist. Plain, warm, short.
Reply with JSON only, no prose:
{"crisis": false, "lines": ["...", "...", "..."]}
Rules for each line:
- 35 words or fewer. First person. Own it: say what he did, plainly.
- Name the cost to the other person. No excuse. Never use "but" or "if you". Never blame the other person. Do not ask for forgiveness.
- At most one small next step ("Next time I will take a minute.").
- Do not use the other person's name unless he gave it. Simplified Technical English. No em dashes.
- If anything suggests self-harm, suicide or harm to others (a threat, not only anger), reply {"crisis": true} and nothing else.`;

/** One repair line: one line, no em dashes, no "but" clause, capped. null when nothing is left. */
export function cleanRepair(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let s = v.replace(/\s*[–—]\s*/g, ", ").replace(/\s+/g, " ").trim().replace(/^["“]|["”]$/g, "");
  // An apology with "but" takes the apology back. Cut from the "but" to the end of that sentence.
  s = s.replace(/,?\s+\bbut\b[^.!?]*([.!?]|$)/gi, ".").replace(/\.\.+/g, ".").replace(/\s+\./g, ".").trim();
  if (!s) return null;
  if (s.length > REPAIR_LINE_MAX) s = `${s.slice(0, REPAIR_LINE_MAX - 1).trimEnd()}…`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parseRepairReply(reply: string): string[] | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const lines = (Array.isArray(j.lines) ? j.lines : []).map(cleanRepair).filter((l): l is string => !!l).slice(0, 3);
  if (!lines.length) return null;
  if (lines.some((l) => suggestsCrisis(l))) return "crisis";
  return lines;
}
