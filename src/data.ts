// "Your data": export everything Evan entered, or delete it (Settings, "Your data" card).
//   GET  /api/export       JSON download of every user table. `_enc` columns are decrypted when ENCRYPTION_KEY is set.
//   POST /api/data/delete  body { confirm: "delete all my data" } (exact). Deletes rows, keeps the schema.
// Both routes sit behind sign-in (the gate in src/index.ts runs first). Decrypted text leaves only in the export
// response itself: it is never logged, cached or written back. run_log gets one row per action, with no content.
import { decryptField, importKey } from "./crypto";
import { writeRunLog } from "./runlog";
import type { Env } from "./env";

export const DELETE_PHRASE = "delete all my data";

/**
 * Internal tables: they hold nothing Evan entered, so they are not exported and not deleted.
 * - run_log: job and cost log (the budget cap reads it; the crisis protocol logs here with no content).
 * - login_attempts: sign-in rate limit (IP addresses).
 * - push_subscriptions: browser push endpoint and its auth secret. A secret, so never exported.
 * - push_log: the once-a-day push claim.
 * - connector_health: connector status and last errors.
 * - d1_migrations, sqlite_*, _cf_*: database bookkeeping.
 */
export const INTERNAL_TABLES: ReadonlySet<string> = new Set(["run_log", "login_attempts", "push_subscriptions", "push_log", "connector_health", "d1_migrations"]);

/** app_settings keys that are preferences, not data. Delete keeps them, so the evening ping still works. */
export const KEPT_SETTINGS = ["evening_time", "timezone", "evening_push", "transition_push"] as const;

const isInternal = (name: string): boolean =>
  INTERNAL_TABLES.has(name) || name.startsWith("sqlite_") || name.startsWith("_cf_") || name.startsWith("d1_");

const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const quote = (name: string): string => {
  if (!SAFE_NAME.test(name)) throw new Error(`Unsafe table name: ${name}`);
  return `"${name}"`;
};

/** Every user table, read from the schema so new tables are included without a code change. */
export async function userTables(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all<{ name: string }>();
  return results.map((r) => r.name).filter((n) => !isInternal(n) && SAFE_NAME.test(n));
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });

export interface ExportFile {
  app: "uncover";
  format: 1;
  exported_at: string;
  encryption: { key_set: boolean; decrypted: boolean; failed: number; note: string };
  not_included: string[];
  tables: Record<string, Array<Record<string, unknown>>>;
}

export async function buildExport(env: Env, now: Date = new Date()): Promise<ExportFile> {
  let key: CryptoKey | null = null;
  if (env.ENCRYPTION_KEY) key = await importKey(env.ENCRYPTION_KEY).catch(() => null);
  let failed = 0;
  const tables: ExportFile["tables"] = {};
  for (const name of await userTables(env.DB)) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${quote(name)}`).all<Record<string, unknown>>();
    const rows: Array<Record<string, unknown>> = [];
    for (const row of results) {
      if (!key) {
        rows.push({ ...row });
        continue;
      }
      const out: Record<string, unknown> = {};
      for (const [col, value] of Object.entries(row)) {
        if (!col.endsWith("_enc") || typeof value !== "string" || value === "") {
          out[col] = value;
          continue;
        }
        const base = col.slice(0, -4);
        try {
          out[base in row ? `${base}_decrypted` : base] = await decryptField(key, value);
        } catch {
          failed++;
          out[col] = value; // Keep the ciphertext rather than lose the field.
        }
      }
      rows.push(out);
    }
    tables[name] = rows;
  }
  const note = key
    ? failed
      ? `Encrypted fields are decrypted. ${failed} field(s) could not be decrypted and stay as ciphertext in their "_enc" column.`
      : 'Encrypted fields are decrypted. Each "_enc" column shows as the same name without "_enc".'
    : env.ENCRYPTION_KEY
      ? 'The encryption key on the server is not valid. Fields in "_enc" columns stay as ciphertext.'
      : 'The encryption key is not set on the server. Fields in "_enc" columns stay as ciphertext.';
  return {
    app: "uncover",
    format: 1,
    exported_at: now.toISOString(),
    encryption: { key_set: !!env.ENCRYPTION_KEY, decrypted: !!key, failed, note },
    not_included: [
      "Voice recordings (encrypted audio files). Their transcripts are in voice_notes.",
      "Internal logs and keys: run_log, login_attempts, push_subscriptions, push_log, connector_health.",
    ],
    tables,
  };
}

export interface DeleteResult {
  ok: true;
  deleted: Record<string, number>;
  total: number;
  audio_deleted: number;
  kept: string[];
}

export async function deleteAllData(env: Env): Promise<DeleteResult> {
  const tables = await userTables(env.DB);
  const deleted: Record<string, number> = {};
  const keptList = KEPT_SETTINGS.map((k) => `'${k}'`).join(",");
  const where = (t: string) => (t === "app_settings" ? ` WHERE key NOT IN (${keptList})` : "");

  // Count first: ON DELETE CASCADE would make the per-statement change counts too low.
  for (const t of tables) {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${quote(t)}${where(t)}`).first<{ n: number }>();
    deleted[t] = Number(row?.n ?? 0);
  }

  // Audio objects in R2, before their keys go.
  let audio = 0;
  if (env.AUDIO && tables.includes("voice_notes")) {
    const { results } = await env.DB.prepare(`SELECT r2_key FROM voice_notes WHERE r2_key IS NOT NULL AND r2_key != ''`).all<{ r2_key: string }>();
    const keys = results.map((r) => r.r2_key);
    for (let i = 0; i < keys.length; i += 1000) {
      const part = keys.slice(i, i + 1000);
      await env.AUDIO.delete(part);
      audio += part.length;
    }
  }

  // One transaction. Foreign keys are checked at commit, when every child row is gone too.
  await env.DB.batch([
    env.DB.prepare(`PRAGMA defer_foreign_keys = ON`),
    ...tables.map((t) => env.DB.prepare(`DELETE FROM ${quote(t)}${where(t)}`)),
  ]);

  const total = Object.values(deleted).reduce((a, b) => a + b, 0);
  return { ok: true, deleted, total, audio_deleted: audio, kept: [...KEPT_SETTINGS.map((k) => `app_settings.${k}`), ...INTERNAL_TABLES] };
}

const today = (d: Date): string => d.toISOString().slice(0, 10);

export async function handleData(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname === "/api/export") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const startedAt = new Date();
    const file = await buildExport(env, startedAt);
    await writeRunLog(env.DB, { job: "export", status: "ok", startedAt: startedAt.toISOString() });
    return json(file, 200, { "content-disposition": `attachment; filename="uncover-export-${today(startedAt)}.json"` });
  }

  if (url.pathname === "/api/data/delete") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
    if (!body || body.confirm !== DELETE_PHRASE) return json({ error: "confirm_phrase", phrase: DELETE_PHRASE }, 400);
    const startedAt = new Date().toISOString();
    const result = await deleteAllData(env);
    await writeRunLog(env.DB, { job: "data_delete", status: "ok", startedAt });
    return json(result);
  }

  return null;
}
