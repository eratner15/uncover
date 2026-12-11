// llm.ts: one door to the Claude API.
//  - Routes each job to a model and effort level (src/config/models.ts).
//  - Caches the system prompt (and any extra cacheable context) with prompt caching.
//  - Adds the coach system prompt, with the safety rules, to every coaching job.
//  - Logs tokens and cost to run_log for every call, success or failure.
//  - Stops at 80% of the monthly budget (MASTER_PROMPT.md section 14A.4). Outside local dev a missing or
//    bad MONTHLY_BUDGET_USD stops every call (fail closed). Whisper cost rows count toward the same total.

import {
  ANTHROPIC_API_URL,
  ANTHROPIC_VERSION,
  BATCH_DISCOUNT,
  COACHING_JOBS,
  PRICING,
  ROUTES,
  type Job,
  type ModelId,
  type Price,
} from "./config/models";
import { COACH_RULES } from "./prompts";
import { monthToDateCost, writeRunLog } from "./runlog";
import type { Env } from "./env";

export const BUDGET_STOP_FRACTION = 0.8;

/** No em dashes in any model output (master prompt v1 rule 8). " a — b " and "a—b" become "a, b". JSON stays valid. */
export function noEmDash(text: string): string {
  return text.replace(/\s*\u2014\s*/g, ", ");
}

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}

export interface Message {
  role: "user" | "assistant";
  content: string | Array<Record<string, unknown>>;
}

export interface CallOptions {
  job: Job;
  messages: Message[];
  /** Job-specific instructions. Cached. */
  system?: string;
  /** Large stable context (playbook, belief store, context pack). Cached as its own block. */
  cachedContext?: string;
  maxTokens?: number;
  /** Override for tests. */
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export interface CallResult {
  text: string;
  model: ModelId;
  usage: Usage;
  costUsd: number;
  raw: unknown;
}

export class BudgetExceededError extends Error {
  constructor(public spent: number, public cap: number) {
    super(`Monthly budget stop: spent $${spent.toFixed(2)} of $${cap.toFixed(2)} cap (stop at ${BUDGET_STOP_FRACTION * 100}%).`);
    this.name = "BudgetExceededError";
  }
}

/**
 * No usable MONTHLY_BUDGET_USD outside local dev. The budget stop fails closed: without a cap there is
 * no 80% stop, so no paid call goes out. A subclass of BudgetExceededError, so every caller shows the
 * same plain fallback it shows when the budget is used up.
 */
export class BudgetNotSetError extends BudgetExceededError {
  constructor(public environment: string) {
    super(0, 0);
    this.message = `Monthly budget stop: MONTHLY_BUDGET_USD is not set to a positive number (ENVIRONMENT="${environment}"). Claude calls are off until it is set.`;
    this.name = "BudgetNotSetError";
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Cost in USD for one response's usage. */
export function costFor(model: ModelId, usage: Usage, opts: { batch?: boolean } = {}): number {
  const table = PRICING[model];
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cw1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const cwTotal = usage.cache_creation_input_tokens ?? 0;
  const cw5m = usage.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, cwTotal - cw1h);
  const promptTokens = input + cacheRead + cw5m + cw1h;

  let price: Price = table.base;
  if (table.longPrompt && promptTokens > table.longPrompt.thresholdTokens) price = table.longPrompt.price;

  const m = 1_000_000;
  const discount = opts.batch ? BATCH_DISCOUNT : 1;
  // The batch discount applies to input and output. Cache prices are kept at list price (conservative).
  return (
    (input * price.input * discount) / m +
    (output * price.output * discount) / m +
    (cw5m * price.cacheWrite5m) / m +
    (cw1h * price.cacheWrite1h) / m +
    (cacheRead * price.cacheRead) / m
  );
}

/** Build the system blocks. Coaching jobs always start with the coach prompt and its safety rules. */
export function buildSystem(job: Job, system?: string, cachedContext?: string): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  if (COACHING_JOBS.has(job)) blocks.push({ type: "text", text: COACH_RULES });
  if (system) blocks.push({ type: "text", text: system });
  if (cachedContext) blocks.push({ type: "text", text: cachedContext });
  // One cache breakpoint on the last system block caches the whole stable prefix.
  const last = blocks[blocks.length - 1];
  if (last) last.cache_control = { type: "ephemeral" };
  return blocks;
}

export function budgetCap(env: Env): number | null {
  const raw = env.MONTHLY_BUDGET_USD;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function callClaude(env: Env, opts: CallOptions): Promise<CallResult> {
  const route = ROUTES[opts.job];
  const now = opts.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const base = { job: opts.job, model: route.model, effort: route.effort, startedAt };

  if (!env.ANTHROPIC_API_KEY) {
    await writeRunLog(env.DB, { ...base, status: "skipped_config", error: "ANTHROPIC_API_KEY is not set" });
    throw new ConfigError("ANTHROPIC_API_KEY is not set");
  }

  const cap = budgetCap(env);
  if (cap === null && env.ENVIRONMENT !== "local") {
    // Fail closed: only local dev may run without a cap.
    const err = new BudgetNotSetError(env.ENVIRONMENT ?? "");
    await writeRunLog(env.DB, { ...base, status: "skipped_budget", error: err.message });
    throw err;
  }
  if (cap !== null) {
    const spent = await monthToDateCost(env.DB, now());
    if (spent >= cap * BUDGET_STOP_FRACTION) {
      await writeRunLog(env.DB, { ...base, status: "skipped_budget", error: `spent ${spent.toFixed(4)} of cap ${cap}` });
      throw new BudgetExceededError(spent, cap);
    }
  }

  const body = {
    model: route.model,
    max_tokens: opts.maxTokens ?? route.maxTokens,
    system: buildSystem(opts.job, opts.system, opts.cachedContext),
    messages: opts.messages,
    output_config: { effort: route.effort },
  };

  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    await writeRunLog(env.DB, { ...base, status: "error", error: `network: ${String(err)}` });
    throw err;
  }

  const json = (await res.json().catch(() => ({}))) as {
    content?: Array<{ type: string; text?: string }>;
    usage?: Usage;
    error?: { message?: string };
  };

  const usage: Usage = json.usage ?? {};
  const costUsd = costFor(route.model, usage);
  const tokenFields = {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    costUsd,
  };

  if (!res.ok) {
    const msg = `HTTP ${res.status}: ${json.error?.message ?? "unknown error"}`;
    await writeRunLog(env.DB, { ...base, ...tokenFields, status: "error", error: msg, finishedAt: now().toISOString() });
    throw new Error(msg);
  }

  const text = noEmDash((json.content ?? [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join(""));

  await writeRunLog(env.DB, { ...base, ...tokenFields, status: "ok", finishedAt: now().toISOString() });
  return { text, model: route.model, usage, costUsd, raw: json };
}
