// Feedback loop, build side. Reads Evan's in-app notes from the preview D1 and marks them done.
//   npm run feedback                      list open and planned notes (newest first)
//   npm run feedback -- all               list every note
//   npm run feedback -- plan <id>         mark planned (you are working on it)
//   npm run feedback -- fix <id> "<one sentence for Evan>" [commit]
//   npm run feedback -- wontfix <id> "<why, one sentence>"
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Uses wrangler.preview.local.toml if present
// (written by deploy:preview:full), which holds the real preview D1 id.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const DB = "uncover-preview";
const cfg = existsSync("wrangler.preview.local.toml") ? ["-c", "wrangler.preview.local.toml"] : [];

function d1(sql: string): Array<Record<string, unknown>> {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", DB, "--remote", "--env", "preview", ...cfg, "--json", "--command", sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const parsed = JSON.parse(out) as Array<{ results: Array<Record<string, unknown>> }>;
  return parsed[0]?.results ?? [];
}

const q = (v: string): string => `'${v.replace(/'/g, "''")}'`;
const id = (v: string | undefined): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`bad id: ${v}`);
  return n;
};

const [cmd = "list", ...rest] = process.argv.slice(2);
const now = new Date().toISOString();
switch (cmd) {
  case "list":
  case "all": {
    const where = cmd === "all" ? "" : "WHERE status IN ('open','planned')";
    const rows = d1(`SELECT id, kind, status, screen, context, text, created_at FROM app_feedback ${where} ORDER BY id DESC LIMIT 200`);
    if (!rows.length) console.log("No open feedback.");
    for (const r of rows) console.log(`#${r.id} [${r.kind}/${r.status}] ${r.screen} ${r.context} (${String(r.created_at).slice(0, 16)})\n    ${r.text}`);
    break;
  }
  case "plan":
    d1(`UPDATE app_feedback SET status = 'planned', updated_at = ${q(now)} WHERE id = ${id(rest[0])}`);
    console.log(`#${rest[0]} planned`);
    break;
  case "fix": {
    const [n, resolution, commit] = rest;
    if (!resolution) throw new Error('fix needs a one-sentence resolution: fix <id> "<what changed>" [commit]');
    d1(`UPDATE app_feedback SET status = 'fixed', resolution = ${q(resolution)}, fixed_in = ${commit ? q(commit) : "NULL"}, resolved_at = ${q(now)}, updated_at = ${q(now)} WHERE id = ${id(n)}`);
    console.log(`#${n} fixed. Home shows it to Evan once.`);
    break;
  }
  case "wontfix": {
    const [n, why] = rest;
    if (!why) throw new Error('wontfix needs a reason: wontfix <id> "<why>"');
    d1(`UPDATE app_feedback SET status = 'wont_fix', resolution = ${q(why)}, resolved_at = ${q(now)}, updated_at = ${q(now)} WHERE id = ${id(n)}`);
    console.log(`#${n} closed as won't fix.`);
    break;
  }
  default:
    console.error(`unknown command: ${cmd}`);
    process.exit(1);
}
