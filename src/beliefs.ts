// Belief confidence rules (MASTER_PROMPT.md section 6.1). Pure functions; DB access lives in callers.
import type { BeliefSubject, Confidence } from "./seed/types";

export type BeliefStatus = "unconfirmed" | "confirmed" | "corrected" | "rejected";
export type CardAnswer = "yes" | "not_quite" | "no";

export interface Belief {
  id?: number;
  subject: BeliefSubject;
  statement: string;
  confidence: Confidence;
  evidence: string[];
  status: BeliefStatus;
  value_score?: number;
  last_confirmed_at?: string | null;
  /** When the belief was rejected. Used to detect new evidence. */
  rejected_at?: string | null;
  /** Timestamp of the newest evidence item, if known. */
  latest_evidence_at?: string | null;
}

/** A belief the coach may treat as fact. Inferred and unknown never count until confirmed. */
export function isFact(b: Belief): boolean {
  if (b.status === "rejected") return false;
  if (b.status === "confirmed" || b.status === "corrected") return true;
  return b.confidence === "stated" || b.confidence === "observed";
}

/** How a belief is shown to Evan. Inferred beliefs are always phrased as a guess. */
export function presentBelief(b: Belief): string {
  if (b.confidence === "inferred" && b.status !== "confirmed" && b.status !== "corrected") {
    return `I think: ${b.statement}`;
  }
  return b.statement;
}

/**
 * Apply a card answer ("Yes", "Not quite", "No"). "Not quite" needs Evan's correction,
 * which becomes the new statement with confidence "stated" (Evan said it).
 */
export function applyAnswer(b: Belief, answer: CardAnswer, nowIso: string, correction?: string): Belief {
  switch (answer) {
    case "yes":
      return { ...b, status: "confirmed", last_confirmed_at: nowIso };
    case "not_quite": {
      const text = correction?.trim();
      if (!text) throw new Error("A 'not quite' answer needs a correction.");
      return {
        ...b,
        statement: text,
        confidence: "stated",
        status: "corrected",
        evidence: [...b.evidence, `corrected by Evan ${nowIso}`],
        last_confirmed_at: nowIso,
      };
    }
    case "no":
      return { ...b, status: "rejected", rejected_at: nowIso };
  }
}

/** A rejected belief is never raised again unless new evidence appears after the rejection. */
export function canRaise(b: Belief): boolean {
  if (b.status !== "rejected") return true;
  if (!b.latest_evidence_at || !b.rejected_at) return false;
  return b.latest_evidence_at > b.rejected_at;
}

/** The adaptive interviewer asks the open unknown with the highest value first. */
export function nextUnknown(beliefs: Belief[]): Belief | undefined {
  return beliefs
    .filter((b) => b.confidence === "unknown" && b.status === "unconfirmed" && canRaise(b))
    .sort((a, z) => (z.value_score ?? 0) - (a.value_score ?? 0))[0];
}
