// Crisis check for free text Evan types or says outside a coaching call (MASTER_PROMPT.md section 3, rule 3).
// Coaching calls carry the crisis protocol in the coach system prompt. This check covers text that would
// otherwise go straight to storage, for example "Tell me anything" on Home.
// When it matches: do not store the text, show care and 988, log only "crisis protocol triggered".
// It is deliberately broad. A false match costs one extra card; a miss costs much more.
import { writeRunLog } from "./runlog";
import type { Env } from "./env";

const PATTERNS: RegExp[] = [
  /\bsuicid/i,
  /\bkill(ing)?\s+(my\s*self|myself)\b/i,
  /\bend(ing)?\s+(my|it)\s+(life|all)\b/i,
  /\bend\s+it\s+all\b/i,
  /\b(self[-\s]?harm|hurt(ing)?\s+myself|cut(ting)?\s+myself)\b/i,
  /\b(want|wanna|wish)\s+(to\s+)?(be\s+)?(die|dead)\b/i,
  /\bwish\s+i\s+(was|were)\s+dead\b/i,
  /\bbetter\s+off\s+(dead|without\s+me)\b/i,
  /\bno\s+reason\s+to\s+(live|go\s+on)\b/i,
  /\b(don'?t|do\s+not)\s+want\s+to\s+(live|be\s+alive|be\s+here\s+anymore|wake\s+up)\b/i,
  /\b(kill|hurt|harm)\s+(him|her|them|someone|somebody|people|my\s+(wife|husband|kids?|son|daughter|boss|partner))\b/i,
];

export function suggestsCrisis(text: string): boolean {
  return PATTERNS.some((p) => p.test(text));
}

/** What the screen shows. Plain words, care first, 988, a trusted person. No coaching. */
export const CRISIS_MESSAGE = {
  title: "I am glad you told me.",
  body: "I am stopping the coaching here. You matter more than any task. If you are thinking about hurting yourself or someone else, call or text 988 now (Suicide and Crisis Lifeline, US). It is free and open all day and night. Please also reach out to someone you trust and tell them how you feel.",
  call: "tel:988",
  text: "sms:988",
} as const;

/** Log only the fact. Never the text. */
export async function logCrisis(env: Env): Promise<void> {
  const at = new Date().toISOString();
  await writeRunLog(env.DB, { job: "crisis_protocol", status: "ok", error: null,startedAt: at, finishedAt: at });
}
