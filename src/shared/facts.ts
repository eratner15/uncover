// Check the facts + opposite action (M4 item 5, DBT emotion regulation). Pure rules shared by the Worker, the web bundle and the tests.
// Flow: name the feeling and how strong it is, split what happened into facts (what a camera would see) and story (what he
// tells himself), decide if the feeling fits the facts, pick one action, rate it again. The coach drafts; Evan decides.
import { suggestsCrisis } from "./crisis";

export const FACTS_TEXT_MAX = 600;
export const FACTS_LINE_MAX = 200;
export const FACTS_ACTION_MAX = 200;
export const FACTS_MAX_LINES = 4;

export const EMOTIONS = [
  { key: "angry", label: "Angry" },
  { key: "anxious", label: "Anxious" },
  { key: "hurt", label: "Hurt" },
  { key: "ashamed", label: "Ashamed" },
  { key: "guilty", label: "Guilty" },
  { key: "sad", label: "Sad" },
] as const;
export type Emotion = (typeof EMOTIONS)[number]["key"];
export const isEmotion = (v: unknown): v is Emotion => typeof v === "string" && EMOTIONS.some((e) => e.key === v);

export const FITS = [
  { key: "yes", label: "Yes, it fits" },
  { key: "partly", label: "Partly. It is too big" },
  { key: "no", label: "No, the story drives it" },
] as const;
export type Fits = (typeof FITS)[number]["key"];
export const isFits = (v: unknown): v is Fits => typeof v === "string" && FITS.some((f) => f.key === v);

/** Intensity is a 1 to 10 tap. Anything else is not a rating. */
export const isIntensity = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 10;

/** Opposite action (DBT): when the feeling does not fit the facts, or is too big, act opposite to its urge. */
export const OPPOSITE: Record<Emotion, string[]> = {
  angry: [
    "Step away from them for now. Gently, not with a slam.",
    "Unclench: open your hands, drop your shoulders, soften your face.",
    "Speak slower and softer than you want to.",
    "Do one small kind thing for them.",
  ],
  anxious: [
    "Take one small step toward the thing you fear.",
    "Stay where you are. Do not leave or check again.",
    "Stand tall and breathe out longer than you breathe in.",
  ],
  hurt: [
    "Reach out to them instead of pulling back.",
    "Assume the most generous reading. Then check it with one question.",
    "Do one kind thing for yourself.",
  ],
  ashamed: [
    "Stay in the room. Do not hide.",
    "Keep your head up and make eye contact.",
    "Tell one safe person what happened.",
  ],
  guilty: [
    "Do not apologize again for this.",
    "Do the thing again, without over-explaining.",
    "Let it go for today. Write it down for later.",
  ],
  sad: [
    "Get active: one small thing for 5 minutes.",
    "Go toward people, not away. Send one message.",
    "Stand up, open the blinds or step outside.",
  ],
};

/** When the feeling fits the facts: solve the problem or ride the wave. Never "you should not feel this". */
export const FITS_ACTIONS: string[] = [
  "Name the problem in one calm sentence.",
  "Take one small step to fix it today.",
  "Let the feeling be there. Breathe for 2 minutes and let it pass.",
];

/** Guilt that fits the facts points to a repair (the repair helper). */
export function actionsFor(emotion: Emotion, fits: Fits): string[] {
  return fits === "yes" ? FITS_ACTIONS : OPPOSITE[emotion];
}

export interface FactsDraft { facts: string[]; story: string[]; fits: Fits | null; why: string | null; action: string | null }

export const FACTS_JOB = `Job: Help Evan check the facts (DBT emotion regulation). He names a feeling, how strong it is (1 to 10) and what happened.
You are a coach, not a therapist. Plain, warm, short. You draft; he decides.
Reply with JSON only, no prose:
{"crisis": false, "facts": ["..."], "story": ["..."], "fits": "yes" | "partly" | "no", "why": "I think ...", "action": "..."}
Rules:
- facts: what a camera would see or hear. No guesses about intent. 1 to 4 short lines.
- story: what he tells himself about it (mind reading, worst case, "always", "never", "should"). 0 to 4 short lines, in his voice ("They think I...").
- fits: does the feeling, at that strength, fit the facts alone? "partly" if the feeling fits but is too big.
- why: one line that starts with "I think". Never tell him he should not feel it.
- action: one small thing he can do in the next 10 minutes. If fits is "no" or "partly", an opposite action (act opposite to the urge of the feeling). If "yes", one step to solve the problem or to ride the feeling out.
- Each line 25 words or fewer. Simplified Technical English. No em dashes. Never send or draft a message to anyone.
- If anything suggests self-harm, suicide or harm to others (a threat, not only anger), reply {"crisis": true} and nothing else.`;

/** One line: one line of text, no em dashes, no list marks, capped. null when nothing is left. */
export function cleanFactLine(v: unknown, max = FACTS_LINE_MAX): string | null {
  if (typeof v !== "string") return null;
  let s = v.replace(/\s*[–—]\s*/g, ", ").replace(/\s+/g, " ").trim().replace(/^([-*•]|\d+[.)])\s+/, "").replace(/^["“]|["”]$/g, "").trim();
  if (!s) return null;
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A list of lines from an array or from text with one line per row. */
export function cleanLines(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n+/) : [];
  return raw.map((x) => cleanFactLine(x)).filter((x): x is string => !!x).slice(0, FACTS_MAX_LINES);
}

/** The "why" line is an inference, so it always starts with "I think". */
export function cleanWhy(v: unknown): string | null {
  const s = cleanFactLine(v, 240);
  if (!s) return null;
  return /^I think\b/i.test(s) ? s.replace(/^i think/i, "I think") : `I think ${s.charAt(0).toLowerCase()}${s.slice(1)}`;
}

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parseFactsReply(reply: string): FactsDraft | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const draft: FactsDraft = {
    facts: cleanLines(j.facts),
    story: cleanLines(j.story),
    fits: isFits(j.fits) ? j.fits : null,
    why: cleanWhy(j.why),
    action: cleanFactLine(j.action, FACTS_ACTION_MAX),
  };
  if (!draft.facts.length && !draft.story.length) return null;
  if (suggestsCrisis(factsText(draft))) return "crisis";
  return draft;
}

/** Without a model: his words go in "Story" and he sorts them. Facts start empty. */
export function plainFacts(text: string): FactsDraft {
  const story = text.split(/(?<=[.!?])\s+|\n+/).map((x) => cleanFactLine(x)).filter((x): x is string => !!x).slice(0, FACTS_MAX_LINES);
  return { facts: [], story, fits: null, why: null, action: null };
}

/** All the free text of a check, for the crisis check. */
export function factsText(d: { facts?: string[]; story?: string[]; why?: string | null; action?: string | null }): string {
  return [...(d.facts ?? []), ...(d.story ?? []), d.why ?? "", d.action ?? ""].join("\n");
}

/** The change in plain words. No score, no percent, no judgment when it went up. */
export function intensityLine(before: number, after: number): string {
  if (after < before) return `Down from ${before} to ${after}. The skill did that.`;
  if (after === before) return `Still ${after}. That is OK. Doing the action is the skill, not the number.`;
  return `Up from ${before} to ${after}. That happens. Doing the action is the skill. Try a Snap kit breath if it keeps rising.`;
}
