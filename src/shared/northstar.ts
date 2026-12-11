// First Uncover chapter 6 "What success looks like" (MASTER_PROMPT.md section 7.3). Pure logic, shared by the Worker
// and the phone. Four prompts, then 3 to 5 north star statements that Evan edits. Only the statements he saves are kept
// (as confirmed, stated `self` beliefs); his raw answers are never stored.

export const NORTH_GROUP = "North star";
export const NORTH_MIN = 1;
export const NORTH_MAX = 5;
export const NORTH_ANSWER_MAX = 600;
export const NORTH_STAR_MAX = 200;

export const NORTH_PROMPTS = [
  { key: "lcs", label: "LCS", prompt: "In 12 months, what does a win look like at LCS?" },
  { key: "cafecito", label: "Cafecito", prompt: "In 12 months, what does a win look like at Cafecito?" },
  { key: "joy", label: "Joy and revenue", prompt: "In 12 months, what does a win look like in joy and revenue?" },
  { key: "stop", label: "For you", prompt: "What would you want to stop feeling?" },
] as const;

export type NorthKey = (typeof NORTH_PROMPTS)[number]["key"];
export type NorthAnswers = Partial<Record<NorthKey, string>>;

/** Trim each answer, drop empty ones and unknown keys. */
export function cleanAnswers(v: unknown): NorthAnswers {
  const out: NorthAnswers = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const p of NORTH_PROMPTS) {
    const a = (v as Record<string, unknown>)[p.key];
    if (typeof a === "string" && a.trim()) out[p.key] = a.replace(/\s+/g, " ").trim().slice(0, NORTH_ANSWER_MAX);
  }
  return out;
}

const noDash = (s: string) => s.replace(/\s*[—–]\s*/g, ", ");

function firstSentence(s: string, max = 140): string {
  const one = s.split(/(?<=[.!?])\s+/)[0] ?? s;
  const t = one.length > max ? one.slice(0, max - 3).trimEnd() + "..." : one;
  return t.replace(/[.!?]+$/, "");
}

/** Without a model: his own words, one statement per answer. He edits them. */
export function plainStars(a: NorthAnswers): string[] {
  const out: string[] = [];
  if (a.lcs) out.push(`LCS in 12 months: ${firstSentence(a.lcs)}.`);
  if (a.cafecito) out.push(`Cafecito in 12 months: ${firstSentence(a.cafecito)}.`);
  if (a.joy) out.push(`Joy and revenue in 12 months: ${firstSentence(a.joy)}.`);
  if (a.stop) out.push(`Feel less of this: ${firstSentence(a.stop)}.`);
  return out.map(noDash).slice(0, NORTH_MAX);
}

/** Statements to save: 1 to 5 strings, each 3 to 200 characters. Returns null if the list is not valid. */
export function cleanStars(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.filter((s): s is string => typeof s === "string").map((s) => noDash(s.replace(/\s+/g, " ").trim())).filter(Boolean);
  if (out.length !== v.length || out.length < NORTH_MIN || out.length > NORTH_MAX) return null;
  if (out.some((s) => s.length < 3 || s.length > NORTH_STAR_MAX)) return null;
  if (new Set(out.map((s) => s.toLowerCase())).size !== out.length) return null;
  return out;
}

export const NORTH_JOB = `Job: First Uncover chapter 6, "What success looks like". Evan answered up to four prompts: a 12-month win at LCS, at Cafecito, in joy and revenue, and what he wants to stop feeling.
Turn his answers into 3 to 5 north star statements he can keep for a year.
Rules for each statement:
- One sentence, 20 words or less, Simplified Technical English, American spelling, no em dashes.
- Keep his own words and numbers where you can. Do not add goals he did not say.
- Make "what I want to stop feeling" a positive statement of the opposite state, for example "Finish the workday calm, not wired."
- Concrete and checkable in 12 months where his answer allows it.
- No investment advice. Never diagnose. Never mention medication.
If an answer mentions self-harm, suicide or harm to others, return {"crisis": true, "stars": []}.
Reply with JSON only: {"crisis": false, "stars": ["...", "..."]}`;

/** Parse the model reply. "crisis" when the model flagged it; null when the reply is not usable. */
export function parseNorthReply(text: string): string[] | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: unknown;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const o = j as { crisis?: unknown; stars?: unknown };
  if (o.crisis === true) return "crisis";
  if (!Array.isArray(o.stars)) return null;
  const stars = o.stars.filter((s): s is string => typeof s === "string").map((s) => noDash(s.trim())).filter((s) => s.length >= 3 && s.length <= NORTH_STAR_MAX);
  const unique = [...new Map(stars.map((s) => [s.toLowerCase(), s])).values()];
  return unique.length >= 3 ? unique.slice(0, NORTH_MAX) : null;
}
