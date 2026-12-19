// M11 item 1 (MASTER_PROMPT.md section 10.6.7): the weekly review as one HTML page.
// Pure: builds a self-contained page (inline styles, no script, no outside files) from the week's numbers, the coach's
// read and the decisions he made. Every string from the database is escaped. Outcome counts only: no streaks, points or
// badges (section 1A). The app sends the page nowhere; Evan opens, prints or saves it.
import type { ReviewRead } from "./review";

export interface ReportStats {
  week: string;
  days: string[];
  mornings: number;
  evenings: number;
  wins: string[];
  focus: { sessions: number; minutes: number; done: number; moved: number; stuck: number; switched: number };
  transitions: { count: number; avg_delta: number | null; tags: Array<{ label: string; count: number }> };
  catches?: { line?: string | null } | null;
  resets: number;
  calm: number;
  calm_helps?: { line: string } | null;
  mood_avg: number | null;
  allocation: { total: number; line: string; rows: Array<{ domain: string; minutes: number; pct: number; target: number }> };
}

export interface ReportDecision { thread: string | null; summary: string; date: string }

export interface ReportInput {
  stats: ReportStats;
  read: ReviewRead | null;
  readSource: "coach" | "plain" | null;
  decisions: ReportDecision[];
  experiment: { text: string; started: boolean } | null;
  northStars: string[];
  closed: boolean;
}

/** ISO week like 2026-W50. */
export const WEEK_RE = /^\d{4}-W\d{2}$/;

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function longDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The week in plain lines. Only counts above zero, so an empty week reads short, not as a list of zeros. */
export function numberLines(s: ReportStats): string[] {
  const out: string[] = [];
  if (s.mornings) out.push(`${plural(s.mornings, "morning")} launched.`);
  if (s.evenings) out.push(`${plural(s.evenings, "evening review")} done.`);
  if (s.focus.sessions) {
    const parts = [s.focus.done && `${s.focus.done} done`, s.focus.moved && `${s.focus.moved} moved forward`, s.focus.stuck && `${s.focus.stuck} stuck`]
      .filter(Boolean).join(", ");
    out.push(`${plural(s.focus.sessions, "focus session")}, ${s.focus.minutes} minutes${parts ? ` (${parts})` : ""}.`);
  }
  if (s.transitions.count) {
    const d = s.transitions.avg_delta;
    const delta = d == null ? "" : d <= 0 ? `, on time on average` : `, ${d} min late on average`;
    out.push(`${plural(s.transitions.count, "switch", "switches")} logged${delta}.`);
    const top = s.transitions.tags[0];
    if (top) out.push(`What slowed you most: ${top.label} (${plural(top.count, "time")}).`);
  }
  if (s.resets) out.push(`${plural(s.resets, "reset")}.`);
  if (s.calm) out.push(`${plural(s.calm, "calm break")}.`);
  if (s.catches?.line) out.push(s.catches.line);
  if (s.mood_avg != null) out.push(`Average morning mood: ${s.mood_avg} of 5.`);
  if (!out.length) out.push("Nothing logged this week. That is information too, not a failure.");
  return out;
}

const CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: #f7f3ec; color: #1d1a16; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
main { max-width: 680px; margin: 0 auto; padding: 32px 20px 48px; }
h1 { font: 600 30px/1.15 Georgia, "Times New Roman", serif; margin: 4px 0 4px; }
h2 { font-size: 17px; margin: 0 0 8px; }
.kicker { text-transform: uppercase; letter-spacing: .08em; font-size: 12px; color: #6b5a3e; margin: 0; }
.muted { color: #5c564d; font-size: 14px; margin: 0 0 20px; }
section { background: #fff; border: 1px solid #e4dccd; border-radius: 12px; padding: 16px; margin: 0 0 14px; break-inside: avoid; }
ul { margin: 0; padding-left: 20px; } li { margin: 2px 0; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; font-size: 15px; }
th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid #eee5d6; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
.bar { height: 8px; background: #efe7d8; border-radius: 4px; overflow: hidden; margin-top: 4px; }
.bar span { display: block; height: 100%; background: #b7791f; }
footer { font-size: 13px; color: #5c564d; margin-top: 20px; }
@media print { body { background: #fff; } section { border-color: #bbb; } @page { margin: 16mm; } }
`;

function section(title: string, body: string): string {
  return `<section><h2>${escapeHtml(title)}</h2>${body}</section>`;
}
const list = (lines: string[]) => `<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`;

/** The full page. */
export function reviewReportHtml(r: ReportInput): string {
  const s = r.stats;
  const first = s.days[0], last = s.days[s.days.length - 1];
  const range = first && last ? `${longDate(first)} to ${longDate(last)}` : "";
  const parts: string[] = [];

  if (r.northStars.length) parts.push(section("What success looks like", list(r.northStars)));
  parts.push(section("Your week in numbers", list(numberLines(s))));

  const a = s.allocation;
  const rows = a.rows.map((x) => `<tr><td>${escapeHtml(x.domain)}<div class="bar" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, x.pct))}%"></span></div></td>` +
    `<td class="n">${x.minutes} min</td><td class="n">${a.total ? `${x.pct}%` : "-"}</td><td class="n">${x.target}%</td></tr>`).join("");
  parts.push(section("Time split", `<table><thead><tr><th>Area</th><th class="n">Focus</th><th class="n">Share</th><th class="n">Target</th></tr></thead><tbody>${rows}</tbody></table>` +
    `<p>${escapeHtml(a.line)}</p>`));

  if (s.wins.length) parts.push(section("Wins", list(s.wins)));

  parts.push(section("Decisions", r.decisions.length
    ? list(r.decisions.map((d) => `${d.thread ?? "A thread you deleted"}: ${d.summary}`))
    : "<p>No thread decisions this week.</p>"));

  if (r.read) {
    const who = r.readSource === "coach" ? "The coach's read" : "A plain read from the numbers";
    const exp = r.read.experiment ? `<p><strong>Experiment:</strong> ${escapeHtml(r.read.experiment.text)}${r.read.experiment.measure ? ` <br>Measure: ${escapeHtml(r.read.experiment.measure)}` : ""}</p>` : "";
    parts.push(section(who, list(r.read.observations) + exp));
  }
  if (s.calm_helps?.line) parts.push(section("Calm that helps you", `<p>${escapeHtml(s.calm_helps.line)}</p>`));
  if (r.experiment) parts.push(section("Next 7 days", `<p>${escapeHtml(r.experiment.started ? `Experiment running: ${r.experiment.text}` : "No experiment this week. That is fine.")}</p>`));

  const state = r.closed ? "Week closed." : "This week is still open. The page shows the numbers so far.";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Uncover weekly review ${escapeHtml(s.week)}</title><style>${CSS}</style></head>
<body><main>
<p class="kicker">Uncover weekly review</p>
<h1>Week ${escapeHtml(s.week.replace(/^\d{4}-W/, ""))}</h1>
<p class="muted">${escapeHtml(range)}. ${escapeHtml(state)}</p>
${parts.join("\n")}
<footer>Made by Uncover for you only. The app sends this page nowhere. Lines that start with "I think" are guesses, not facts.</footer>
</main></body></html>`;
}
