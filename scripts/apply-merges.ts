// Run the app's merge finder on the preview database and, with --apply, accept chosen groups.
//   npx vite-node scripts/apply-merges.ts                 dry run: list plain suggestions
//   npx vite-node scripts/apply-merges.ts -- --apply '<json>' accept groups by suggested name:
//       '[{"group":"Research pipeline","name":"LCS research desk","keep":"lcs-research-outputs","drop":["lcs-operations-automation"]}]'
// Every merge can be undone in the app (Uncover > Merge threads > Undo).
import { handleBuild } from "../src/build";
import { remoteD1 } from "./remote-d1";

const env = { DB: remoteD1(), ENVIRONMENT: "preview" } as any;
const call = async (path: string, body?: unknown) => {
  const req = new Request(`https://x${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleBuild(req, env, new URL(`https://x${path}`)))!;
  return { status: r.status, body: (await r.json()) as any };
};

const applyArg = process.argv.indexOf("--apply");
let view = (await call("/api/merge")).body;
if (!view.suggestions.length) view = (await call("/api/merge/suggest", { deep: false })).body;
for (const g of view.suggestions) console.log(`#${g.id} ${g.name}: ${g.members.map((m: any) => `${m.name} [${m.status}]`).join(", ")}`);
for (const g of view.merged) console.log(`merged #${g.id} ${g.name}: ${g.members.map((m: any) => m.name).join(", ")}`);
if (applyArg < 0) process.exit(0);

const slugs = new Map<string, number>();
for (const r of (await env.DB.prepare(`SELECT id, slug FROM threads`).all()).results) slugs.set(r.slug, r.id);
const plan = JSON.parse(process.argv[applyArg + 1] ?? "[]") as Array<{ group: string; name: string; keep?: string; drop?: string[] }>;
for (const p of plan) {
  const g = view.suggestions.find((s: any) => s.name === p.group);
  if (!g) { console.log(`skip: no suggestion named ${p.group}`); continue; }
  const drop = new Set((p.drop ?? []).map((s) => slugs.get(s)));
  const members = g.members.map((m: any) => m.id).filter((id: number) => !drop.has(id));
  const r = await call(`/api/merge/${g.id}/accept`, { name: p.name, keep: p.keep ? slugs.get(p.keep) : undefined, members });
  console.log(r.status === 200 ? `merged: ${p.name} (${members.length} threads)` : `failed: ${p.group}: ${JSON.stringify(r.body)}`);
}
