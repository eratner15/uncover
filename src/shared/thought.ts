// Thought record (M4 item 6, CBT). Pure rules shared by the Worker, the web bundle and the tests.
// Voice first: Evan talks, the coach drafts the situation, the hot thought, the thinking traps and a balanced thought;
// Evan edits every field. Stored only encrypted, field by field; only the trap labels stay plain (for pattern counts).
import { suggestsCrisis } from "./crisis";
import { cleanFactLine, isEmotion, type Emotion } from "./facts";

export const THOUGHT_TEXT_MAX = 1200;
export const THOUGHT_FIELD_MAX = 300;

/** Thinking traps (CBT cognitive distortions), in plain words. Labels only, never personal text. */
export const DISTORTIONS = [
  { key: "all_or_nothing", label: "All or nothing", hint: "Only total win or total fail." },
  { key: "mind_reading", label: "Mind reading", hint: "Sure of what they think, with no proof." },
  { key: "catastrophizing", label: "Worst case", hint: "Jump to the worst outcome." },
  { key: "should", label: "Should", hint: "Rules for how you or they must be." },
  { key: "labeling", label: "Labeling", hint: "One act becomes who you are." },
  { key: "discounting", label: "Discounting the good", hint: "The good part does not count." },
] as const;
export type Distortion = (typeof DISTORTIONS)[number]["key"];
export const isDistortion = (v: unknown): v is Distortion => typeof v === "string" && DISTORTIONS.some((d) => d.key === v);

/** Unique known trap keys, in list order. Unknown keys are dropped. */
export function cleanTags(v: unknown): Distortion[] {
  const set = new Set(Array.isArray(v) ? v.filter(isDistortion) : []);
  return DISTORTIONS.map((d) => d.key).filter((k) => set.has(k));
}

export interface ThoughtDraft { situation: string; thought: string; emotion: Emotion | null; tags: Distortion[]; balanced: string }

/** Questions that help him write a balanced thought himself. */
export const BALANCE_QUESTIONS = [
  "What would I tell a friend who thought this?",
  "What is the evidence for it, and against it?",
  "What is most likely, not best or worst?",
];

export const THOUGHT_JOB = `Job: Draft a CBT thought record from what Evan said. You draft; he edits every field.
You are a coach, not a therapist. Never diagnose. Plain, warm, short.
Reply with JSON only, no prose:
{"crisis": false, "situation": "...", "thought": "...", "emotion": "angry" | "anxious" | "hurt" | "ashamed" | "guilty" | "sad" | null, "tags": ["..."], "balanced": "..."}
Rules:
- situation: the facts only. Who, what, when. 25 words or fewer.
- thought: the hot thought, in his own words where you can, first person. 25 words or fewer.
- emotion: the strongest feeling, or null if you cannot tell.
- tags: 0 to 3 thinking traps that clearly fit, from: all_or_nothing, mind_reading, catastrophizing, should, labeling, discounting. Do not force one.
- balanced: one balanced thought he could believe. Not toxic positivity, not "everything is fine". It keeps what is true and drops the trap. First person. 35 words or fewer.
- Simplified Technical English. No em dashes.
- If anything suggests self-harm, suicide or harm to others (a threat, not only anger), reply {"crisis": true} and nothing else.`;

const field = (v: unknown) => cleanFactLine(v, THOUGHT_FIELD_MAX) ?? "";

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parseThoughtReply(reply: string): ThoughtDraft | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const d: ThoughtDraft = {
    situation: field(j.situation),
    thought: field(j.thought),
    emotion: isEmotion(j.emotion) ? j.emotion : null,
    tags: cleanTags(j.tags).slice(0, 3),
    balanced: field(j.balanced),
  };
  if (!d.situation && !d.thought) return null;
  if (suggestsCrisis(thoughtText(d))) return "crisis";
  return d;
}

/** Without a model: his words go in the situation; he writes the thought and the rest. */
export function plainThought(text: string): ThoughtDraft {
  return { situation: field(text), thought: "", emotion: null, tags: [], balanced: "" };
}

/** All the free text of a record, for the crisis check. */
export function thoughtText(d: { situation?: string; thought?: string; balanced?: string }): string {
  return [d.situation ?? "", d.thought ?? "", d.balanced ?? ""].join("\n");
}

/** Trap counts over many records, most common first. Labels only. For the weekly review and the clinician summary. */
export function tagCounts(rows: Array<{ distortion_tags: string | null }>): Array<{ key: Distortion; label: string; count: number }> {
  const n = new Map<Distortion, number>();
  for (const r of rows) {
    let tags: unknown = [];
    try { tags = JSON.parse(r.distortion_tags ?? "[]"); } catch { /* skip a bad row */ }
    for (const t of cleanTags(tags)) n.set(t, (n.get(t) ?? 0) + 1);
  }
  return DISTORTIONS.filter((d) => n.has(d.key)).map((d) => ({ key: d.key, label: d.label, count: n.get(d.key)! }))
    .sort((a, b) => b.count - a.count);
}
