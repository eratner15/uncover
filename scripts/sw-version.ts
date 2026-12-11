// Service worker version stamp. `npm run build:web` writes VERSION in web/public/sw.js from a content hash of the
// shell files (the SHELL list in sw.js). When a deploy changes the shell, the version changes, the browser installs
// the new worker, and "activate" removes the old caches. A content hash (not the git SHA) keeps sw.js unchanged
// when the shell did not change, so a rebuild does not leave a new diff after every commit.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const VERSION_LINE = /var VERSION = "uncover-[A-Za-z0-9._-]*";/;

/** The SHELL urls, read from sw.js so the list has one home. */
export function parseShell(swSource: string): string[] {
  const m = swSource.match(/var SHELL = (\[[^\]]*\]);/);
  if (!m) throw new Error("sw.js: SHELL list not found");
  return JSON.parse(m[1]!) as string[];
}

/** The file in web/public that serves a shell url ("/" is index.html, "/offline" is offline.html). */
export function shellFile(url: string): string {
  if (url === "/") return "index.html";
  const path = url.replace(/^\//, "");
  return /\.[a-z0-9]+$/i.test(path) ? path : `${path}.html`;
}

/** "uncover-" plus 12 hex chars of SHA-256 over each shell url and its file bytes, in list order. */
export function shellHash(files: Array<{ url: string; bytes: Uint8Array | string }>): string {
  const h = createHash("sha256");
  for (const f of files) {
    h.update(f.url);
    h.update("\0");
    h.update(f.bytes);
    h.update("\0");
  }
  return `uncover-${h.digest("hex").slice(0, 12)}`;
}

/** Replaces the VERSION value in sw.js. Throws if the line is missing, so a silent no-op cannot ship. */
export function stampVersion(swSource: string, version: string): string {
  if (!/^uncover-[A-Za-z0-9._-]+$/.test(version)) throw new Error(`Bad version: ${version}`);
  if (!VERSION_LINE.test(swSource)) throw new Error("sw.js: VERSION line not found");
  return swSource.replace(VERSION_LINE, `var VERSION = "${version}";`);
}

/** Reads the shell files under publicDir and returns the version for them. Throws if one is missing. */
export function shellVersion(publicDir: string, swSource: string): string {
  const files = parseShell(swSource).map((url) => {
    const p = join(publicDir, shellFile(url));
    if (!existsSync(p)) throw new Error(`Shell file missing: ${p} (for ${url})`);
    return { url, bytes: readFileSync(p) };
  });
  return shellHash(files);
}
