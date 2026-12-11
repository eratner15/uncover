// Playbook v1 (M3 item 5). Rules Evan confirmed work for him. Pure helpers shared by the Worker, web and tests.
import { suggestsCrisis } from "./crisis";

export const CATEGORIES = ["Mornings", "Focus", "Transitions", "Evenings", "Calm", "Anger", "Threads", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];
export const RULE_MAX = 200;

export class RuleError extends Error {}

/** A rule as he keeps it: one plain line, no "I think", no em dashes, capped. */
export function cleanRule(v: unknown): string {
  if (typeof v !== "string") throw new RuleError("write the rule");
  let s = v.replace(/\s*[–—]\s*/g, ", ").replace(/\s+/g, " ").trim().replace(/^I think,?\s+/i, "");
  if (!s) throw new RuleError("write the rule");
  if (suggestsCrisis(s)) throw new RuleError("crisis");
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return s.length > RULE_MAX ? `${s.slice(0, RULE_MAX - 1).trimEnd()}…` : s;
}

export function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}

/** A first guess at the category from the words of an experiment or rule. He can change it. */
export function guessCategory(text: string): Category {
  const t = text.toLowerCase();
  if (/\b(wrap up|walk out|leave|leaving|switch|hard stop|transition|late|on time)\b/.test(t)) return "Transitions";
  if (/\b(morning|before noon|launch|wake)\b/.test(t)) return "Mornings";
  if (/\b(evening|night|bed|review)\b/.test(t)) return "Evenings";
  if (/\b(snap|snapped|angry|anger|yell|raise my voice|give me a second)\b/.test(t)) return "Anger";
  if (/\b(breath|breathe|sigh|calm|reset|walk)\b/.test(t)) return "Calm";
  if (/\b(thread|ship|finish|park|kill|idea|project)\b/.test(t)) return "Threads";
  if (/\b(focus|session|timer|deep work|block)\b/.test(t)) return "Focus";
  return "Other";
}

/** The rule a kept experiment suggests: its text without "I think", as an instruction. */
export function ruleFromExperiment(hypothesis: string): string {
  return cleanRule(hypothesis.replace(/^I think,?\s+/i, "").replace(/^(one change will help most|it helps|this helps):\s*/i, ""));
}

export interface PlaybookRule { id: number; category: string; rule: string; evidence_count: number; graduated: number; last_confirmed_at: string | null; graduated_at: string | null; source_experiment_id: number | null }

/** Live rules by category in a fixed order; graduated rules last within their category. */
export function grouped(rules: PlaybookRule[]): Array<{ category: string; rules: PlaybookRule[] }> {
  const order = (c: string) => { const i = (CATEGORIES as readonly string[]).indexOf(c); return i < 0 ? CATEGORIES.length : i; };
  const cats = [...new Set(rules.map((r) => r.category))].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  return cats.map((category) => ({
    category,
    rules: rules.filter((r) => r.category === category).sort((a, b) => a.graduated - b.graduated || b.evidence_count - a.evidence_count || a.id - b.id),
  }));
}
