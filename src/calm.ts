// Calm layer API (MASTER_PROMPT.md section 9). Logs breathing sessions to calm_sessions.
// Mood before and after is encrypted (AES-GCM, src/crypto.ts). Without ENCRYPTION_KEY the session
// is still logged, but mood is dropped, never stored in plain text.
import { encryptField, importKey } from "./crypto";
import { PROTOCOLS, PROTOCOL_ORDER, isMood, totalSeconds } from "./shared/breath";
import { isCalmKind, isCalmTrigger, isCardId, isMeditationId, type CalmKind, type CalmTriggerV2 } from "./shared/calmTools";
import type { Env } from "./env";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

/** Longest accepted session: the longest protocol plus slack for a paused phone. */
const MAX_DURATION_SECONDS = 60 * 60;

export interface CalmSessionInput {
  protocol: string;
  /** Which meditation or card (required for those two kinds; ignored for the rest). */
  variant?: string | null;
  trigger?: string;
  duration_seconds: number;
  mood_before?: number | null;
  mood_after?: number | null;
}

export type ValidCalmSession = {
  protocol: CalmKind;
  variant: string | null;
  trigger: CalmTriggerV2;
  duration_seconds: number;
  mood_before: number | null;
  mood_after: number | null;
};

export function validateCalmSession(body: unknown): { ok: true; value: ValidCalmSession } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be a JSON object" };
  const b = body as Record<string, unknown>;
  if (!isCalmKind(b.protocol)) return { ok: false, error: "unknown protocol" };
  let variant: string | null = null;
  if (b.protocol === "meditation") {
    if (!isMeditationId(b.variant)) return { ok: false, error: "unknown meditation" };
    variant = b.variant;
  } else if (b.protocol === "card") {
    if (!isCardId(b.variant)) return { ok: false, error: "unknown card" };
    variant = b.variant;
  }
  const trigger = b.trigger ?? "manual";
  if (!isCalmTrigger(trigger)) return { ok: false, error: "unknown trigger" };
  const d = b.duration_seconds;
  if (typeof d !== "number" || !Number.isFinite(d) || d < 0 || d > MAX_DURATION_SECONDS) {
    return { ok: false, error: "duration_seconds must be 0 to 3600" };
  }
  for (const k of ["mood_before", "mood_after"] as const) {
    if (b[k] !== undefined && b[k] !== null && !isMood(b[k])) return { ok: false, error: `${k} must be 1 to 5` };
  }
  return {
    ok: true,
    value: {
      protocol: b.protocol,
      variant,
      trigger,
      duration_seconds: Math.round(d),
      mood_before: (b.mood_before as number | null | undefined) ?? null,
      mood_after: (b.mood_after as number | null | undefined) ?? null,
    },
  };
}

export async function saveCalmSession(env: Env, s: ValidCalmSession): Promise<{ id: number; mood_saved: boolean }> {
  const hasMood = s.mood_before !== null || s.mood_after !== null;
  let before: string | null = null;
  let after: string | null = null;
  let moodSaved = false;
  if (hasMood && env.ENCRYPTION_KEY) {
    const key = await importKey(env.ENCRYPTION_KEY);
    before = s.mood_before === null ? null : await encryptField(key, String(s.mood_before));
    after = s.mood_after === null ? null : await encryptField(key, String(s.mood_after));
    moodSaved = true;
  }
  const r = await env.DB.prepare(
    `INSERT INTO calm_sessions (protocol, variant, trigger, duration_seconds, mood_before_enc, mood_after_enc) VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(s.protocol, s.variant, s.trigger, s.duration_seconds, before, after)
    .run();
  return { id: Number(r.meta.last_row_id), mood_saved: moodSaved };
}

/** Routes under /api/calm. Returns null for paths it does not own. Access is checked by the caller. */
export async function handleCalm(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname === "/api/calm/protocols") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    return json({
      protocols: PROTOCOL_ORDER.map((id) => {
        const p = PROTOCOLS[id];
        return { ...p, total_seconds: totalSeconds(p) };
      }),
    });
  }
  if (url.pathname === "/api/calm/sessions") {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    const v = validateCalmSession(body);
    if (!v.ok) return json({ error: "invalid", reason: v.error }, 400);
    const saved = await saveCalmSession(env, v.value);
    return json({ ok: true, ...saved }, 201);
  }
  return null;
}
