// Crisis check for free text Evan types or says outside a coaching call (MASTER_PROMPT.md section 3, rule 3).
// Coaching calls carry the crisis protocol in the coach system prompt. This check covers text that would
// otherwise go straight to storage, for example "Tell me anything" on Home.
// When it matches: do not store the text, show care and 988, log only "crisis protocol triggered".
import { writeRunLog } from "./runlog";
import type { Env } from "./env";
import { CRISIS_MESSAGE, suggestsCrisis } from "./shared/crisis";

export { CRISIS_MESSAGE, suggestsCrisis };

/** Log only the fact. Never the text. */
export async function logCrisis(env: Env): Promise<void> {
  const at = new Date().toISOString();
  await writeRunLog(env.DB, { job: "crisis_protocol", status: "ok", error: null, startedAt: at, finishedAt: at });
}
