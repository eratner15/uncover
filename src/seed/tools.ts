// Seed tools registry. Source: MASTER_PROMPT.md section 4 and docs/repo-inventory.md.
import type { ToolSeed } from "./types";

export const SEED_TOOLS: ToolSeed[] = [
  { name: "Alfredo", location: null, purpose: "Telegram bot for pings and check-ins. Rebuild as the Uncover Telegram front end.", decision: "absorb", migrationStatus: "blocked" },
  { name: "Stillpoint", location: "github.com/eratner15/stillpoint (stillpoint-site is archived); likely cafecito-ai.com/yolo/stillpoint", purpose: "Calm protocols: breathwork, grounding, reframe cards, 5 Whys, reflection log, golf flows.", decision: "absorb", migrationStatus: "located" },
  { name: "Decision Stack", location: null, purpose: "5-layer decision tool (STAKES, SIGNAL, VALUES, OPTIONS, COMMIT) with a decision log. Use in thread triage.", decision: "absorb", migrationStatus: "not_started" },
  { name: "Idea Lab", location: "ideate.cafecito-ai.com", purpose: "Founder ideation and scoring. Scoring step of the novelty gate.", decision: "absorb", migrationStatus: "located" },
  { name: "Finishing system", location: null, purpose: "Earlier plan to fix follow-through. Uncover is this system.", decision: "absorb", migrationStatus: "located" },
  { name: "SIX personal OS", location: "github.com/eratner15/simple-six", purpose: "Personal OS on Cloudflare. Review its data model and reuse parts that fit.", decision: "absorb", migrationStatus: "located" },
  { name: "Nightly orchestrator", location: "github.com/eratner15/nightly-orchestrator", purpose: "Overnight automation. Candidate to reuse for the nightly build loop (section 14A).", decision: "absorb", migrationStatus: "located" },
];
