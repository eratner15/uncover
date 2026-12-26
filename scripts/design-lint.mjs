// Grandfather specific per-file uses. Shrink the budget when migrating a family.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const allowed = new Set("11 12 13 14 15 16 17 20 22 24 26 27 28 32".split(" ").map(n => n + "px"));
const budget = JSON.parse(readFileSync(new URL("./design-legacy.json", import.meta.url)));
const used = {};
for (const file of readdirSync("web/src", { recursive: true }).sort()) {
  if (!/\.(?:[cm]?[jt]sx?|css|html)$/.test(file)) continue;
  const src = readFileSync(join("web/src",file), "utf8");
  const literals = /#[\da-f]{3,4}(?:[\da-f]{3,4})?\b|\bfont-?size["']?\s*[:=,]\s*["'`]?([^\s;,"'`})]+)/gi;
  for (const match of src.matchAll(literals)) {
    const size = match[1]?.replace(/^(\d+(?:\.\d+)?)$/, "$1px");
    if (allowed.has(size) || /^var\(--title-(?:xl|lg|md|sm)$/.test(size)) continue;
    const key = file + " " + (size || match[0].toLowerCase());
    used[key] = (used[key] || 0) + 1;
    if (used[key] > (budget[key] ?? 0)) {
      console.error(`${file}:${src.slice(0,match.index).split("\n").length} Use app.css tokens or classes for ${match[0]}`);
      process.exitCode = 1;
    }
  }
}
