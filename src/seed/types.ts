export type Domain = "LCS" | "Cafecito" | "Joy+Revenue" | "Personal" | "Self";
export type Confidence = "stated" | "observed" | "inferred" | "unknown";
export type BeliefSubject = "self" | "thread" | "pattern" | "preference" | "context";

export interface ThreadSeed {
  slug: string;
  name: string;
  domain: Domain;
  lastNotedAt: string;
  description: string;
  lastHeard: string;
  nextStep: string;
}

export interface BeliefSeed {
  subject: BeliefSubject;
  statement: string;
  confidence: Confidence;
  group: "Work" | "Ventures" | "Patterns" | "Preferences" | null;
  evidence: string[];
  /** Interviewer priority for unknown beliefs. Higher is asked first. */
  valueScore?: number;
}

export interface ToolSeed {
  name: string;
  location: string | null;
  purpose: string;
  decision: "absorb" | "separate" | "retire";
  migrationStatus: "not_started" | "located" | "planned" | "blocked";
}

export interface RepoMapSeed {
  threadSlug: string;
  repos: string[];
  confidence: "high" | "likely" | "guess";
}
