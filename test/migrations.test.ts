import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { makeD1 } from "./d1";

const SPEC_TABLES = [
  "beliefs", "threads", "thread_events", "idea_inbox", "tools_registry", "checkins", "evening_reviews",
  "wins", "transitions", "thought_records", "calm_sessions", "experiments", "playbook", "coach_notebook",
  "voice_notes", "onboarding_progress", "friction_metrics", "time_allocation", "run_log",
];

describe("D1 migrations", () => {
  const db = makeD1();
  const tables = (db.raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name);

  it("creates every table in MASTER_PROMPT.md section 6", () => {
    for (const t of SPEC_TABLES) expect(tables).toContain(t);
    expect(tables).toContain("repos");
    expect(tables).toContain("connector_health");
  });

  it("gives every table created_at and updated_at", () => {
    for (const t of tables.filter((t) => !t.startsWith("sqlite_"))) {
      const cols = (db.raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
      expect(cols, t).toContain("created_at");
      expect(cols, t).toContain("updated_at");
    }
  });

  it("stores thought records, mood fields and transcripts only as ciphertext columns", () => {
    const cols = (t: string) => (db.raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    for (const c of ["situation", "automatic_thought", "emotion", "balanced_thought", "intensity_before", "intensity_after"]) {
      expect(cols("thought_records")).toContain(`${c}_enc`);
      expect(cols("thought_records")).not.toContain(c);
    }
    expect(cols("checkins")).toContain("mood_enc");
    expect(cols("checkins")).not.toContain("mood");
    expect(cols("calm_sessions")).toEqual(expect.arrayContaining(["mood_before_enc", "mood_after_enc"]));
    expect(cols("voice_notes")).toEqual(expect.arrayContaining(["transcript_enc", "parsed_json_enc"]));
  });

  it("seeds 37 threads, all status unknown", () => {
    const n = db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get() as { n: number };
    expect(n.n).toBe(37);
    const notUnknown = db.raw.prepare("SELECT COUNT(*) AS n FROM threads WHERE status != 'unknown'").get() as { n: number };
    expect(notUnknown.n).toBe(0);
    const byDomain = db.raw.prepare("SELECT domain, COUNT(*) AS n FROM threads GROUP BY domain ORDER BY domain").all();
    expect(byDomain.map((r) => ({ ...r }))).toEqual([
      { domain: "Cafecito", n: 14 },
      { domain: "Joy+Revenue", n: 11 },
      { domain: "LCS", n: 7 },
      { domain: "Personal", n: 5 },
    ]);
  });

  it("seeds beliefs with every confidence level and no confirmed beliefs before onboarding", () => {
    const rows = db.raw.prepare("SELECT confidence, COUNT(*) AS n FROM beliefs GROUP BY confidence").all() as { confidence: string; n: number }[];
    const m = Object.fromEntries(rows.map((r) => [r.confidence, r.n]));
    expect(m.stated).toBeGreaterThan(10);
    expect(m.inferred).toBe(2);
    expect(m.unknown).toBeGreaterThan(5);
    const confirmed = db.raw.prepare("SELECT COUNT(*) AS n FROM beliefs WHERE status='confirmed'").get() as { n: number };
    expect(confirmed.n).toBe(0);
  });

  it("links every seeded repo to a real thread", () => {
    const orphan = db.raw.prepare("SELECT full_name FROM repos WHERE thread_id IS NULL").all();
    expect(orphan).toEqual([]);
  });

  it("seed migration is idempotent", () => {
    const sql = require("node:fs").readFileSync(require("node:path").join(__dirname, "../migrations/0002_seed.sql"), "utf8");
    db.raw.exec(sql);
    const n = db.raw.prepare("SELECT COUNT(*) AS n FROM threads").get() as { n: number };
    expect(n.n).toBe(37);
  });

  it("rejects values outside the enums", () => {
    expect(() => db.raw.exec("INSERT INTO beliefs (subject, statement, confidence) VALUES ('self','x','maybe')")).toThrow();
    expect(() => db.raw.exec("INSERT INTO threads (slug, name, domain) VALUES ('x','x','Other')")).toThrow();
  });

  it("generated files match their sources", () => {
    expect(() => execFileSync("node", ["--experimental-strip-types", "--no-warnings", "scripts/gen.ts", "--check"], { stdio: "pipe" })).not.toThrow();
  });
});
