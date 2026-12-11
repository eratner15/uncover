import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { encryptField, importKey } from "../src/crypto";
import { DELETE_PHRASE, INTERNAL_TABLES, userTables } from "../src/data";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const KEY = Buffer.alloc(32, 7).toString("base64");
const local = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });

async function seedPrivate(env: Env) {
  const k = await importKey(KEY);
  await env.DB.prepare(`INSERT INTO snap_events (kind, note_enc) VALUES ('after', ?)`).bind(await encryptField(k, "I snapped at the desk.")).run();
  await env.DB.prepare(`INSERT INTO run_log (job, status, started_at) VALUES ('coach', 'ok', '2026-12-01T00:00:00Z')`).run();
  await env.DB.prepare(`INSERT INTO login_attempts (ip, ok, at) VALUES ('1.2.3.4', 1, '2026-12-01T00:00:00Z')`).run();
  await env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES ('https://push.example/abc', 'pk', 'browser-auth-secret')`).run();
}

async function exportJson(env: Env) {
  const r = await handle(new Request("https://x/api/export"), env);
  return { r, body: (await r.json()) as { encryption: { decrypted: boolean; key_set: boolean; note: string }; tables: Record<string, Array<Record<string, unknown>>> } };
}

const del = (env: Env, body: unknown) =>
  handle(new Request("https://x/api/data/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);

describe("GET /api/export", () => {
  it("needs sign-in", async () => {
    const r = await handle(new Request("https://x/api/export"), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
  });

  it("is a dated JSON attachment and decrypts _enc columns with the key", async () => {
    const env = local({ ENCRYPTION_KEY: KEY });
    await seedPrivate(env);
    const { r, body } = await exportJson(env);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="uncover-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(body.encryption.decrypted).toBe(true);
    const snap = body.tables.snap_events![0]!;
    expect(snap.note).toBe("I snapped at the desk.");
    expect(snap).not.toHaveProperty("note_enc");
    expect(body.tables.threads).toHaveLength(37);
  });

  it("leaves ciphertext and says so when the key is not set", async () => {
    const env = local();
    await seedPrivate(env);
    const { body } = await exportJson(env);
    expect(body.encryption).toMatchObject({ decrypted: false, key_set: false });
    expect(body.encryption.note).toMatch(/not set/);
    const snap = body.tables.snap_events![0]!;
    expect(String(snap.note_enc)).toMatch(/^v1:/);
    expect(JSON.stringify(body)).not.toContain("I snapped");
  });

  it("excludes internal tables and never includes the push secret", async () => {
    const env = local({ ENCRYPTION_KEY: KEY });
    await seedPrivate(env);
    const { body } = await exportJson(env);
    for (const t of [...INTERNAL_TABLES, "sqlite_sequence"]) expect(body.tables).not.toHaveProperty(t);
    const text = JSON.stringify(body);
    expect(text).not.toContain("browser-auth-secret");
    expect(text).not.toContain("1.2.3.4");
    expect(text).not.toContain(KEY);
  });

  it("writes one run_log row with no content", async () => {
    const env = local({ ENCRYPTION_KEY: KEY });
    await seedPrivate(env);
    await exportJson(env);
    const rows = (await env.DB.prepare(`SELECT * FROM run_log WHERE job = 'export'`).all<Record<string, unknown>>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ok", error: null });
    expect(JSON.stringify(rows)).not.toContain("snapped");
  });
});

describe("POST /api/data/delete", () => {
  it("refuses a wrong or missing phrase and deletes nothing", async () => {
    const env = local();
    await seedPrivate(env);
    for (const body of [{}, { confirm: "delete" }, { confirm: "Delete All My Data" }, { confirm: ` ${DELETE_PHRASE}` }, null]) {
      const r = await del(env, body);
      expect(r.status).toBe(400);
    }
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM threads`).first<{ n: number }>();
    expect(n!.n).toBe(37);
    expect((await handle(new Request("https://x/api/data/delete"), env)).status).toBe(405);
  });

  it("needs sign-in", async () => {
    const r = await del({ DB: makeD1(), ENVIRONMENT: "preview" }, { confirm: DELETE_PHRASE });
    expect(r.status).toBe(401);
  });

  it("empties every user table with the right phrase, keeps internal logs and settings", async () => {
    const env = local();
    await seedPrivate(env);
    await env.DB.prepare(`INSERT INTO app_settings (key, value) VALUES ('curve_high', '12')`).run();
    const r = await del(env, { confirm: DELETE_PHRASE });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { deleted: Record<string, number>; total: number };
    expect(body.deleted.threads).toBe(37);
    expect(body.deleted.snap_events).toBe(1);
    expect(body.total).toBeGreaterThan(37);
    for (const t of await userTables(env.DB)) {
      const where = t === "app_settings" ? ` WHERE key NOT IN ('evening_time','timezone','evening_push','transition_push')` : "";
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM "${t}"${where}`).first<{ n: number }>();
      expect([t, row!.n]).toEqual([t, 0]);
    }
    // Preferences, the cost log (crisis protocol and budget cap) and the push subscription stay.
    expect((await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>())!.value).toBe("America/New_York");
    expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM run_log WHERE job = 'coach'`).first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM run_log WHERE job = 'data_delete'`).first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions`).first<{ n: number }>())!.n).toBe(1);
  });

  it("deletes rows that other rows point to (foreign keys) and voice audio in R2", async () => {
    const env = local();
    const deletedKeys: string[] = [];
    env.AUDIO = { delete: async (k: string | string[]) => void deletedKeys.push(...(Array.isArray(k) ? k : [k])) } as unknown as R2Bucket;
    await env.DB.prepare(`INSERT INTO voice_notes (r2_key, context) VALUES ('audio/1.bin', 'evening_review')`).run();
    const pb = await env.DB.prepare(`INSERT INTO playbook (category, rule) VALUES ('start', 'Start with one line')`).run();
    await env.DB.prepare(`INSERT INTO chain_analyses (chain_enc, rule_id) VALUES ('v1:a:b', ?)`).bind(pb.meta.last_row_id).run();
    const conv = await env.DB.prepare(`INSERT INTO coach_conversations DEFAULT VALUES`).run();
    await env.DB.prepare(`INSERT INTO coach_messages (conversation_id, role, text_enc) VALUES (?, 'user', 'v1:a:b')`).bind(conv.meta.last_row_id).run();
    const r = await del(env, { confirm: DELETE_PHRASE });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { deleted: Record<string, number> };
    expect(body.deleted).toMatchObject({ playbook: 1, chain_analyses: 1, coach_conversations: 1, coach_messages: 1 });
    expect(deletedKeys).toEqual(["audio/1.bin"]);
    expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM voice_notes`).first<{ n: number }>())!.n).toBe(0);
  });
});
