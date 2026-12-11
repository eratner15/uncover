// First Uncover chapter 5 "Your days and your brain" (M9 items 2 and 3).
//   GET  /api/brain                 -> { can_save, profile, tools, lines }
//   PUT  /api/brain/<part> { data } -> { saved, profile, lines }   part: weekday_ring, travel_ring, energy, transitions, behaviors
//   POST /api/brain/tools { tools } -> { tools } or { crisis }
// Each part is health data, stored only encrypted. Without ENCRYPTION_KEY nothing is stored ({ saved: false }).
// Tools go to tools_registry (plain names, like the other tools there).
import type { Env } from "./env";
import { decryptField, encryptField, importKey } from "./crypto";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { PARTS, TOOL_PURPOSE, brainLines, cleanTools, emptyProfile, validPart, type BrainProfile, type Part } from "./shared/brain";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** The saved parts, decrypted in memory. A part that fails to decrypt or parse counts as not saved. */
export async function brainProfile(env: Env): Promise<BrainProfile> {
  const p = emptyProfile();
  if (!env.ENCRYPTION_KEY) return p;
  const { results } = await env.DB.prepare(`SELECT part, data_enc FROM brain_profile`).all<{ part: Part; data_enc: string }>()
    .catch(() => ({ results: [] as Array<{ part: Part; data_enc: string }> }));
  if (!results.length) return p;
  const key = await importKey(env.ENCRYPTION_KEY);
  for (const r of results) {
    if (!(PARTS as readonly string[]).includes(r.part)) continue;
    try {
      const v = validPart(r.part, JSON.parse(await decryptField(key, r.data_enc)));
      if (v) (p as unknown as Record<string, unknown>)[r.part] = v;
    } catch { /* leave the part empty */ }
  }
  return p;
}

/** Coach context lines (empty when nothing is saved). Never throws. */
export async function brainContextLines(env: Env): Promise<string[]> {
  return brainProfile(env).then(brainLines).catch(() => []);
}

async function startedTools(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT name FROM tools_registry WHERE purpose = ? ORDER BY id`).bind(TOOL_PURPOSE).all<{ name: string }>()
    .catch(() => ({ results: [] as Array<{ name: string }> }));
  return results.map((r) => r.name);
}

export async function handleBrain(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  const m = /^\/api\/brain(?:\/([a-z_]+))?\/?$/.exec(url.pathname);
  if (!m) return null;
  const now = (deps.now ?? (() => new Date()))();
  if (!m[1]) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const profile = await brainProfile(env);
    return json({ can_save: !!env.ENCRYPTION_KEY, profile, tools: await startedTools(env), lines: brainLines(profile) });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (m[1] === "tools") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const tools = cleanTools(body?.tools);
    if (!tools.length) return json({ error: "bad_request", reason: "name at least one tool, 2 to 60 characters" }, 400);
    if (suggestsCrisis(tools.join("\n"))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    const at = now.toISOString();
    await env.DB.batch(tools.map((t) => env.DB.prepare(
      `INSERT INTO tools_registry (name, purpose, migration_status, created_at, updated_at) VALUES (?, ?, 'not_started', ?, ?) ON CONFLICT(name) DO NOTHING`,
    ).bind(t, TOOL_PURPOSE, at, at)));
    return json({ tools: await startedTools(env) });
  }
  if (!(PARTS as readonly string[]).includes(m[1])) return json({ error: "not_found" }, 404);
  if (request.method !== "PUT") return json({ error: "method_not_allowed" }, 405);
  const part = m[1] as Part;
  const data = validPart(part, body?.data);
  if (!data) return json({ error: "bad_request", reason: `not a valid ${part}` }, 400);
  if (!env.ENCRYPTION_KEY) return json({ saved: false, profile: null, lines: [] });
  const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), JSON.stringify(data));
  const at = now.toISOString();
  await env.DB.prepare(
    `INSERT INTO brain_profile (part, data_enc, created_at, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(part) DO UPDATE SET data_enc = excluded.data_enc, updated_at = excluded.updated_at`,
  ).bind(part, enc, at, at).run();
  const profile = await brainProfile(env);
  return json({ saved: true, profile, lines: brainLines(profile) });
}
