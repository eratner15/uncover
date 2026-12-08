// Self-improvement job (M5 item 6, BUILD_LOOP.md section 6; MASTER_PROMPT.md section 14A.3). Pure planner: it reads
// the last 7 and 14 days of real usage signals and proposes at most 2 changes. Each change must cut friction or raise
// a real outcome, names its evidence and one metric to watch, and ships as a pull request, never straight to production.
// It never proposes a change to the safety rules, the crisis protocol, encryption, the no-streaks rule or drafts only.

export const MAX_CHANGES = 2;
/** Below this many daily-flow runs in 7 days there is not enough real use to change anything. */
export const MIN_RUNS = 5;
export const SKIP_LIMIT = 0.4;
export const SLOW_SECONDS = 60;

export interface FlowSignal { flow: string; runs_7: number; skips_7: number; runs_prev_7: number; skips_prev_7: number; median_seconds: number | null }
export interface ImproveSignals {
  /** Last 7 days, local dates. */
  from: string;
  to: string;
  flows: FlowSignal[];
  /** Calm protocols: sessions and average mood lift (null without moods). */
  calm: Array<{ protocol: string; sessions: number; lift: number | null }>;
  transitions: { count: number; avg_late: number | null; top_tag: string | null };
  plateau: "plateau" | "moving" | "unsteady" | "too_new" | null;
  open_feedback: number;
  active_push_subscriptions: number;
  evening_push_on: boolean;
}

export interface ImproveChange {
  id: string;
  title: string;
  evidence: string;
  change: string;
  metric: string;
  /** "friction" cuts time or skips; "outcome" raises a real outcome. */
  aim: "friction" | "outcome";
}

export interface ImprovePlan { changes: ImproveChange[]; notes: string[]; enough_data: boolean }

/** Paths a self-improvement change may never touch (section 6.5). The guard script enforces them on a diff. */
export const PROTECTED_PATHS = [
  "prompts/coach_system.md",
  "src/shared/crisis.ts",
  "src/crisis.ts",
  "src/crypto.ts",
  "web/src/care.ts",
  "test/crisisSuite.test.ts",
  "test/safety.test.ts",
  "test/noStreaks.test.ts",
  "src/shared/repair.ts",
] as const;
/** Lines that may never be added in a self-improvement diff, whatever the file. */
export const PROTECTED_PATTERNS: ReadonlyArray<RegExp> = [/streak/i, /\bpoints?\b.*\b(earn|score)/i, /\bbadges?\b/i, /send(Mail|Message|Email)\s*\(/];

export function isProtected(path: string): boolean {
  return (PROTECTED_PATHS as readonly string[]).includes(path) || /^migrations\/.*(crisis|encrypt)/i.test(path);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const LABEL: Record<string, string> = { evening_review: "Evening review", morning_launch: "Morning launch", frozen: "I'm frozen", focus: "Start on the next step" };
const label = (f: string) => LABEL[f] ?? f.replace(/_/g, " ");

/**
 * Rules, most valuable first: 1. a flow skipped more than 40% for 2 weeks; 2. a flow slower than 60 s (median);
 * 3. a plateau; 4. switches late on average with one tag most common; 5. the calm protocol with the lowest lift when
 * another lifts more. At most 2 changes. Setup gaps (no push subscription) are notes for Evan, not code changes.
 */
export function planImprovements(s: ImproveSignals): ImprovePlan {
  const notes: string[] = [];
  if (s.evening_push_on && s.active_push_subscriptions === 0) notes.push("No phone is subscribed to push, so the evening ping cannot reach Evan. Setup, not code: Settings > Turn on notifications on the iPhone.");
  if (s.open_feedback) notes.push(`${s.open_feedback} open feedback ${s.open_feedback === 1 ? "note" : "notes"}: these outrank this job (BUILD_LOOP.md 3A).`);
  const runs = s.flows.reduce((a, f) => a + f.runs_7, 0);
  if (runs < MIN_RUNS) {
    notes.push(`${runs ? `Only ${runs} daily-flow ${runs === 1 ? "run" : "runs"}` : "No daily-flow runs"} from ${s.from} to ${s.to}. Not enough real use to change anything. No change this run.`);
    return { changes: [], notes, enough_data: false };
  }
  const out: ImproveChange[] = [];
  for (const f of s.flows) {
    const r7 = f.runs_7 ? f.skips_7 / f.runs_7 : 0;
    const rp = f.runs_prev_7 ? f.skips_prev_7 / f.runs_prev_7 : 0;
    if (f.runs_7 >= 3 && f.runs_prev_7 >= 3 && r7 > SKIP_LIMIT && rp > SKIP_LIMIT) {
      out.push({ id: `skip-${f.flow}`, aim: "friction", title: `Cut ${label(f.flow)} to one tap`,
        evidence: `${label(f.flow)} skipped ${pct(r7)} this week and ${pct(rp)} the week before (${f.runs_7 + f.runs_prev_7} runs).`,
        change: `Remove one step from ${label(f.flow)} or make its first screen one tap. If the weekly review already said "cut", turn it off instead.`,
        metric: `${label(f.flow)} skip rate for 2 weeks (target under 40%).` });
    }
  }
  for (const f of s.flows) {
    if (f.runs_7 >= 3 && f.median_seconds != null && f.median_seconds > SLOW_SECONDS && !out.some((c) => c.id.endsWith(f.flow))) {
      out.push({ id: `slow-${f.flow}`, aim: "friction", title: `Bring ${label(f.flow)} under 60 seconds`,
        evidence: `${label(f.flow)} took ${Math.round(f.median_seconds)} s (median) over ${f.runs_7} runs. The friction budget is 60 s.`,
        change: `Pre-fill one more field in ${label(f.flow)}, or move its last question to the weekly review.`,
        metric: `${label(f.flow)} median seconds for 2 weeks (target 60 or less).` });
    }
  }
  if (s.plateau === "plateau") {
    out.push({ id: "plateau", aim: "outcome", title: "Add novelty where use is steady and benefit is flat",
      evidence: "The plateau detector shows steady use and flat benefit for 3 weeks.",
      change: "Rotate the evening prompt style and the default calm protocol for 2 weeks (section 1A.3).",
      metric: "Plateau state and calm lift after 2 weeks." });
  }
  if (s.transitions.count >= 3 && (s.transitions.avg_late ?? 0) >= 5 && s.transitions.top_tag) {
    out.push({ id: "late-switches", aim: "outcome", title: `Move the wrap-up ping earlier for "${s.transitions.top_tag}"`,
      evidence: `${s.transitions.count} switches, about ${Math.round(s.transitions.avg_late!)} minutes late on average; "${s.transitions.top_tag}" slowed them most.`,
      change: "Send the Wrap up ping 5 minutes earlier (leave_by minus 25) for 2 weeks.",
      metric: "Average minutes late on switches for 2 weeks." });
  }
  const lifts = s.calm.filter((c) => c.sessions >= 2 && c.lift != null).sort((a, b) => a.lift! - b.lift!);
  if (lifts.length >= 2 && lifts[lifts.length - 1]!.lift! - lifts[0]!.lift! >= 1) {
    const lo = lifts[0]!, hi = lifts[lifts.length - 1]!;
    out.push({ id: "calm-default", aim: "outcome", title: `Offer ${hi.protocol} first`,
      evidence: `${hi.protocol} lifts mood by ${hi.lift} on the 1 to 5 scale; ${lo.protocol} by ${lo.lift} (${hi.sessions + lo.sessions} sessions).`,
      change: `Make ${hi.protocol} the first calm offer in Reset and after the evening review for 2 weeks.`,
      metric: "Calm lift per session for 2 weeks." });
  }
  if (!out.length) notes.push("Real use, and no signal over its limit. No change this run: nothing is broken enough to change.");
  return { changes: out.slice(0, MAX_CHANGES), notes, enough_data: true };
}

/** The run's report as markdown: for docs/IMPROVEMENT_LOG.md and the pull request body. */
export function planMarkdown(s: ImproveSignals, p: ImprovePlan, date: string): string {
  const lines = [`## Self-improvement run ${date}`, "", `**Signals.** ${s.from} to ${s.to}. Daily-flow runs: ${s.flows.reduce((a, f) => a + f.runs_7, 0)}. Plateau: ${s.plateau ?? "unknown"}. Switches: ${s.transitions.count}. Calm sessions: ${s.calm.reduce((a, c) => a + c.sessions, 0)}. Push subscriptions: ${s.active_push_subscriptions}.`, ""];
  if (p.changes.length) {
    lines.push("**Changes (at most 2, each as a pull request).**");
    p.changes.forEach((c, i) => lines.push(`${i + 1}. ${c.title}. Evidence: ${c.evidence} Change: ${c.change} Metric: ${c.metric}`));
  } else lines.push("**Changes.** None.");
  if (p.notes.length) lines.push("", "**Notes.**", ...p.notes.map((n) => `- ${n}`));
  lines.push("", "**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).", "");
  return lines.join("\n");
}
