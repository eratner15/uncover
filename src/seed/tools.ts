// Seed tools registry. Source: MASTER_PROMPT.md section 4 and docs/repo-inventory.md.
import type { ToolSeed } from "./types";

export const SEED_TOOLS: ToolSeed[] = [
  { name: "Alfredo", location: null, purpose: "Telegram bot that drove the nightly recap. Evan retired it on 2026-12-05. Uncover uses web push for pings.", decision: "retire", migrationStatus: "planned" },
  { name: "Stillpoint", location: "github.com/eratner15/stillpoint (stillpoint-site is archived); likely cafecito-ai.com/yolo/stillpoint", purpose: "Calm protocols: breathwork, grounding, reframe cards, reflection log, golf flows. Absorb protocols and the breathing circle; golf stays in Stillpoint.", decision: "absorb", migrationStatus: "planned" },
  { name: "Decision Stack", location: "Cloudflare Worker decision-stack (code repo not found)", purpose: "5-layer decision tool (STAKES, SIGNAL, VALUES, OPTIONS, COMMIT) with a decision log. Use in thread triage.", decision: "absorb", migrationStatus: "not_started" },
  { name: "Idea Lab", location: "ideate.cafecito-ai.com (Cloudflare Worker ideate-cafecito; code repo not found)", purpose: "Founder ideation and scoring. Scoring step of the novelty gate.", decision: "absorb", migrationStatus: "located" },
  { name: "Finishing system", location: null, purpose: "Earlier plan to fix follow-through. Uncover is this system.", decision: "absorb", migrationStatus: "located" },
  { name: "SIX", location: "github.com/eratner15/simple-six (Worker simple-six-tracker, six.cafecito-ai.com)", purpose: "Workout app, not a personal OS. Keep separate. Port its web push, offline outbox, service worker and SVG charts in Phase 4.", decision: "separate", migrationStatus: "planned" },
  { name: "Nightly orchestrator", location: "github.com/eratner15/nightly-orchestrator", purpose: "Overnight automation on a WSL2 PC. Not usable as is for section 14A. Reuse its goal files, critic pass and fail-closed budget gate.", decision: "separate", migrationStatus: "planned" },
];
