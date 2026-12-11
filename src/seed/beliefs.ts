// Seed beliefs. Source: MASTER_PROMPT.md section 2 (stated / think we know) and gaps the
// First Uncover interviewer must fill (unknown). "Think we know" maps to "inferred":
// the app shows these as "I think..." cards and never treats them as fact until confirmed.
import type { BeliefSeed } from "./types";

const SPEC = "MASTER_PROMPT.md section 2";

export const SEED_BELIEFS: BeliefSeed[] = [
  // Stated: Work
  { subject: "self", group: "Work", confidence: "stated", evidence: [SPEC], statement: "Evan is 41 and lives in Miami." },
  { subject: "self", group: "Work", confidence: "stated", evidence: [SPEC], statement: "Evan is President of Levin Capital Strategies (LCS), a registered investment adviser." },
  { subject: "self", group: "Ventures", confidence: "stated", evidence: [SPEC], statement: "Evan runs Cafecito AI, an AI product studio." },
  { subject: "self", group: "Work", confidence: "stated", evidence: [SPEC], statement: "Evan is an analyst and has an MBA." },
  { subject: "context", group: "Work", confidence: "stated", evidence: [SPEC], statement: "Time target: 60% LCS, 25% Cafecito, 15% joy and revenue." },
  { subject: "context", group: "Work", confidence: "stated", evidence: [SPEC], statement: "LCS priority order: Research, then Trading, then Marketing." },
  // Stated: Patterns (self-report, never a diagnosis)
  { subject: "self", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Evan self-reports ADHD, combined presentation." },
  { subject: "self", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Evan self-reports Rejection Sensitive Dysphoria (RSD)." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Time blindness is one of the strongest patterns." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Transitions are stressful, mainly leaving the house and travel days." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Hyperfocus is one of the strongest patterns." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "\"Just one more thing\" delays exits and stops." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: [SPEC], statement: "Many new projects start, and follow-through is weak." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: ["MASTER_PROMPT.md section 1"], statement: "Evan stopped using Alfredo because updates felt like too much friction." },
  { subject: "pattern", group: "Patterns", confidence: "stated", evidence: ["MASTER_PROMPT.md section 1A"], statement: "Long streaks kept Evan using apps after the benefit stopped." },
  // Stated: Preferences
  { subject: "preference", group: "Preferences", confidence: "stated", evidence: [SPEC], statement: "Write in Simplified Technical English with American spelling and no em dashes." },
  { subject: "preference", group: "Preferences", confidence: "stated", evidence: [SPEC], statement: "Use HTML for human-facing pages." },
  { subject: "preference", group: "Preferences", confidence: "stated", evidence: [SPEC], statement: "Push back plainly." },
  { subject: "preference", group: "Preferences", confidence: "stated", evidence: [SPEC], statement: "Host on Cloudflare only. Never Netlify." },
  // Think we know -> inferred
  { subject: "pattern", group: "Patterns", confidence: "inferred", evidence: [SPEC, "earlier reviews"], statement: "Evan builds strong V1 and V2 versions, then moves to a new idea before he ships and gets real usage." },
  { subject: "pattern", group: "Patterns", confidence: "inferred", evidence: [SPEC], statement: "Travel days and out-of-routine days drop follow-through." },
  // Unknown: gaps for the adaptive interviewer (section 7.2), highest value first
  { subject: "context", group: null, confidence: "unknown", evidence: [], valueScore: 0.95, statement: "Which threads deserve Evan's next hour (top 7 active)?" },
  { subject: "pattern", group: null, confidence: "unknown", evidence: [], valueScore: 0.9, statement: "At which stage do threads stall most: start, middle, finish, ship or sell?" },
  { subject: "context", group: null, confidence: "unknown", evidence: [], valueScore: 0.85, statement: "What does a win look like in 12 months at LCS, at Cafecito, and in joy and revenue?" },
  { subject: "self", group: null, confidence: "unknown", evidence: [], valueScore: 0.8, statement: "What would Evan want to stop feeling?" },
  { subject: "context", group: null, confidence: "unknown", evidence: [], valueScore: 0.75, statement: "What does a typical weekday look like (sleep, deep work, meetings, family, exercise)?" },
  { subject: "pattern", group: null, confidence: "unknown", evidence: [], valueScore: 0.7, statement: "Which transitions hurt most?" },
  { subject: "context", group: null, confidence: "unknown", evidence: [], valueScore: 0.65, statement: "What is the actual split of time across LCS, Cafecito and joy and revenue?" },
  { subject: "preference", group: null, confidence: "unknown", evidence: [], valueScore: 0.6, statement: "What times work best for the morning launch and the evening review?" },
  { subject: "preference", group: null, confidence: "unknown", evidence: [], valueScore: 0.55, statement: "Which ping channel does Evan want: Telegram, web push, or both?" },
  { subject: "context", group: null, confidence: "unknown", evidence: [], valueScore: 0.5, statement: "Which other self-improvement tools, apps or habit trackers has Evan started?" },
];
