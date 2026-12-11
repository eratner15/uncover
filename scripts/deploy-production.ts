// Production deploy. Cloudflare only. Evan runs this by hand. No agent and no nightly run calls it.
// Run: npm run deploy:production
//
// Guards (each one stops the deploy, nothing is changed in Cloudflare until all pass):
//  1. No arguments (no way to pick another environment).
//  2. Branch is main, and the working tree is clean (no changes, no untracked files).
//  3. `npm run gates` passed on this code: .gates-passed (written by scripts/gates.sh) names HEAD,
//     or a commit with the same tree. Then typecheck and unit tests run again here.
//  4. The production D1 database "uncover-production" exists (the script does not create it).
//  5. The required Worker secrets exist (names only, from `wrangler secret list`; values are never read).
//  6. You type the exact phrase "deploy uncover to production" (or set DEPLOY_CONFIRM to it).
// Then:
//  7. Write wrangler.production.local.toml (git-ignored) with the real D1 id (and Access vars if set).
//  8. Export the production database to backups/ (git-ignored). Stop if the export fails.
//  9. Apply D1 migrations. 10. Deploy the Worker with --env production.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { BACKUP_DIR, backupPath, envConfig, exportArgs, migrateArgs } from "./deploy-common.ts";

export const PROD_DB = "uncover-production";
export const PROD_ENV = "production";
export const LOCAL_CONFIG = "wrangler.production.local.toml";
export const GATES_MARKER = ".gates-passed";
export const CONFIRM_PHRASE = "deploy uncover to production";
/** Without these the app cannot sign anyone in or read encrypted data. */
export const REQUIRED_SECRETS = ["ENCRYPTION_KEY", "APP_PASSWORD"] as const;
/** Features stay off without these. The deploy warns but goes on. */
export const OPTIONAL_SECRETS = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const;

/** Exact match only (surrounding spaces and the line end are ignored). */
export function confirmationOk(input: string | undefined): boolean {
  return (input ?? "").trim() === CONFIRM_PHRASE;
}

/** `git status --porcelain` output is empty: no staged, unstaged or untracked changes. */
export function treeClean(porcelain: string): boolean {
  return porcelain.trim() === "";
}

/** Names from `wrangler secret list --format json` ([{ name, type }]). Throws on output that is not that shape. */
export function secretNames(listJson: string): string[] {
  const parsed = JSON.parse(listJson) as unknown;
  if (!Array.isArray(parsed)) throw new Error("wrangler secret list did not return a list");
  return parsed.map((s) => {
    const name = (s as { name?: unknown })?.name;
    if (typeof name !== "string") throw new Error("wrangler secret list entry has no name");
    return name;
  });
}

export function missingSecrets(names: string[], wanted: readonly string[] = REQUIRED_SECRETS): string[] {
  return wanted.filter((w) => !names.includes(w));
}

/**
 * The gates passed on this code when the marker names a commit whose tree equals HEAD's tree
 * (the same commit, or a merge into main that changed nothing). `treeOf` returns null for an unknown commit.
 */
export function gatesPassedFor(marker: string | null, headTree: string, treeOf: (sha: string) => string | null): boolean {
  const sha = (marker ?? "").trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) return false;
  const tree = treeOf(sha);
  return tree !== null && tree === headTree;
}

/** The Cloudflare commands the deploy runs after all guards pass, in order. Backup comes before migrations. */
export function deployPlan(backup: string): string[][] {
  return [
    exportArgs(PROD_DB, PROD_ENV, LOCAL_CONFIG, backup),
    migrateArgs(PROD_DB, PROD_ENV, LOCAL_CONFIG),
    ["deploy", "--env", PROD_ENV, "-c", LOCAL_CONFIG],
  ];
}

export function productionConfig(base: string, dbId: string, env: Record<string, string | undefined>): string {
  const vars: Record<string, string> = {};
  const team = env.ACCESS_TEAM_DOMAIN?.trim(), aud = env.ACCESS_AUD?.trim();
  if (team && aud) Object.assign(vars, { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud });
  return envConfig(base, { envName: PROD_ENV, dbName: PROD_DB, dbId, vars, generatedBy: "scripts/deploy-production.ts" });
}

function wrangler(args: string[], opts: { capture?: boolean } = {}): string {
  const out = execFileSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    stdio: ["ignore", opts.capture ? "pipe" : "inherit", "inherit"],
  });
  return out ?? "";
}

const git = (args: string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();

function treeOf(sha: string): string | null {
  try {
    return git(["rev-parse", `${sha}^{tree}`]);
  } catch {
    return null;
  }
}

async function readConfirmation(env: Record<string, string | undefined>): Promise<string> {
  if (env.DEPLOY_CONFIRM !== undefined) return env.DEPLOY_CONFIRM;
  if (!process.stdin.isTTY) return "";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(`Type "${CONFIRM_PHRASE}" to go on: `);
  } finally {
    rl.close();
  }
}

export async function main(argv: string[], env: Record<string, string | undefined>): Promise<number> {
  if (argv.length) {
    console.error("deploy-production takes no arguments. It only deploys the production environment.");
    return 1;
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  process.chdir(root);

  // 2. main and clean.
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== "main") {
    console.error(`Refusing to deploy: branch is ${branch}. Production deploys only from main.`);
    return 1;
  }
  if (!treeClean(git(["status", "--porcelain"]))) {
    console.error("Refusing to deploy: the working tree has changes or untracked files. Commit or remove them first.");
    return 1;
  }

  // 3. Gates passed on this code, then a fast re-check.
  const marker = existsSync(GATES_MARKER) ? readFileSync(GATES_MARKER, "utf8") : null;
  if (!gatesPassedFor(marker, git(["rev-parse", "HEAD^{tree}"]), treeOf)) {
    console.error("Refusing to deploy: no gates pass for this commit. Run `npm run gates` on main with a clean tree, then run this again.");
    return 1;
  }
  try {
    execFileSync("npm", ["run", "typecheck"], { stdio: "inherit" });
    execFileSync("npx", ["vitest", "run"], { stdio: "inherit" });
  } catch {
    console.error("Refusing to deploy: typecheck or unit tests failed.");
    return 1;
  }

  // 4. Production database must exist.
  const list = JSON.parse(wrangler(["d1", "list", "--json"], { capture: true })) as Array<{ name: string; uuid: string }>;
  const dbId = list.find((d) => d.name === PROD_DB)?.uuid;
  if (!dbId) {
    console.error(`Refusing to deploy: D1 database ${PROD_DB} does not exist. Create it on purpose first: npx wrangler d1 create ${PROD_DB}`);
    return 1;
  }
  writeFileSync(LOCAL_CONFIG, productionConfig(readFileSync("wrangler.toml", "utf8"), dbId, env));

  // 5. Secret names only. The values never leave Cloudflare.
  let names: string[];
  try {
    names = secretNames(wrangler(["secret", "list", "--env", PROD_ENV, "-c", LOCAL_CONFIG, "--format", "json"], { capture: true }));
  } catch {
    console.error("Refusing to deploy: could not list the production Worker secrets. If the Worker does not exist yet, set the secrets first:");
    for (const s of REQUIRED_SECRETS) console.error(`  npx wrangler secret put ${s} --env ${PROD_ENV}`);
    return 1;
  }
  const missing = missingSecrets(names);
  if (missing.length) {
    console.error(`Refusing to deploy: missing Worker secrets ${missing.join(", ")}. Set each one with: npx wrangler secret put <NAME> --env ${PROD_ENV}`);
    return 1;
  }
  const optional = missingSecrets(names, OPTIONAL_SECRETS);
  if (optional.length) console.log(`note: optional secrets not set: ${optional.join(", ")}. Those features stay off.`);

  // 6. Typed confirmation, last, so the person sees every check pass first.
  if (!confirmationOk(await readConfirmation(env))) {
    console.error(`Refusing to deploy: the confirmation did not match "${CONFIRM_PHRASE}". Nothing changed.`);
    return 1;
  }

  // 8 to 10. Backup, then migrations, then deploy.
  mkdirSync(BACKUP_DIR, { recursive: true });
  const backup = backupPath(PROD_ENV, new Date(), git(["rev-parse", "HEAD"]));
  const [exportCmd, ...rest] = deployPlan(backup);
  wrangler(exportCmd!);
  if (!existsSync(backup)) {
    console.error(`Stopped: the D1 export did not write ${backup}. Migrations not applied. Nothing deployed.`);
    return 1;
  }
  console.log(`backup: ${backup}`);
  for (const cmd of rest) wrangler(cmd);
  console.log(`deployed: ${PROD_ENV} (commit ${git(["rev-parse", "--short", "HEAD"])})`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2), process.env).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(`deploy-production failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
