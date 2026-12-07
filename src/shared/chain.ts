// Chain analysis (M4 item 3, DBT). After a snap: what made him vulnerable, what set it off, the thoughts, the body,
// what he did, what it cost, and the one link to cut next time. Ends with one playbook rule.
// Pure rules shared by the Worker, the web bundle and the tests. The chain itself is stored only encrypted.
import { suggestsCrisis } from "./crisis";

export const CHAIN_LINKS = [
  { key: "vulnerability", label: "Before it", ask: "What made you raw? Sleep, food, load, pain." },
  { key: "event", label: "What set it off", ask: "What happened right before?" },
  { key: "thoughts", label: "Thoughts", ask: "What went through your head?" },
  { key: "body", label: "Body", ask: "What did your body do? Heat, jaw, fists, voice." },
  { key: "action", label: "What you did", ask: "What did you say or do?" },
  { key: "consequence", label: "What it cost", ask: "What happened after? For you and for them." },
] as const;
export type LinkKey = (typeof CHAIN_LINKS)[number]["key"];
export const isLinkKey = (v: unknown): v is LinkKey => typeof v === "string" && CHAIN_LINKS.some((l) => l.key === v);
export type Links = Record<LinkKey, string | null>;
export interface ChainDraft { links: Links; cut: LinkKey; rule: string }

export const CHAIN_TEXT_MAX = 4000;
export const LINK_MAX = 240;
export const CHAIN_RULE_MAX = 160;

/** The rule each cut point suggests when the model gives none. One plain line, an instruction. */
export const STOCK_RULES: Record<LinkKey, string> = {
  vulnerability: "When I slept badly or skipped a meal, I eat first and keep hard talks short.",
  event: "When that happens, I say \"Give me a second.\" before I answer.",
  thoughts: "When I think \"they always do this\", I ask myself what I know for sure.",
  body: "When my face gets hot or my jaw gets tight, I say \"Give me a second.\" and step back.",
  action: "When I start to raise my voice, I stop the sentence and lower my voice.",
  consequence: "After a snap, I repair within the hour with one plain line.",
};

export const CHAIN_JOB = `Job: Help Evan look at the chain behind one snap (DBT chain analysis). He told you what happened, in his own words.
You are a coach, not a therapist. No diagnosis. No blame. Plain, kind, short.
Reply with JSON only, no prose:
{"crisis": false, "links": {"vulnerability": "...", "event": "...", "thoughts": "...", "body": "...", "action": "...", "consequence": "..."}, "cut": "body", "rule": "..."}
Rules:
- links: each one short sentence in his words where you can, 200 characters or fewer. null when he did not say. Do not invent.
  vulnerability = what made him raw before it (sleep, food, load, pain). event = what set it off. thoughts = what he thought.
  body = what his body did. action = what he said or did. consequence = what happened after.
- cut: the one link where a skill could break the chain next time, usually the earliest one he can notice. One of: vulnerability, event, thoughts, body, action, consequence.
- rule: one playbook rule for that link, "When X, I Y." 140 characters or fewer. A thing he can do in under a minute.
- Never shame. Count the catch: he is looking at it, and that is the skill.
- Simplified Technical English. No em dashes. Never copy names of clients, account numbers or money amounts.
- If anything suggests self-harm, suicide or harm to others (a threat, not only anger), reply {"crisis": true} and nothing else.`;

/** One field: plain spaces, no em or en dashes, capped. Empty or "none" becomes null. */
export function cleanLink(v: unknown, max = LINK_MAX): string | null {
  if (typeof v !== "string") return null;
  let s = v.replace(/\s*[–—]\s*/g, ", ").replace(/\s+/g, " ").trim();
  if (!s || /^(none|null|n\/a|nothing|not sure)\.?$/i.test(s)) return null;
  if (s.length > max) s = `${s.slice(0, max - 1).trimEnd()}…`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function cleanChainRule(v: unknown, cut: LinkKey): string {
  return cleanLink(v, CHAIN_RULE_MAX) ?? STOCK_RULES[cut];
}

export const emptyLinks = (): Links => Object.fromEntries(CHAIN_LINKS.map((l) => [l.key, null])) as Links;

/** The earliest link he filled in, from the body on (the first thing he can notice in the moment); else body. */
export function guessCut(links: Links): LinkKey {
  if (links.body) return "body";
  if (links.thoughts) return "thoughts";
  if (links.vulnerability) return "vulnerability";
  return "body";
}

/** Without a model: his words go in "What set it off" and he fills the rest by hand. */
export function plainChain(text: string): ChainDraft {
  const links = emptyLinks();
  links.event = cleanLink(text);
  return { links, cut: "body", rule: STOCK_RULES.body };
}

/** Parses the model reply. null = not usable; "crisis" = the crisis flag. */
export function parseChainReply(reply: string): ChainDraft | "crisis" | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  if (j.crisis === true) return "crisis";
  const raw = (j.links && typeof j.links === "object" ? j.links : {}) as Record<string, unknown>;
  const links = emptyLinks();
  for (const l of CHAIN_LINKS) links[l.key] = cleanLink(raw[l.key]);
  if (!Object.values(links).some(Boolean)) return null;
  const cut = isLinkKey(j.cut) ? j.cut : guessCut(links);
  const rule = cleanChainRule(j.rule, cut);
  if ([...Object.values(links), rule].some((v) => v && suggestsCrisis(v))) return "crisis";
  return { links, cut, rule };
}

/** All the free text of a chain, for the crisis check. */
export const chainText = (d: { links: Links; rule?: string | null }): string => [...Object.values(d.links), d.rule ?? ""].filter(Boolean).join(" ");
