// GitHub activity and STATUS.md (M3 item 2). Pure helpers shared by the Worker and tests.
import { suggestsCrisis } from "./crisis";

export const STATUS_MAX = 280;
export const FIRST_LOOK_DAYS = 30; // the first read of a repo looks back this far

/** One line from a commit message: first line, plain spaces, no em dashes, capped. Null when it should not be stored. */
export function commitLine(message: string | null | undefined, max = 120): string | null {
  const line = (message ?? "").split("\n")[0]!.replace(/\s*\u2014\s*/g, ", ").replace(/\s+/g, " ").trim();
  if (!line || suggestsCrisis(line)) return null;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** Thread event text for new commits. LCS threads get the count only (section 3.5: no LCS client data). */
export function commitEvent(count: number, branch: string, latest: string | null, countOnly: boolean): string {
  const head = `${count} ${count === 1 ? "commit" : "commits"} on ${branch}.`;
  return !countOnly && latest ? `${head} Latest: ${latest}` : head;
}

/**
 * The status from a STATUS.md, in at most two plain lines:
 * a "Last updated" line or the first "In progress" / "Next" line is preferred; else the first lines of text.
 * Headings, tables, code, links markup, front matter and HTML comments are dropped.
 */
export function statusSummary(md: string): string | null {
  const text = md.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/g, "").replace(/```[\s\S]*?```/g, "");
  const lines = text.split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !l.startsWith("|") && !/^[-*_=]{3,}$/.test(l))
    .map((l) => l
      .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, "$1")
      .replace(/\s*\u2014\s*/g, ", ")
      .replace(/\s+/g, " ")
      .trim())
    .filter(Boolean);
  if (!lines.length) return null;
  const pick = lines.find((l) => /^(last updated|updated|status|in progress|now|current)\b/i.test(l));
  const next = lines.find((l) => /^(next|next step|up next)\b/i.test(l));
  const chosen = pick ? [pick, ...(next ? [next] : [])] : lines.slice(0, 2);
  const out = chosen.join(" ").trim();
  if (suggestsCrisis(out)) return null;
  return out.length > STATUS_MAX ? `${out.slice(0, STATUS_MAX - 1).trimEnd()}…` : out;
}

/** Start of the commit window: the last check, else FIRST_LOOK_DAYS ago. */
export function sinceFor(checkedAt: string | null, now: Date): string {
  return checkedAt ?? new Date(now.getTime() - FIRST_LOOK_DAYS * 86400000).toISOString();
}
