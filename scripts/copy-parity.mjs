// Copy parity with the prototype: every visible text string in prototype/Main.dc.html (outside {{ }}),
// grouped by screen (sc-if block), checked against the app source (web/ and src/). Local only, no network.
// Usage: node scripts/copy-parity.mjs [--json]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const html = readFileSync("prototype/Main.dc.html", "utf8");
const body = html.slice(html.indexOf("</helmet>")).replace(/<script[\s\S]*?<\/script>/g, "");
function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === "node_modules" || f === "js" || f === "generated") continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|html|css|md)$/.test(f)) out.push(p);
  }
  return out;
}
const norm = (s) => s.replace(/&amp;/g, "&").replace(/&middot;|·/g, "·").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const src = norm(walk("web").concat(walk("src")).filter((p) => !p.includes("/seed/")).map((p) => readFileSync(p, "utf8")).join("\n").replace(/\\'/g, "'"));
// Split by screen: track the innermost sc-if name for each text node.
const tokens = body.split(/(<[^>]+>)/);
const stack = [];
const screens = {};
for (const t of tokens) {
  if (t.startsWith("<sc-if")) { stack.push((t.match(/{{(\w+)}}/) || [, "?"])[1]); continue; }
  if (t.startsWith("</sc-if")) { stack.pop(); continue; }
  if (t.startsWith("<")) continue;
  for (const raw of t.split(/{{[^}]*}}/)) {
    const s = norm(raw);
    if (s.length < 4 || !/[a-z]/i.test(s) || /^[\W\d]+$/.test(s)) continue;
    const key = stack.at(-1) || "shell";
    (screens[key] ||= new Set()).add(s);
  }
}
let total = 0, found = 0;
const missing = {};
for (const [k, set] of Object.entries(screens)) for (const s of set) {
  total++;
  // Match the string or, for long strings, its first 40 characters (the app may split lines).
  const hit = src.includes(s) || (s.length > 40 && src.includes(s.slice(0, 40)));
  if (hit) found++; else (missing[k] ||= []).push(s);
}
if (process.argv.includes("--json")) console.log(JSON.stringify({ total, found, missing }, null, 1));
else {
  for (const [k, v] of Object.entries(missing)) { console.log(`\n[${k}]`); for (const s of v) console.log("  - " + s); }
  console.log(`\ncopy parity: ${found}/${total} prototype strings found in the app source`);
}
