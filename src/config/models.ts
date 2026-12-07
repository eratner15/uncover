// Model routing and pricing. The one place model IDs live (MASTER_PROMPT.md section 5).
// Verified 2026-12-05 against platform.claude.com:
//   - docs/en/about-claude/pricing
//   - docs/en/build-with-claude/effort  (field: output_config.effort; values low|medium|high|xhigh|max)
//   - docs/en/models/opus-5-5/overview  (adaptive thinking is always on for Opus 5.5)
// "Extended thinking" in the spec maps to adaptive thinking plus a high effort level.

export type ModelId = "claude-haiku-5-5" | "claude-sonnet-5-5" | "claude-opus-5-5";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type Job =
  // Haiku, low
  | "transcript_parse"
  | "classify"
  | "ingest_summary"
  | "repo_match"
  // Sonnet, medium
  | "daily_flow"
  | "transition_coach"
  | "quick_reframe"
  | "coach_chat"
  // Opus, high
  | "onboarding_interviewer"
  | "hypothesis_engine"
  | "weekly_review"
  | "playbook"
  | "merge_suggest"
  | "paths"
  // Opus, max
  | "map_synthesis"
  | "monthly_retro"
  | "chain_analysis"
  | "repair_draft"
  | "check_facts";

export interface Route {
  model: ModelId;
  effort: Effort;
  maxTokens: number;
}

export const ROUTES: Record<Job, Route> = {
  transcript_parse: { model: "claude-haiku-5-5", effort: "low", maxTokens: 2048 },
  classify: { model: "claude-haiku-5-5", effort: "low", maxTokens: 1024 },
  ingest_summary: { model: "claude-haiku-5-5", effort: "low", maxTokens: 2048 },
  repo_match: { model: "claude-haiku-5-5", effort: "low", maxTokens: 2048 },
  daily_flow: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 2048 },
  transition_coach: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 1024 },
  repair_draft: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 1024 },
  chain_analysis: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 2048 },
  check_facts: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 1024 },
  quick_reframe: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 2048 },
  coach_chat: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 1024 },
  onboarding_interviewer: { model: "claude-opus-5-5", effort: "high", maxTokens: 8192 },
  hypothesis_engine: { model: "claude-opus-5-5", effort: "high", maxTokens: 8192 },
  weekly_review: { model: "claude-opus-5-5", effort: "high", maxTokens: 16384 },
  playbook: { model: "claude-opus-5-5", effort: "high", maxTokens: 8192 },
  merge_suggest: { model: "claude-opus-5-5", effort: "high", maxTokens: 8192 },
  paths: { model: "claude-opus-5-5", effort: "high", maxTokens: 8192 },
  map_synthesis: { model: "claude-opus-5-5", effort: "max", maxTokens: 32000 },
  monthly_retro: { model: "claude-opus-5-5", effort: "max", maxTokens: 32000 },
};

/** Coaching jobs speak to Evan, so they always get the coach system prompt with the safety rules. */
export const COACHING_JOBS: ReadonlySet<Job> = new Set<Job>([
  "daily_flow",
  "transition_coach",
  "quick_reframe",
  "chain_analysis",
  "repair_draft",
  "check_facts",
  "coach_chat",
  "onboarding_interviewer",
  "weekly_review",
  "merge_suggest",
  "paths",
  "map_synthesis",
  "monthly_retro",
]);

/** USD per million tokens. Cache write prices are for the 5-minute TTL. */
export interface Price {
  input: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

interface PriceTable {
  base: Price;
  /** Haiku 5.5 has a higher tier when the full prompt (incl. cache reads and writes) exceeds this. */
  longPrompt?: { thresholdTokens: number; price: Price };
}

export const PRICING: Record<ModelId, PriceTable> = {
  "claude-opus-5-5": { base: { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 } },
  "claude-sonnet-5-5": { base: { input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 } },
  "claude-haiku-5-5": {
    base: { input: 0.1, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, output: 0.5 },
    longPrompt: { thresholdTokens: 100_000, price: { input: 0.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 } },
  },
};

/** Message Batches API: 50% off input and output. */
export const BATCH_DISCOUNT = 0.5;

export const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";
