// Make a VAPID key pair for web push and store it as Worker secrets. The private key is never printed or written to disk.
//
//   npm run vapid:secrets                    # preview Worker (uncover-api-preview)
//   npm run vapid:secrets -- --env production   # production Worker (uncover-api-production)
//   npm run vapid:secrets -- --rotate        # replace existing keys (every phone must turn notifications on again)
//
// Needs a wrangler login (npx wrangler login) or CLOUDFLARE_API_TOKEN. Note: `wrangler secret put` makes a new
// Worker version with the current deployed code; it does not deploy this branch.
import { spawnSync } from "node:child_process";
import { generateVapidKeys } from "../src/push/webpush.ts";

const args = process.argv.slice(2);
const envIdx = args.indexOf("--env");
const target = envIdx >= 0 ? args[envIdx + 1] : "preview";
const rotate = args.includes("--rotate");
if (target !== "preview" && target !== "production") {
  console.error('Use --env preview or --env production.');
  process.exit(1);
}
// Both are named wrangler environments: uncover-api-preview and uncover-api-production (wrangler.toml).
const envArgs = ["--env", target];

function wrangler(extra: string[], input?: string) {
  return spawnSync("npx", ["wrangler", ...extra, ...envArgs], { input, encoding: "utf8", stdio: input === undefined ? ["ignore", "pipe", "pipe"] : ["pipe", "pipe", "pipe"] });
}

const list = wrangler(["secret", "list", "--format", "json"]);
if (list.status !== 0) {
  console.error("Could not list secrets. Run `npx wrangler login` first.\n" + (list.stderr || "").slice(0, 500));
  process.exit(2);
}
const existing = new Set((JSON.parse(list.stdout || "[]") as Array<{ name: string }>).map((s) => s.name));
if (existing.has("VAPID_PRIVATE_KEY") && !rotate) {
  console.log(`VAPID keys already set on ${target}. Nothing changed. Use --rotate to replace them.`);
  process.exit(0);
}

const keys = await generateVapidKeys();
for (const [name, value] of [
  ["VAPID_PUBLIC_KEY", keys.publicKey],
  ["VAPID_PRIVATE_KEY", keys.privateKey],
] as const) {
  const r = wrangler(["secret", "put", name], value);
  if (r.status !== 0) {
    console.error(`Failed to set ${name}:\n${(r.stderr || "").slice(0, 500)}`);
    process.exit(3);
  }
  console.log(`Set ${name} on ${target}.`);
}
console.log(`Public key (safe to share): ${keys.publicKey}`);
if (rotate) console.log("Keys rotated. On the iPhone: Settings in Uncover, turn notifications off and on.");
