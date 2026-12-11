// Self-improvement job (BUILD_LOOP.md section 6; docs/SELF_IMPROVEMENT.md). Reads real usage signals and prints the
// plan (at most 2 changes, with evidence and a metric) as markdown for docs/IMPROVEMENT_LOG.md and the pull request.
//   npx vite-node scripts/improve.ts                  preview D1 (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
//   npx vite-node scripts/improve.ts --json     the raw signals too
//   npx vite-node scripts/improve.ts --signals file.json   a signals file (for example built from
//                                                                            the queries in docs/SELF_IMPROVEMENT.md)
// It reads only. It never writes to the database and never deploys.
import { readFileSync } from "node:fs";
import { planImprovements, planMarkdown, type ImproveSignals } from "../src/shared/improve";

const args = process.argv.slice(2);
const file = args.includes("--signals") ? args[args.indexOf("--signals") + 1] : null;
let signals: ImproveSignals;
if (file) signals = JSON.parse(readFileSync(file, "utf8")) as ImproveSignals;
else {
  const { remoteD1 } = await import("./remote-d1");
  const { gatherImproveSignals } = await import("../src/improve");
  signals = await gatherImproveSignals({ DB: remoteD1(), ENVIRONMENT: "preview", ENCRYPTION_KEY: process.env.ENCRYPTION_KEY } as never, new Date());
}
const plan = planImprovements(signals);
console.log(planMarkdown(signals, plan, new Date().toISOString().slice(0, 10)));
if (args.includes("--json")) console.log(JSON.stringify({ signals, plan }, null, 2));
