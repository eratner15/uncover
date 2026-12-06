// M1 item 9 (MASTER_PROMPT.md section 1A): no streaks, points or badges. Long streaks made Evan use
// apps for the streak, not the value. This scans every screen's source for that kind of copy.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|html)$/.test(p) ? [p] : [];
  });
// Strings in quotes or backticks only, so code names like "scoreA" do not count.
const BANNED = /["'`][^"'`]*\b(streaks?|days? in a row|points|badges?|level up|achievement unlocked|leaderboard|XP)\b[^"'`]*["'`]/i;

describe("no streaks, points or badges (item 9)", () => {
  it("no screen copy uses them", () => {
    const hits = [...files("web/src"), ...readdirSync("web/public").filter((f) => f.endsWith(".html")).map((f) => join("web/public", f))]
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => ({ f, i: i + 1, line })))
      .filter(({ line }) => !line.trim().startsWith("//") && BANNED.test(line));
    expect(hits.map(({ f, i, line }) => `${f}:${i} ${line.trim()}`)).toEqual([]);
  });
});
