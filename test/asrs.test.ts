import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleAsrs } from "../src/asrs";
import { handleSummary } from "../src/summary";
import { asrsLine, ASRS_QUESTIONS, scoreAsrs, validAnswers } from "../src/shared/asrs";
import { summaryText } from "../src/shared/summary";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-07T21:00:00Z");
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 51)));
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const asrs = async (e: Env, body?: unknown) => {
  const req = new Request("https://x/api/asrs", body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleAsrs(req, e, new URL(req.url)))!;
  return { status: r.status, body: (await r.json()) as any };
};
const summary = (e: Env, path: string) => handleSummary(new Request(`https://x${path}`), e, new URL(`https://x${path}`), { now: () => NOW }).then((r) => r!);

describe("ASRS v1.1 Part A (screener, not a diagnosis)", () => {
  it("six questions; the marked range starts at Sometimes for 1 to 3 and Often for 4 to 6", () => {
    expect(ASRS_QUESTIONS.map((q) => q.marked_from)).toEqual([2, 2, 2, 3, 3, 3]);
    expect(scoreAsrs([2, 2, 2, 2, 2, 2])).toEqual({ marked: 3, at_threshold: false });
    expect(scoreAsrs([2, 2, 2, 3, 0, 0])).toEqual({ marked: 4, at_threshold: true });
    expect(scoreAsrs([4, 4, 4, 4, 4, 4]).marked).toBe(6);
  });

  it("every answer is required and in range", () => {
    expect(validAnswers([0, 1, 2, 3, 4, 0])).toEqual([0, 1, 2, 3, 4, 0]);
    expect(validAnswers([0, 1, 2])).toBeNull();
    expect(validAnswers([0, 1, 2, 3, 5, 0])).toBeNull();
    expect(validAnswers("x")).toBeNull();
  });

  it("the line always says screener, not a diagnosis, and never diagnoses", () => {
    for (const n of [0, 3, 4, 6]) {
      const l = asrsLine(n, "December 7, 2026");
      expect(l).toMatch(/Screener, not a diagnosis\.$/);
      expect(l).not.toMatch(/you have ADHD|diagnosed|disorder|—/i);
    }
  });

  it("stored only encrypted; shown on the summary and in the text file", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    const r = await asrs(e, { answers: [3, 3, 2, 3, 1, 1] });
    expect(r.body).toMatchObject({ marked: 4, at_threshold: true, saved: true });
    const row = await e.DB.prepare(`SELECT result_enc FROM screener_results`).first<{ result_enc: string }>();
    expect(row!.result_enc).not.toMatch(/marked|answers|\[3/);
    expect((await asrs(e)).body.latest).toMatchObject({ marked: 4 });
    const page = (await (await summary(e, "/api/summary?days=30")).json()) as any;
    expect(page.screener).toMatch(/^ASRS v1\.1 Part A, .*: 4 of 6 answers in the marked range\. .*Screener, not a diagnosis\.$/);
    const file = await summary(e, "/api/summary/export?days=90");
    expect(file.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(file.headers.get("content-disposition")).toMatch(/^attachment; filename="uncover-clinician-summary-2026-12-07\.txt"$/);
    const text = await file.text();
    expect(text).toMatch(/^Patterns for a clinician\n/);
    expect(text).toMatch(/\nScreener\n- ASRS v1\.1 Part A/);
    expect(text).toMatch(/Not a diagnosis\./);
  });

  it("without a key: the result shows once and nothing is stored; the file says what is missing", async () => {
    const e = env();
    expect((await asrs(e, { answers: [0, 0, 0, 0, 0, 0] })).body).toMatchObject({ marked: 0, saved: false });
    expect(await e.DB.prepare(`SELECT COUNT(*) AS n FROM screener_results`).first()).toEqual({ n: 0 });
    expect((await asrs(e)).body).toEqual({ latest: null, can_save: false });
    const text = await (await summary(e, "/api/summary/export")).text();
    expect(text).not.toMatch(/Screener\n/);
    expect(text).toMatch(/Some patterns are missing/);
    expect((await asrs(e, { answers: [1] })).status).toBe(400);
    expect((await summary(e, "/api/summary/export?days=7")).status).toBe(400);
  });

  it("the text file holds the same sections as the page", () => {
    const t = summaryText({ from: "2026-11-08", to: "2026-12-07", sections: [{ title: "Anger", lines: ["a", "b"] }], note: "Note.", complete: true, screener: null });
    expect(t).toBe("Patterns for a clinician\nNovember 8, 2026 to December 7, 2026\n\nAnger\n- a\n- b\n\nNote.\n");
  });
});
