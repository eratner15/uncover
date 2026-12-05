import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COPY, FIELDS, LABEL, QUESTION, applyFix, cardRows, clock, doneLine, elapsedSeconds, hasContent, ideaLine, pickMime, withSuggestedWin,
  type Fields,
} from "../web/src/evening/model";
import { EVENING_FIELDS } from "../src/evening/parse";
import { FORBIDDEN_PING_WORDS } from "../src/push/schedule";

const empty: Fields = { rose: null, thorn: null, bud: null, biggest_win: null, grateful_for: null, tomorrow_first_step: null };

describe("evening screen logic", () => {
  it("uses the same fields as the server contract", () => {
    expect([...FIELDS]).toEqual([...EVENING_FIELDS]);
  });

  it("copy has no streak, points, badge or loss words, and no em dashes", () => {
    const all = [...Object.values(COPY), ...Object.values(LABEL), ...Object.values(QUESTION)];
    for (const s of all) {
      expect(s, s).not.toMatch(FORBIDDEN_PING_WORDS);
      expect(s, s).not.toMatch(/[—–]/);
    }
    expect(COPY.prompt).toBe("Rose, thorn, bud, biggest win. Go.");
    expect(COPY.doneTitle).toBe("Done. Go live your night.");
    expect(COPY.skip).toBe("Rough day, skip");
    expect(COPY.crisisCall).toContain("988");
  });

  it("shows the four main rows always, optional rows only when said", () => {
    expect(cardRows(empty)).toEqual(["rose", "thorn", "bud", "biggest_win"]);
    expect(cardRows({ ...empty, tomorrow_first_step: "Slide one" })).toEqual(["rose", "thorn", "bud", "biggest_win", "tomorrow_first_step"]);
  });

  it("pre-fills an empty win from the day's activity, never over a spoken one", () => {
    expect(withSuggestedWin(empty, "Closed Portico")).toEqual({ fields: { ...empty, biggest_win: "Closed Portico" }, suggested: true });
    const said = { ...empty, biggest_win: "Shipped it" };
    expect(withSuggestedWin(said, "Closed Portico")).toEqual({ fields: said, suggested: false });
    expect(withSuggestedWin(empty, null).suggested).toBe(false);
  });

  it("fixes one field and treats blank as empty", () => {
    expect(applyFix({ ...empty, rose: "a" }, "rose", "  dinner ")).toMatchObject({ rose: "dinner" });
    expect(applyFix({ ...empty, rose: "a" }, "rose", "  ").rose).toBeNull();
    expect(hasContent(empty)).toBe(false);
    expect(hasContent({ ...empty, grateful_for: "x" })).toBe(false);
    expect(hasContent({ ...empty, thorn: "x" })).toBe(true);
  });

  it("writes the done line", () => {
    expect(doneLine({ skipped: true, win: true, tomorrow: "x" })).toBe(COPY.doneSkip);
    expect(doneLine({ skipped: false, win: true, tomorrow: "Portico slide one." })).toBe("Your win is on your Wins Wall. Tomorrow starts with: Portico slide one.");
    expect(doneLine({ skipped: false, win: false, tomorrow: null })).toBe("Saved.");
  });

  it("writes the idea line", () => {
    expect(ideaLine([])).toBeNull();
    expect(ideaLine(["A pool timer app"])).toBe("New idea parked in your inbox for 72 hours: A pool timer app.");
    expect(ideaLine(["Ends with a dot."])).toBe("New idea parked in your inbox for 72 hours: Ends with a dot.");
    expect(ideaLine(["a", "b"])).toBe("2 new ideas parked in your inbox for 72 hours.");
  });

  it("measures time and picks a recorder type", () => {
    expect(elapsedSeconds(1000, 42_600)).toBe(42);
    expect(elapsedSeconds(5000, 1000)).toBe(0);
    expect(clock(65_400)).toBe("1:05");
    expect(pickMime((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(pickMime(() => { throw new Error("no"); })).toBeUndefined();
  });

  it("evening and wins pages carry the PWA head and load the evening bundle", () => {
    for (const page of ["evening.html", "wins.html"]) {
      const html = readFileSync(join(__dirname, "..", "web", "public", page), "utf8");
      expect(html, page).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">');
      expect(html, page).toContain('rel="apple-touch-icon"');
      expect(html, page).toContain('<script type="module" src="/js/evening.js"></script>');
      expect(html, page).not.toMatch(/[—–]/);
    }
  });
});
