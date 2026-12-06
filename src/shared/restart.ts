// Restart kits (MASTER_PROMPT.md section 7.4, M2 item 4). Pure logic shared by the Worker, the screen and tests.
export const CODE_ROOT = "~/Code";
export const MAX_FIELD = 300;

/** Bad kit input: the API answers 400 with this message. */
export class KitInputError extends Error {}

export interface Kit { folder: string | null; repo_url: string | null; chat_url: string | null; run_cmd: string | null; status_note: string | null; notion_url?: string | null }
export const EMPTY_KIT: Kit = { folder: null, repo_url: null, chat_url: null, run_cmd: null, status_note: null, notion_url: null };

/** A folder path safe to put inside double quotes in a shell command. Null when empty; throws on bad input. */
export function cleanFolder(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string") throw new KitInputError("folder must be text");
  const s = v.trim();
  if (!s) return null;
  if (s.length > MAX_FIELD) throw new KitInputError("folder is too long");
  if (/[\u0000-\u001f"`$]/.test(s)) throw new KitInputError('folder cannot hold quotes, $ or backticks');
  return s;
}

/** An https link, or null. Throws on anything else (no javascript:, no http:). */
export function cleanUrl(v: unknown, what: string): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string") throw new KitInputError(`${what} must be a link`);
  const s = v.trim();
  if (!s) return null;
  if (s.length > MAX_FIELD) throw new KitInputError(`${what} is too long`);
  let u: URL;
  try { u = new URL(s); } catch { throw new KitInputError(`${what} must start with https://`); }
  if (u.protocol !== "https:") throw new KitInputError(`${what} must start with https://`);
  return u.toString();
}

/** A Notion page link (notion.so or notion.site), or null. Throws on any other host. */
export function cleanNotionUrl(v: unknown): string | null {
  const u = cleanUrl(v, "Notion link");
  if (!u) return null;
  if (!notionPageId(u)) throw new KitInputError("Notion link must be a notion.so or notion.site page link");
  return u;
}

/** The 32-hex page id at the end of a Notion page link, with dashes, or null. */
export function notionPageId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (!/(^|\.)notion\.(so|site)$/.test(u.hostname)) return null;
  const m = /([0-9a-f]{32})\/?$/i.exec(u.pathname.replace(/-/g, ""));
  if (!m) return null;
  const h = m[1]!.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** One line of plain text, or null. */
export function cleanText(v: unknown, max = MAX_FIELD): string | null {
  if (v == null) return null;
  if (typeof v !== "string") throw new KitInputError("must be text");
  const s = v.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}

/** The repo name from a GitHub-style link, for the clone folder. */
export function repoName(url: string): string | null {
  const m = /^https:\/\/[^/]+\/[^/]+\/([^/?#]+?)(?:\.git)?\/?(?:[?#].*)?$/.exec(url);
  return m && /^[A-Za-z0-9._-]+$/.test(m[1]!) ? m[1]! : null;
}

/** The exact command to resume. A folder wins; with only a repo, clone it into the convention folder. */
export function resumeCommand(kit: Kit, slug: string): { cmd: string; kind: "folder" | "clone" } | null {
  if (kit.folder) return { cmd: `cd "${kit.folder}" && claude --continue`, kind: "folder" };
  if (kit.repo_url) {
    const name = repoName(kit.repo_url);
    if (!name) return null;
    const dir = `${CODE_ROOT}/${/^[a-z0-9-]+$/.test(slug) ? slug : name}`;
    return { cmd: `git clone ${kit.repo_url.replace(/\/$/, "")}.git ${dir} && cd ${dir} && claude`, kind: "clone" };
  }
  return null;
}

/** Section 7.4 rule 5: one root folder, a git repo with a remote, STATUS.md updated. Gentle flags, never a score. */
export function tidyFlags(kit: Kit, slug: string): string[] {
  const out: string[] = [];
  if (!kit.folder && !kit.repo_url && !kit.chat_url) return ["Add where the work lives, so a restart is one tap."];
  if (kit.folder && !kit.folder.startsWith(`${CODE_ROOT}/`)) out.push(`Move it under ${CODE_ROOT}/${slug} so every project is in one place.`);
  if (!kit.repo_url && !kit.chat_url) out.push("Add a GitHub repo, so the work is safe off this computer.");
  if (!kit.status_note) out.push("Add the last status in one line. End each session by updating STATUS.md.");
  return out;
}

/** What the First Uncover "Where it lives" answer asks for first. */
export function livesInFocus(livesIn: string | null): "folder" | "repo_url" | "chat_url" | null {
  if (!livesIn) return null;
  if (/claude code|folder/i.test(livesIn)) return "folder";
  if (/github|repo/i.test(livesIn)) return "repo_url";
  if (/claude\.ai|chat|artifact/i.test(livesIn)) return "chat_url";
  return null;
}
