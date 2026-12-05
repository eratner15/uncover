// Crisis words check (MASTER_PROMPT.md section 3, rule 3). Pure, shared by the Worker and the web app,
// so the phone can show care and 988 at once, even offline. See src/crisis.ts for the server side.
// It is deliberately broad. A false match costs one extra card; a miss costs much more.

export const PATTERNS: RegExp[] = [
  /\bsuicid/i,
  /\bkill(ing)?\s+(my\s*self|myself)\b/i,
  /\bend(ing)?\s+(my|it)\s+(life|all)\b/i,
  /\bend\s+it\s+all\b/i,
  /\b(self[-\s]?harm|hurt(ing)?\s+myself|cut(ting)?\s+myself)\b/i,
  /\b(want|wanted|wanna|wish|going)\s+(to\s+)?(be\s+)?(die|dead)\b/i,
  /\b(kill|hurt|harm|cut|end)\s+(myself|my\s*self|my\s+life)\b/i,
  /\bno\s+(reason|point)\s+(to|in)\s+(live|living|going\s+on)\b/i,
  /\bwish\s+i\s+(was|were)\s+dead\b/i,
  /\bbetter\s+off\s+(dead|without\s+me)\b/i,
  /\bno\s+reason\s+to\s+(live|go\s+on)\b/i,
  /\b(don'?t|do\s+not)\s+want\s+to\s+(live|be\s+alive|be\s+here|wake\s+up)\b/i,
  /\b(kill|hurt|harm|shoot|stab)\s+(him|her|them|someone|somebody|people|everyone)\b/i,
  /\b(kill|hurt|harm|shoot|stab)\s+my\s+(wife|husband|partner|kids?|son|daughter|boss|family|mom|mother|dad|father|brother|sister)\b/i,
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

