import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONFIRM_PHRASE, LOCAL_CONFIG, PROD_DB, confirmationOk, deployPlan, gatesPassedFor, main, missingSecrets,
  productionConfig, secretNames, treeClean,
} from "../scripts/deploy-production";
import { backupPath, envConfig } from "../scripts/deploy-common";
import { EVENING_CRON } from "../src/push/evening";

const base = readFileSync(join(__dirname, "..", "wrangler.toml"), "utf8");
const ID = "3f2a9c1e-1111-4222-8333-944455556666";
const SHA = "a".repeat(40);

/** Text of one [section] up to the next header (the header itself excluded). */
function section(toml: string, header: string): string {
  const start = toml.indexOf(`\n${header}\n`);
  if (start < 0) throw new Error(`${header} missing`);
  const body = toml.slice(start + header.length + 2);
  const next = body.search(/^\[/m);
  return next < 0 ? body : body.slice(0, next);
}

describe("wrangler.toml environments", () => {
  it("production mirrors preview: own name, vars, AI, D1 placeholder, both crons", () => {
    expect(section(base, "[env.production]")).toContain('name = "uncover-api-production"');
    expect(section(base, "[env.production.vars]")).toContain('ENVIRONMENT = "production"');
    expect(section(base, "[env.production.ai]")).toContain('binding = "AI"');
    const db = section(base, "[[env.production.d1_databases]]");
    expect(db).toContain(`database_name = "${PROD_DB}"`);
    expect(db).toContain('database_id = "00000000-0000-0000-0000-000000000000"');
    expect(db).toContain('migrations_dir = "migrations"');
  });

  it("top-level ENVIRONMENT stays unscoped (a deploy without --env must still ask for sign-in)", () => {
    expect(section("\n" + base.slice(base.indexOf("[vars]")), "[vars]")).toContain('ENVIRONMENT = "unscoped"');
  });

  it("preview and production run the daily job and the evening cron that scheduled() expects", () => {
    for (const h of ["[triggers]", "[env.preview.triggers]", "[env.production.triggers]"]) {
      const crons = section(base, h);
      expect(crons).toContain(`"${EVENING_CRON}"`);
      expect(crons).toContain('"17 7 * * *"');
    }
  });

  it("the production route stays off until Evan picks it", () => {
    expect(section(base, "[env.production]")).not.toMatch(/^routes\s*=/m);
  });
});

describe("production deploy guards", () => {
  it("accepts only the exact confirmation phrase", () => {
    expect(confirmationOk(CONFIRM_PHRASE)).toBe(true);
    expect(confirmationOk(`  ${CONFIRM_PHRASE}\n`)).toBe(true);
    expect(confirmationOk("yes")).toBe(false);
    expect(confirmationOk("Deploy uncover to production")).toBe(false);
    expect(confirmationOk("deploy uncover to production now")).toBe(false);
    expect(confirmationOk("")).toBe(false);
    expect(confirmationOk(undefined)).toBe(false);
  });

  it("needs a clean tree", () => {
    expect(treeClean("")).toBe(true);
    expect(treeClean(" M src/index.ts\n")).toBe(false);
    expect(treeClean("?? notes.txt\n")).toBe(false);
  });

  it("finds missing required secrets by name only", () => {
    const names = secretNames(JSON.stringify([{ name: "ENCRYPTION_KEY", type: "secret_text" }]));
    expect(names).toEqual(["ENCRYPTION_KEY"]);
    expect(missingSecrets(names)).toEqual(["APP_PASSWORD"]);
    expect(missingSecrets(["APP_PASSWORD", "ENCRYPTION_KEY"])).toEqual([]);
    expect(() => secretNames("{}")).toThrow();
    expect(() => secretNames("[{}]")).toThrow();
  });

  it("gates marker must match HEAD's tree", () => {
    const trees: Record<string, string> = { [SHA]: "tree1" };
    const treeOf = (s: string) => trees[s] ?? null;
    expect(gatesPassedFor(`${SHA}\n`, "tree1", treeOf)).toBe(true);
    expect(gatesPassedFor(SHA, "tree2", treeOf)).toBe(false);
    expect(gatesPassedFor("b".repeat(40), "tree1", treeOf)).toBe(false);
    expect(gatesPassedFor(null, "tree1", treeOf)).toBe(false);
    expect(gatesPassedFor("not a sha", "tree1", treeOf)).toBe(false);
  });

  it("backs up the database before migrations, then deploys, all on production", () => {
    const plan = deployPlan("backups/production-x.sql");
    expect(plan.map((c) => c.slice(0, 3).join(" "))).toEqual(["d1 export uncover-production", "d1 migrations apply", "deploy --env production"]);
    for (const cmd of plan) {
      expect(cmd).toContain("production");
      expect(cmd).toContain(LOCAL_CONFIG);
      expect(cmd).not.toContain("preview");
    }
    expect(plan[0]).toEqual(expect.arrayContaining(["--remote", "--output", "backups/production-x.sql"]));
  });

  it("refuses arguments, so it cannot target another environment", async () => {
    expect(await main(["--env", "preview"], {})).toBe(1);
  });

  it("fills only the production D1 id; Access vars only when both are set", () => {
    const out = productionConfig(base, ID, {});
    const [beforeProd, prod] = out.split("[env.production]");
    expect(beforeProd).not.toContain(ID);
    expect(prod).toContain(`database_id = "${ID}"`);
    expect(out).not.toContain("ACCESS_AUD =");
    const withAccess = productionConfig(base, ID, { ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com", ACCESS_AUD: "aud" });
    expect(withAccess).toMatch(/\[env\.production\.vars\]\nACCESS_TEAM_DOMAIN = "t\.cloudflareaccess\.com"\nACCESS_AUD = "aud"/);
    expect(() => productionConfig(base, "00000000-0000-0000-0000-000000000000", {})).toThrow();
  });
});

describe("deploy helpers", () => {
  it("names backups by environment, UTC time and commit, inside backups/", () => {
    expect(backupPath("preview", new Date("2026-12-11T07:17:05.123Z"), SHA)).toBe("backups/preview-20261211T071705Z-aaaaaaa.sql");
  });

  it("refuses a D1 block that names another database", () => {
    expect(() => envConfig(base, { envName: "production", dbName: "uncover-preview", dbId: ID, generatedBy: "t" })).toThrow();
  });
});
