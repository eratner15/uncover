// Decision Stack inside weekly review triage (M3 item 6, MASTER_PROMPT.md section 4: "Use it inside thread triage
// when a finish, shrink, park or kill call is hard"). Five layers, one per screen: STAKES, SIGNAL, VALUES, OPTIONS, COMMIT.
// The original Decision Stack Worker code was not found (STATUS.md migration plans), so this is a rebuild of the
// 5 layers from the spec. Pure rules shared by the Worker, the web bundle and tests.
import type { Decision } from "./review";

export interface Layer { key: "stakes" | "signal" | "values"; name: string; q: string; opts: Array<[string, string]> }

export const LAYERS: Layer[] = [
  { key: "stakes", name: "Stakes", q: "What is at stake if this call is wrong?", opts: [
    ["low", "Little. Easy to undo."],
    ["some", "Some time or money."],
    ["high", "A lot. Hard to undo."],
  ] },
  { key: "signal", name: "Signal", q: "What does the evidence say?", opts: [
    ["moving", "It moved in the last month."],
    ["asked", "Someone asked for it or would pay."],
    ["unused", "It works, but nobody uses it yet."],
    ["hunch", "Only my hunch so far."],
  ] },
  { key: "values", name: "Values", q: "Which reason is real for this one?", opts: [
    ["revenue", "Revenue"],
    ["lcs", "It moves LCS forward"],
    ["learning", "I learn from it"],
    ["fun", "It is fun"],
    ["owed", "I owe it to someone"],
    ["proof", "It proves a bigger idea"],
  ] },
];

export type Stakes = "low" | "some" | "high";
export type Signal = "moving" | "asked" | "unused" | "hunch";
export type Value = "revenue" | "lcs" | "learning" | "fun" | "owed" | "proof";
export interface StackAnswers { stakes: Stakes; signal: Signal; values: Value }

export const OPTION_COST: Record<Decision, string> = {
  finish: "Costs the hours to do the last step this week.",
  shrink: "Costs part of the plan. You keep going with a smaller done.",
  park: "Costs nothing now. It comes back on a review date.",
  kill: "Costs the idea. You keep the lesson and get the time back.",
};

export function validAnswers(v: Record<string, unknown>): StackAnswers | null {
  const ok = (k: Layer["key"]) => LAYERS.find((l) => l.key === k)!.opts.some(([o]) => o === v[k]);
  return ok("stakes") && ok("signal") && ok("values") ? { stakes: v.stakes as Stakes, signal: v.signal as Signal, values: v.values as Value } : null;
}

/**
 * The option the stack points to. A guess shown as "I think", never applied by itself.
 * Evidence first: real movement or demand says keep going; a hunch with low stakes says let it go.
 */
export function suggestDecision(a: StackAnswers): { decision: Decision; why: string } {
  if (a.signal === "moving") return { decision: "finish", why: "it is moving. Finish while the momentum is there" };
  if (a.signal === "asked") return a.stakes === "high"
    ? { decision: "shrink", why: "someone wants it, and the stakes are high. Ship a smaller version to them first" }
    : { decision: "finish", why: "someone wants it. That is the strongest signal you can get" };
  if (a.signal === "unused") return { decision: "shrink", why: "it works but nobody uses it. Shrink to the one step that puts it in front of a user" };
  if (a.values === "owed") return { decision: "shrink", why: "you owe it to someone. Shrink it to what you promised and close it" };
  if (a.values === "fun" || a.values === "learning") return { decision: "park", why: "it is for fun or learning, with only a hunch. Park it for a free week" };
  if (a.stakes === "low") return { decision: "kill", why: "only a hunch and little at stake. Let it go and keep the lesson" };
  return { decision: "park", why: "only a hunch, but a lot at stake. Park it and look again with fresh evidence" };
}

export const PARK_DAYS = 30;

/** The decision log line. */
export function decisionSummary(a: StackAnswers, d: Decision, commit: string | null): string {
  const label = (k: Layer["key"], v: string) => LAYERS.find((l) => l.key === k)!.opts.find(([o]) => o === v)?.[1] ?? v;
  const parts = [`Decision Stack: ${d}.`, `Stakes: ${label("stakes", a.stakes)}`, `Signal: ${label("signal", a.signal)}`, `Value: ${label("values", a.values)}.`];
  if (commit) parts.push(d === "kill" ? `Lesson: ${commit}` : `Commit: ${commit}`);
  return parts.join(" ").slice(0, 600);
}
