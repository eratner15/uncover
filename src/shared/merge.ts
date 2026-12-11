// Merge finder (Evan, 2026-12-06: "see which projects we can merge together"). Pure logic for the Worker and tests.
import { cleanLine, iThink } from "./map";

export interface MergeThread { id: number; slug: string; name: string; domain: string; status: string; description: string | null; last_heard: string | null; next_step: string | null; rank_position: number | null }
export interface MergeGroup { name: string; members: number[]; keep: number; why: string; shared: string; first_step: string }

export const MAX_GROUPS = 6;
export const MAX_MEMBERS = 5;
export const isOpen = (t: { status: string; domain: string }) => !["killed", "done"].includes(t.status) && t.domain !== "Self";

/** Themes that tie threads together. A thread joins a theme on any whole-word hit in its name or description. */
export const THEMES: Array<{ key: string; label: string; words: string[] }> = [
  { key: "research", label: "Research pipeline", words: ["research", "notes", "note", "briefing", "digest", "pitches", "pitch", "trader", "trading", "overnight", "morning meetings"] },
  { key: "nostalgia", label: "Nostalgia revival", words: ["nostalgia", "revival", "revive", "sitcom", "dormant", "tgif", "snick", "film", "tv"] },
  { key: "golf", label: "Golf products", words: ["golf", "scorecard", "scorecards", "scoring", "pro-shop", "arccos", "club"] },
  { key: "legal", label: "Legal platform", words: ["legal", "law", "eviction", "attorney", "counsel", "case management"] },
  { key: "local", label: "Local Miami brands", words: ["neighborhood", "storefront", "storefronts", "aventura", "hats", "apparel"] },
  { key: "ria", label: "RIA services", words: ["ria", "rias", "adviser", "white-label"] },
  { key: "kids", label: "Family and kids", words: ["son", "family", "arcade", "kids"] },
];

const STOP = new Set("that this with from your have into plus their they them about which what when where will would could should there those these than then also just like more most only very each been being does done make made using used uses for and the are you its it's an a of to in on at by or as is be".split(" "));
export function tokens(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[a-z][a-z'-]{3,}/g) ?? []).map((w) => w.replace(/'s$/, "").replace(/s$/, "")).filter((w) => !STOP.has(w)));
}
const hits = (t: MergeThread, words: string[]) => {
  const text = ` ${`${t.name} ${t.description ?? ""}`.toLowerCase().replace(/[^a-z0-9-]+/g, " ")} `;
  return words.filter((w) => text.includes(` ${w} `));
};

/** Pick the thread to keep: best rank, then active over stalled, then lowest id. */
export function pickKeep(ts: MergeThread[]): number {
  const order = (s: string) => (s === "active" ? 0 : s === "stalled" ? 1 : s === "unknown" ? 2 : 3);
  return [...ts].sort((a, b) => (a.rank_position ?? 999) - (b.rank_position ?? 999) || order(a.status) - order(b.status) || a.id - b.id)[0]!.id;
}

/** Plain suggestions from themes and shared words. No model. Each thread is in at most one group. */
export function plainGroups(all: MergeThread[]): MergeGroup[] {
  const open = all.filter(isOpen);
  const used = new Set<number>();
  const out: MergeGroup[] = [];
  const themed = THEMES.map((th) => ({ th, ts: open.map((t) => ({ t, w: hits(t, th.words) })).filter((x) => x.w.length) }))
    .filter((x) => x.ts.length >= 2)
    .sort((a, b) => b.ts.length - a.ts.length);
  for (const { th, ts } of themed) {
    const members = ts.filter((x) => !used.has(x.t.id)).sort((a, b) => b.w.length - a.w.length).slice(0, MAX_MEMBERS);
    if (members.length < 2) continue;
    members.forEach((x) => used.add(x.t.id));
    const words = [...new Set(members.flatMap((x) => x.w))].slice(0, 4);
    const keep = pickKeep(members.map((x) => x.t));
    const lead = members.find((x) => x.t.id === keep)!.t;
    out.push({
      name: th.label, members: members.map((x) => x.t.id), keep,
      why: `I think these belong together as ${th.label}: ${members.map((x) => x.t.name).join(", ")}.`,
      shared: `They share: ${words.join(", ")}.`,
      first_step: lead.next_step ? `Keep ${lead.name} as the lead. Then: ${cleanLine(lead.next_step)}.`.replace(/\.\.$/, ".") : `Keep ${lead.name} as the lead and write one next step for the group.`,
    });
  }
  // Then pairs with many shared words (not caught by a theme).
  const rest = open.filter((t) => !used.has(t.id));
  const pairs: Array<{ a: MergeThread; b: MergeThread; s: number; w: string[] }> = [];
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
    const A = tokens(`${rest[i]!.name} ${rest[i]!.description ?? ""}`), B = tokens(`${rest[j]!.name} ${rest[j]!.description ?? ""}`);
    const w = [...A].filter((x) => B.has(x));
    const s = w.length / Math.max(1, Math.min(A.size, B.size));
    if (w.length >= 2 && s >= 0.3) pairs.push({ a: rest[i]!, b: rest[j]!, s, w });
  }
  for (const p of pairs.sort((x, y) => y.s - x.s)) {
    if (used.has(p.a.id) || used.has(p.b.id)) continue;
    used.add(p.a.id); used.add(p.b.id);
    const keep = pickKeep([p.a, p.b]);
    out.push({ name: [p.a, p.b].find((t) => t.id === keep)!.name, members: [p.a.id, p.b.id], keep, why: `I think ${p.a.name} and ${p.b.name} overlap.`, shared: `They share: ${p.w.slice(0, 4).join(", ")}.`, first_step: "Pick the lead and move the other's next step into it." });
  }
  return out.slice(0, MAX_GROUPS);
}

export const MERGE_JOB = `Job: Merge finder (Uncover build path).
Evan starts many projects. Find open threads that are really one product, one pipeline or one customer, so he can merge them and finish fewer, bigger things.
Reply with JSON only, no prose, in this shape:
{"crisis": false,
 "groups": [{"name": "short name", "members": ["slug", "slug"], "keep": "slug", "why": "I think ...", "shared": "...", "first_step": "..."}]}
Rules:
- Use only the slugs in the list below. Each slug in at most one group. 2 to 5 members per group. At most 6 groups, best first.
- Merge only when the work, the code, the customer or the brand truly overlaps. Different domains can merge (for example LCS research tools that share one data pipeline).
- keep: the member to keep as the lead thread (usually the best ranked or most alive).
- why starts with "I think" and cites what overlaps. shared: the shared parts (code, data, customer, brand). first_step: one physical action for the merged thread.
- Each text 30 words or fewer. Simplified Technical English. No em dashes. Never invent facts.
- If anything suggests self-harm, suicide or harm to others, reply {"crisis": true} and nothing else.`;

/** Parse and validate the model reply against the open threads. */
export function parseMergeReply(text: string, all: MergeThread[]): MergeGroup[] | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  if (j?.crisis === true) return "crisis";
  if (!Array.isArray(j?.groups)) return null;
  const bySlug = new Map(all.filter(isOpen).map((t) => [t.slug, t]));
  const used = new Set<number>();
  const out: MergeGroup[] = [];
  for (const g of j.groups) {
    const ids = [...new Set((Array.isArray(g?.members) ? g.members : []).map((s: unknown) => bySlug.get(String(s))?.id).filter((x: number | undefined): x is number => !!x && !used.has(x)))] as number[];
    if (ids.length < 2) continue;
    const members = ids.slice(0, MAX_MEMBERS);
    const keepId = bySlug.get(String(g.keep))?.id;
    const keep = keepId && members.includes(keepId) ? keepId : pickKeep(members.map((id) => all.find((t) => t.id === id)!));
    members.forEach((id) => used.add(id));
    out.push({ name: cleanLine(g.name, 60) || all.find((t) => t.id === keep)!.name, members, keep, why: iThink(cleanLine(g.why)) || "I think these overlap.", shared: cleanLine(g.shared), first_step: cleanLine(g.first_step) });
    if (out.length >= MAX_GROUPS) break;
  }
  return out.length ? out : null;
}
