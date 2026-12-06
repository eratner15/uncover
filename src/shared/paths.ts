// Paths and master prompts (Evan, 2026-12-06: "a master prompt generator that reviews where we are and gives us
// paths for next steps"). The model picks paths; the code builds each master prompt from live thread data,
// so the facts in a prompt are always his own.
import { cleanLine, iThink } from "./map";

export interface PathThread {
  id: number; slug: string; name: string; domain: string; status: string; rank_position: number | null; focus_slot: number | null;
  description: string | null; why_it_matters: string | null; definition_of_done: string | null; next_step: string | null; stall_reason: string | null;
  last_activity_at: string | null; merged_names: string[];
  kit: { folder: string | null; repo_url: string | null; chat_url: string | null; run_cmd: string | null; status_note: string | null } | null;
}
export interface Path { name: string; why: string; threads: number[]; steps: string[]; park: number[]; done: string; guard: string }
export interface Plan { where: string[]; paths: Path[] }

export const PATHS_JOB = `Job: Paths (Uncover build path). Review where Evan is across all open threads and give exactly 3 different paths for the next 2 weeks.
Reply with JSON only, no prose, in this shape:
{"crisis": false,
 "where": ["I think ...", "..."],
 "paths": [{"name": "...", "why": "I think ...", "threads": ["slug"], "steps": ["...", "...", "..."], "park": ["slug"], "done": "...", "guard": "..."}]}
Rules:
- where: 3 to 5 lines on the state of the portfolio: what is moving, what is stalled, what overlaps, and the time split against 60% LCS, 25% Cafecito, 15% joy and revenue.
- paths: 3 real choices, not 3 versions of one. For example: finish the closest thing, merge and ship one product, or put LCS first.
- threads: 1 to 3 slugs from the list in each path. park: slugs to park for 2 weeks so the path has room.
- steps: 3 physical steps, in order, each one session or less. done: what is true in 2 weeks. guard: one line on the ADHD risk for this path (for example a new idea after V1) and the guard against it.
- Use only slugs from the list. Simplified Technical English. No em dashes. Each text 35 words or fewer. Honest, no flattery. Never invent facts.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

export function parsePlan(text: string, threads: PathThread[]): Plan | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  if (j?.crisis === true) return "crisis";
  const bySlug = new Map(threads.map((t) => [t.slug, t.id]));
  const ids = (v: unknown, max: number) => [...new Set((Array.isArray(v) ? v : []).map((s) => bySlug.get(String(s))).filter((x): x is number => !!x))].slice(0, max);
  const paths: Path[] = (Array.isArray(j?.paths) ? j.paths : []).map((p: any) => ({
    name: cleanLine(p?.name, 60), why: iThink(cleanLine(p?.why)), threads: ids(p?.threads, 3),
    steps: (Array.isArray(p?.steps) ? p.steps : []).map((s: unknown) => cleanLine(s)).filter(Boolean).slice(0, 4),
    park: ids(p?.park, 12), done: cleanLine(p?.done), guard: cleanLine(p?.guard),
  })).filter((p: Path) => p.name && p.threads.length && p.steps.length).slice(0, 3);
  if (paths.length < 2) return null;
  for (const p of paths) p.park = p.park.filter((id) => !p.threads.includes(id));
  const where = (Array.isArray(j?.where) ? j.where : []).map((s: unknown) => cleanLine(s)).filter(Boolean).slice(0, 5);
  return { where, paths };
}

const byRank = (a: PathThread, b: PathThread) => (a.focus_slot ?? 9) - (b.focus_slot ?? 9) || (a.rank_position ?? 999) - (b.rank_position ?? 999) || a.id - b.id;

/** Three plain paths from his own ranking, with no model. */
export function plainPlan(threads: PathThread[], groups: Array<{ name: string; members: number[]; keep: number }>): Plan {
  const open = threads.filter((t) => t.domain !== "Self").sort(byRank);
  const alive = open.filter((t) => t.status === "active" || t.status === "stalled" || t.status === "unknown");
  const where: string[] = [];
  const count = (s: string) => open.filter((t) => t.status === s).length;
  where.push(`I think you have ${alive.length} open threads: ${count("active")} active, ${count("stalled")} stalled, ${count("parked")} parked.`);
  if (groups.length) where.push(`I think ${groups.length} groups of threads overlap and can merge. The biggest is ${groups[0]!.name}.`);
  const top = alive[0];
  if (top) where.push(`Your top thread is ${top.name}. Next step: ${top.next_step ?? "not set yet"}.`);
  const paths: Path[] = [];
  const parkOthers = (keep: number[]) => alive.filter((t) => !keep.includes(t.id) && !t.focus_slot).slice(-8).map((t) => t.id);
  const stepsFor = (t: PathThread) => [t.next_step ? cleanLine(t.next_step) : `Write one next step for ${t.name}`, `Ship the smallest version of ${t.name} that one real person can use`, "Update STATUS.md with what works and what is next"];
  if (top) paths.push({ name: `Finish ${top.name}`, why: `I think the fastest win is your top ranked thread.`, threads: [top.id], steps: stepsFor(top), park: parkOthers([top.id]), done: top.definition_of_done ? cleanLine(top.definition_of_done) : `${top.name} is used by one real person.`, guard: "Risk: a new idea after V1. Guard: write new ideas in the inbox and finish this first." });
  const g = groups[0];
  if (g) {
    const lead = threads.find((t) => t.id === g.keep);
    paths.push({ name: `Merge into ${g.name}`, why: `I think ${g.members.length} threads are one product. One merged thread is easier to finish.`, threads: [g.keep, ...g.members.filter((id) => id !== g.keep)].slice(0, 3),
      steps: [`Merge the ${g.name} threads in Uncover`, `Write one shared next step for ${lead?.name ?? g.name}`, "Ship one version that uses the shared parts"], park: parkOthers(g.members), done: `${g.name} is one thread with one plan and one shipped version.`, guard: "Risk: the merged plan grows too big. Guard: one shared V1, everything else waits." });
  }
  const lcs = alive.find((t) => t.domain === "LCS" && t.id !== top?.id);
  if (lcs) paths.push({ name: `LCS first: ${lcs.name}`, why: "I think LCS gets 60% of your time by target, so one LCS thread should move every week.", threads: [lcs.id], steps: stepsFor(lcs), park: parkOthers([lcs.id]), done: lcs.definition_of_done ? cleanLine(lcs.definition_of_done) : `${lcs.name} moves one visible step each week.`, guard: "Risk: side projects take LCS time. Guard: LCS work before noon." });
  for (const t of alive) {
    if (paths.length >= 3) break;
    if (paths.some((p) => p.threads.includes(t.id))) continue;
    paths.push({ name: `Restart ${t.name}`, why: "I think this one is close and only needs a restart.", threads: [t.id], steps: stepsFor(t), park: parkOthers([t.id]), done: `${t.name} has a shipped next version.`, guard: "Risk: losing the thread again. Guard: one session a day until it ships." });
  }
  return { where, paths: paths.slice(0, 3) };
}

/** The master prompt: a complete brief Evan pastes into a Claude Code session. Built only from his own data. */
export function masterPrompt(path: Path, threads: PathThread[], where: string[] = []): string {
  const pick = (ids: number[]) => ids.map((id) => threads.find((t) => t.id === id)).filter((t): t is PathThread => !!t);
  const inScope = pick(path.threads);
  const parked = pick(path.park);
  const L: string[] = [];
  L.push(`# Master prompt: ${path.name}`, "");
  L.push("You are my build partner in Claude Code. Read this brief, then work with me one step at a time.", "");
  if (where.length) { L.push("## Where we are"); for (const w of where) L.push(`- ${w}`); L.push(""); }
  L.push("## Why this path");
  L.push(path.why, "");
  L.push("## Done in 2 weeks");
  L.push(path.done || "One version that a real person uses.", "");
  L.push("## Projects in scope");
  for (const t of inScope) {
    L.push(`### ${t.name} (${t.domain}, ${t.status})`);
    const row = (k: string, v: string | null | undefined) => { if (v) L.push(`- ${k}: ${v}`); };
    row("What it is", t.description);
    if (t.merged_names.length) row("Merged in", t.merged_names.join(", "));
    row("Why it matters", t.why_it_matters);
    row("Done looks like", t.definition_of_done);
    row("Next step", t.next_step);
    row("What got in the way", t.stall_reason);
    row("Folder", t.kit?.folder);
    row("Repo", t.kit?.repo_url);
    row("Chat", t.kit?.chat_url);
    row("How to run it", t.kit?.run_cmd);
    row("Last status", t.kit?.status_note);
    L.push("");
  }
  L.push("## Plan");
  path.steps.forEach((s, i) => L.push(`${i + 1}. ${s}`));
  L.push("");
  if (parked.length) { L.push("## Parked for 2 weeks (do not start these)"); L.push(parked.map((t) => t.name).join(", ")); L.push(""); }
  L.push("## How to work with me (ADHD-aware)");
  L.push("- I build strong V1 and V2 versions, then jump to a new idea before anyone uses it. Hold me to shipping this one first.");
  if (path.guard) L.push(`- ${path.guard}`);
  L.push("- One task at a time. Give me the next physical step, not a list of ten.");
  L.push("- If I bring a new idea, write it in IDEAS.md and go back to the plan.");
  L.push("- End every session by updating STATUS.md: what works, what is next, open questions.");
  L.push("- Push back plainly when I add scope. Be honest. No flattery.");
  L.push("");
  L.push("## Rules");
  L.push("- Host on Cloudflare only (Workers, D1, R2, KV, Pages). Never Netlify.");
  L.push("- Keep secrets in Workers Secrets or a git-ignored .dev.vars. Never commit a key.");
  L.push("- User-facing copy: Simplified Technical English, American spelling, no em dashes.");
  L.push("- Never put LCS client data in code, prompts or logs.");
  L.push("");
  L.push("## First session");
  L.push("Read the repo's STATUS.md and CLAUDE.md if they exist. Then tell me your plan for step 1 in 5 lines or fewer, and start.");
  return L.join("\n");
}

/** A one-thread path, for the restart kit's "Make a master prompt". */
export function threadPath(t: PathThread): Path {
  return {
    name: t.name, why: t.why_it_matters ? `I think this matters because: ${cleanLine(t.why_it_matters)}` : `I think ${t.name} is worth one focused push.`,
    threads: [t.id], steps: [t.next_step ? cleanLine(t.next_step) : `Write one next step for ${t.name}`, `Ship the smallest version of ${t.name} that one real person can use`, "Update STATUS.md with what works and what is next"],
    park: [], done: t.definition_of_done ? cleanLine(t.definition_of_done) : `${t.name} is used by one real person.`, guard: "",
  };
}
