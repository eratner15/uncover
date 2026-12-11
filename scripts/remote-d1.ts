// A small D1Database adapter over the Cloudflare D1 HTTP API, so scripts can run the app's own code
// against the preview database. Reads CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from the environment
// (never printed). Preview only: the database id comes from the [env.preview] block.
import { readFileSync } from "node:fs";

export function previewDatabaseId(): string {
  const toml = readFileSync(new URL("../wrangler.preview.local.toml", import.meta.url), "utf8");
  const block = toml.slice(toml.indexOf("[env.preview"));
  const m = /database_id\s*=\s*"([^"]+)"/.exec(block);
  if (!m) throw new Error("no preview database_id in wrangler.preview.local.toml");
  return m[1]!;
}

export function remoteD1(databaseId = previewDatabaseId()): D1Database {
  const token = process.env.CLOUDFLARE_API_TOKEN, account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set");
  const query = async (sql: string, params: unknown[]) => {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${databaseId}/query`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ sql, params }),
    });
    const j = (await res.json()) as any;
    if (!res.ok || !j.success) throw new Error(`D1 query failed (${res.status}): ${JSON.stringify(j.errors ?? j).slice(0, 300)}`);
    return j.result[0] as { results: any[]; meta: { last_row_id: number; changes: number } };
  };
  const stmt = (sql: string, params: unknown[] = []): any => ({
    bind: (...p: unknown[]) => stmt(sql, p),
    first: async (col?: string) => { const r = (await query(sql, params)).results[0] ?? null; return r && col ? r[col] : r; },
    all: async () => { const r = await query(sql, params); return { results: r.results, success: true, meta: r.meta }; },
    run: async () => { const r = await query(sql, params); return { results: [], success: true, meta: r.meta }; },
    _q: () => query(sql, params),
  });
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (stmts: any[]) => { const out = []; for (const s of stmts) out.push(await s._q()); return out; },
  } as unknown as D1Database;
}
