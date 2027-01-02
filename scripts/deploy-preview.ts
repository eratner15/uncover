// Preview deploy. Cloudflare only. Never production.
// Run: npm run deploy:preview:full   (needs the env vars below; the nightly run calls this)
//
// Steps:
//  1. Refuse any argument (no way to pick another environment).
//  1b. If ACCESS_TEAM_DOMAIN or ACCESS_AUD is missing, read them from the live preview Worker's
//      plain-text vars (Cloudflare API). They are not secrets. The nightly run needs only the token.
//  2. Check credentials. If any are missing, print which ones and exit 2 ("skipped"), not 1.
//     Then refuse unresolved merge conflicts, and refuse on the main branch.
//  3. Find or create the D1 database "uncover-preview".
//  4. Write wrangler.preview.local.toml (git-ignored) with the real D1 id and the Access vars.
//  5. Export the preview database to backups/ (git-ignored), then apply D1 migrations.
//  6. Push the Worker secrets that are present in the environment (never printed).
//  7. Deploy the Worker with --env preview.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKUP_DIR, backupPath, envConfig, exportArgs, migrateArgs } from "./deploy-common.ts";

export const PREVIEW_DB = "uncover-preview";
export const PREVIEW_ENV = "preview";
export const LOCAL_CONFIG = "wrangler.preview.local.toml";
export const REQUIRED = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] as const;
export const SECRETS = ["ANTHROPIC_API_KEY", "ENCRYPTION_KEY", "GITHUB_TOKEN"] as const;

/**
 * True when a secret value has the expected shape. Cloud sessions can hold proxy placeholders
 * (for example a short "proxy..." GITHUB_TOKEN); pushing one would break the Worker. Never logs the value.
 */
export function looksReal(name: (typeof SECRETS)[number], value: string): boolean {
  const v = value.trim();
  if (name === "ANTHROPIC_API_KEY") return v.startsWith("sk-ant-") && v.length > 40;
  if (name === "GITHUB_TOKEN") return /^(ghp_|github_pat_|gho_|ghs_)/.test(v) && v.length >= 30;
  if (name === "ENCRYPTION_KEY") {
    try {
      return atob(v).length === 32;
    } catch {
      return false;
    }
  }
  return false;
}
export const PREVIEW_WORKER = "uncover-api-preview";
const ACCESS_VARS = ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] as const;

/** The Access values from a Worker settings "bindings" list. Only plain_text bindings count. */
export function accessFromBindings(bindings: Array<{ type?: string; name?: string; text?: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of bindings) {
    if (b.type === "plain_text" && b.name && (ACCESS_VARS as readonly string[]).includes(b.name) && b.text?.trim()) out[b.name] = b.text.trim();
  }
  return out;
}

/**
 * Fill missing Access vars from the live preview Worker. Returns a new env; never prints a value.
 * Leaves env as is when the Cloudflare credentials are missing or the API call fails.
 */
export async function withLiveAccess(
  env: Record<string, string | undefined>,
  fetchFn: typeof fetch = fetch,
): Promise<Record<string, string | undefined>> {
  if (ACCESS_VARS.every((k) => env[k]?.trim())) return env;
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (!token || !account) return env;
  try {
    const r = await fetchFn(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${PREVIEW_WORKER}/settings`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!r.ok) {
      console.log(`access vars: could not read ${PREVIEW_WORKER} settings (HTTP ${r.status})`);
      return env;
    }
    const j = (await r.json()) as { result?: { bindings?: Array<{ type?: string; name?: string; text?: string }> } };
    const found = accessFromBindings(j.result?.bindings ?? []);
    const next = { ...env };
    for (const k of ACCESS_VARS) {
      if (!next[k]?.trim() && found[k]) {
        next[k] = found[k];
        console.log(`access vars: ${k} read from the live ${PREVIEW_WORKER}`);
      }
    }
    return next;
  } catch {
    console.log(`access vars: could not reach the Cloudflare API`);
    return env;
  }
}

export function missingVars(env: Record<string, string | undefined>): string[] {
  return REQUIRED.filter((k) => !env[k]?.trim());
}

/**
 * Rewrite wrangler.toml for the preview deploy:
 *  - the placeholder id in [[env.preview.d1_databases]] becomes the real id,
 *  - ACCESS_TEAM_DOMAIN and ACCESS_AUD go into [env.preview.vars].
 * Throws if the expected sections are not there, so a changed wrangler.toml cannot deploy by accident.
 */
export function previewConfig(base: string, dbId: string, teamDomain: string, aud: string): string {
  return envConfig(base, {
    envName: PREVIEW_ENV,
    dbName: PREVIEW_DB,
    dbId,
    vars: { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUD: aud },
    generatedBy: "scripts/deploy-preview.ts",
  });
}

function wrangler(args: string[], opts: { input?: string; capture?: boolean } = {}): string {
  const out = execFileSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    input: opts.input,
    stdio: [opts.input !== undefined ? "pipe" : "ignore", opts.capture ? "pipe" : "inherit", "inherit"],
  });
  return out ?? "";
}

function findDb(): string | null {
  const list = JSON.parse(wrangler(["d1", "list", "--json"], { capture: true })) as Array<{ name: string; uuid: string }>;
  return list.find((d) => d.name === PREVIEW_DB)?.uuid ?? null;
}

function currentBranch(): string {
  return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
}

/** Files with unmerged paths or conflict markers. A conflicted tree once went live with broken CSS (2026-12-05). */
export function unresolved(): string[] {
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const unmerged = git(["diff", "--name-only", "--diff-filter=U"]).split("\n").filter(Boolean);
  let marked: string[] = [];
  try {
    marked = git(["grep", "-lE", "^(<<<<<<< |>>>>>>> )", "--", "src", "web/src", "web/public", "migrations", "scripts"]).split("\n").filter(Boolean);
  } catch {
    /* git grep exits 1 when nothing matches */
  }
  return [...new Set([...unmerged, ...marked])];
}

export function main(argv: string[], env: Record<string, string | undefined>): number {
  if (argv.length) {
    console.error("deploy-preview takes no arguments. It only deploys the preview environment.");
    return 1;
  }
  const missing = missingVars(env);
  if (missing.length) {
    console.log(`skipped: missing ${missing.join(", ")}. Nothing deployed.`);
    return 2;
  }
  const conflicts = unresolved();
  if (conflicts.length) {
    console.error(`Refusing to deploy: unresolved merge conflicts in ${conflicts.join(", ")}. Resolve them first.`);
    return 1;
  }
  const branch = currentBranch();
  if (branch === "main") {
    console.error("Refusing to deploy from main. Deploy previews from nightly/* or feature branches.");
    return 1;
  }

  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  process.chdir(root);

  let dbId = findDb();
  if (!dbId) {
    wrangler(["d1", "create", PREVIEW_DB]);
    dbId = findDb();
    if (!dbId) throw new Error(`could not create ${PREVIEW_DB}`);
  }

  const cfg = previewConfig(readFileSync("wrangler.toml", "utf8"), dbId, env.ACCESS_TEAM_DOMAIN!, env.ACCESS_AUD!);
  writeFileSync(LOCAL_CONFIG, cfg);

  // Back up the database before any migration (0038 drops and rebuilds a table). Stop if the export fails.
  mkdirSync(BACKUP_DIR, { recursive: true });
  const backup = backupPath(PREVIEW_ENV, new Date(), execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }));
  wrangler(exportArgs(PREVIEW_DB, PREVIEW_ENV, LOCAL_CONFIG, backup));
  if (!existsSync(backup)) throw new Error(`D1 export did not write ${backup}. Migrations not applied.`);
  console.log(`backup: ${backup}`);

  wrangler(migrateArgs(PREVIEW_DB, PREVIEW_ENV, LOCAL_CONFIG));

  // Deploy first so the Worker exists, then add secrets (secret put needs an existing Worker).
  wrangler(["deploy", "--env", PREVIEW_ENV, "-c", LOCAL_CONFIG]);
  for (const name of SECRETS) {
    const value = env[name];
    if (!value) {
      console.log(`secret ${name}: not set in this run, left as is`);
      continue;
    }
    if (!looksReal(name, value)) {
      console.log(`secret ${name}: value does not look real (placeholder?), not pushed`);
      continue;
    }
    wrangler(["secret", "put", name, "--env", PREVIEW_ENV, "-c", LOCAL_CONFIG], { input: value });
  }
  console.log(`deployed: ${PREVIEW_ENV} (branch ${branch})`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2), await withLiveAccess(process.env)));
}
