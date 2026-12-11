// Guard for self-improvement pull requests (BUILD_LOOP.md section 6.5). Fails when the diff against a base touches a
// protected file (safety rules, crisis protocol, encryption, no-streaks and drafts-only tests) or adds streak, points,
// badge or send-message code. Run it on an improve/<date> branch before opening the pull request:
//   npm run guard -- origin/build/loop
import { execFileSync } from "node:child_process";
import { isProtected, PROTECTED_PATTERNS } from "../src/shared/improve.ts";

const base = process.argv[2];
if (!base || !/^[\w./~^-]+$/.test(base)) { console.error("usage: npm run guard -- <base ref>"); process.exit(2); }
const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" });
const files = git("diff", "--name-only", `${base}...HEAD`).split("\n").filter(Boolean);
const bad: string[] = files.filter(isProtected).map((f) => `protected file changed: ${f}`);
// Docs and tests may name the banned things (the guard tests do); code comments may too.
for (const f of files.filter((f) => !f.startsWith("docs/") && !f.startsWith("test/") && !/^scripts\/.*-(check|audit)\.mjs$/.test(f) && !f.endsWith(".md"))) {
  for (const line of git("diff", "-U0", `${base}...HEAD`, "--", f).split("\n")) {
    if (!line.startsWith("+") || line.startsWith("+++") || /^\+\s*(\/\/|\*|\/\*|--)/.test(line)) continue;
    // A line that forbids the thing ("No streaks", "never sends") is a rule, not a breach.
    if (PROTECTED_PATTERNS.some((p) => p.test(line)) && !/\b(no|never|not|without)\b/i.test(line)) bad.push(`${f}: ${line.slice(0, 120)}`);
  }
}
if (bad.length) { console.error(`guard: ${bad.length} problem(s)\n${bad.join("\n")}`); process.exit(1); }
console.log(`guard: ok (${files.length} files checked against ${base})`);
