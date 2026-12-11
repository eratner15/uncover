// Evening ping: settings, subscriptions, the cron job and the /api/push + /api/settings/evening routes.
import type { Env } from "../env";
import { writeRunLog } from "../runlog";
import { eveningDecision, eveningPayload, localNow, parseHhmm, validTimeZone, type EveningSettings } from "./schedule";
import { sendPush, validSubscription, type PushSubscriptionKeys, type VapidKeys } from "./webpush";

/** Cron for the evening ping. Every 5 minutes; the job does one small D1 read when it has nothing to do. */
export const EVENING_CRON = "*/5 * * * *";
/** A ping that cannot reach the phone in 30 minutes is dropped. A late ping is worse than none. */
const EVENING_TTL_SEC = 30 * 60;
const MAX_TESTS_PER_DAY = 5;
const DEFAULT_SUBJECT = "https://uncover.cafecito-ai.com";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export function vapidFromEnv(env: Env): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || DEFAULT_SUBJECT };
}

export async function getEveningSettings(db: D1Database): Promise<EveningSettings> {
  const { results } = await db
    .prepare(`SELECT key, value FROM app_settings WHERE key IN ('evening_time','timezone','evening_push')`)
    .all<{ key: string; value: string }>();
  const m = new Map(results.map((r) => [r.key, r.value]));
  return { time: m.get("evening_time") ?? "21:00", timezone: m.get("timezone") ?? "America/New_York", enabled: (m.get("evening_push") ?? "on") === "on" };
}

async function putSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    )
    .bind(key, value)
    .run();
}

export async function activeSubscriptions(db: D1Database): Promise<Array<PushSubscriptionKeys & { id: number }>> {
  const { results } = await db.prepare(`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE active = 1 ORDER BY id`).all<PushSubscriptionKeys & { id: number }>();
  return results;
}

/** Send one payload to every active subscription. Gone subscriptions (404/410) are turned off. */
export async function sendToAll(env: Env, v: VapidKeys, payload: unknown, ttl: number, fetchImpl: typeof fetch): Promise<{ sent: number; failed: number; errors: string[] }> {
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  for (const s of await activeSubscriptions(env.DB)) {
    let status = 0;
    let gone = false;
    try {
      const r = await sendPush(s, payload, v, fetchImpl, ttl);
      status = r.status;
      gone = r.gone;
      if (r.ok) sent++;
      else {
        failed++;
        errors.push(`push ${r.status}`);
      }
    } catch (e) {
      failed++;
      errors.push(e instanceof Error ? e.message : String(e));
    }
    const ok = status >= 200 && status < 300;
    await env.DB.prepare(
      `UPDATE push_subscriptions SET last_status = ?, last_sent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
         consecutive_failures = CASE WHEN ? THEN 0 ELSE consecutive_failures + 1 END,
         active = CASE WHEN ? THEN 0 ELSE active END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`,
    )
      .bind(status, ok ? 1 : 0, gone ? 1 : 0, s.id)
      .run();
  }
  return { sent, failed, errors };
}

export type EveningRunResult = "off" | "resting" | "bad_settings" | "not_yet" | "window_passed" | "already_handled" | "review_done" | "not_configured" | "no_subscription" | "sent" | "failed";

/**
 * Cron job. Sends at most one evening ping per local day.
 * The day is claimed in push_log (unique index) before any send, so overlapping runs cannot double-send,
 * and nothing is ever sent again that day: no retry, no follow-up after a skip.
 */
export async function runEveningPush(env: Env, now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<EveningRunResult> {
  const settings = await getEveningSettings(env.DB);
  const d = eveningDecision(now, settings);
  if (!d.send) return d.reason;
  // M5 item 2: a rest week he chose after a plateau. No ping until it ends (local date, exclusive).
  const rest = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'rest_until'`).first<{ value: string }>().catch(() => null);
  if (rest?.value && d.localDate < rest.value) return "resting";

  const claim = await env.DB.prepare(`INSERT OR IGNORE INTO push_log (kind, local_date) VALUES ('evening', ?)`).bind(d.localDate).run();
  if (!claim.meta.changes) return "already_handled";

  const finish = (status: "sent" | "failed" | "skipped", detail: string) =>
    env.DB.prepare(`UPDATE push_log SET status = ?, detail = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE kind = 'evening' AND local_date = ?`)
      .bind(status, detail.slice(0, 500), d.localDate)
      .run();

  // Evan already did (or skipped) tonight's review: no ping.
  const review = await env.DB.prepare(`SELECT id FROM evening_reviews WHERE date = ? LIMIT 1`).bind(d.localDate).first();
  if (review) {
    await finish("skipped", "review_done");
    return "review_done";
  }

  const startedAt = now.toISOString();
  const v = vapidFromEnv(env);
  if (!v) {
    await finish("skipped", "vapid_not_configured");
    await writeRunLog(env.DB, { job: "evening_push", status: "skipped_config", error: "VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY not set", startedAt });
    return "not_configured";
  }

  const r = await sendToAll(env, v, eveningPayload(d.dayOfYear), EVENING_TTL_SEC, fetchImpl);
  if (r.sent === 0 && r.failed === 0) {
    await finish("skipped", "no_subscription");
    return "no_subscription";
  }
  const ok = r.sent > 0;
  await finish(ok ? "sent" : "failed", `sent ${r.sent}, failed ${r.failed}${r.errors.length ? `: ${r.errors.join("; ")}` : ""}`);
  await writeRunLog(env.DB, { job: "evening_push", status: ok ? "ok" : "error", error: ok ? null : r.errors.join("; "), startedAt });
  return ok ? "sent" : "failed";
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  // JSON only: a plain HTML form cannot post this content type cross-site (CSRF guard on top of Access).
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return null;
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Routes under /api/push/ and /api/settings/evening. The caller has already checked Cloudflare Access. */
export async function handlePushRoutes(request: Request, env: Env, url: URL, fetchImpl: typeof fetch = fetch): Promise<Response | null> {
  const route = `${request.method} ${url.pathname}`;
  switch (route) {
    case "GET /api/push/config": {
      const v = vapidFromEnv(env);
      const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE active = 1`).first<{ n: number }>();
      return json({ public_key: v?.publicKey ?? null, configured: v !== null, active_subscriptions: n?.n ?? 0, settings: await getEveningSettings(env.DB) });
    }

    case "POST /api/push/subscribe": {
      const body = await readJson(request);
      const keys = (body?.keys ?? {}) as Record<string, unknown>;
      const sub = { endpoint: body?.endpoint, p256dh: keys.p256dh, auth: keys.auth };
      if (!validSubscription(sub)) return json({ error: "bad_subscription" }, 400);
      await env.DB.prepare(
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, user_agent) VALUES (?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent,
           active = 1, consecutive_failures = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      )
        .bind(sub.endpoint, sub.p256dh, sub.auth, (request.headers.get("user-agent") ?? "").slice(0, 300))
        .run();
      return json({ ok: true });
    }

    case "POST /api/push/unsubscribe": {
      const body = await readJson(request);
      if (typeof body?.endpoint !== "string") return json({ error: "bad_request" }, 400);
      await env.DB.prepare(`UPDATE push_subscriptions SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE endpoint = ?`).bind(body.endpoint).run();
      return json({ ok: true });
    }

    case "POST /api/push/test": {
      // Evan taps "Send a test" in settings. It is his own action, so it does not use the one-per-day evening slot.
      if (!(await readJson(request))) return json({ error: "bad_request" }, 400);
      const v = vapidFromEnv(env);
      if (!v) return json({ error: "not_configured" }, 503);
      const settings = await getEveningSettings(env.DB);
      const local = localNow(new Date(), validTimeZone(settings.timezone) ? settings.timezone : "America/New_York");
      const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_log WHERE kind = 'test' AND local_date = ?`).bind(local.date).first<{ n: number }>();
      if ((n?.n ?? 0) >= MAX_TESTS_PER_DAY) return json({ error: "too_many_tests" }, 429);
      const r = await sendToAll(env, v, eveningPayload(local.dayOfYear, "test"), 300, fetchImpl);
      await env.DB.prepare(`INSERT INTO push_log (kind, local_date, status, detail) VALUES ('test', ?, ?, ?)`)
        .bind(local.date, r.sent > 0 ? "sent" : "failed", `sent ${r.sent}, failed ${r.failed}`)
        .run();
      if (r.sent === 0 && r.failed === 0) return json({ error: "no_subscription" }, 409);
      return json({ ok: r.sent > 0, sent: r.sent, failed: r.failed }, r.sent > 0 ? 200 : 502);
    }

    case "GET /api/settings/evening":
      return json(await getEveningSettings(env.DB));

    case "PUT /api/settings/evening": {
      const body = await readJson(request);
      if (!body) return json({ error: "bad_request" }, 400);
      if (body.time !== undefined) {
        if (typeof body.time !== "string" || parseHhmm(body.time) === null) return json({ error: "bad_time" }, 400);
        await putSetting(env.DB, "evening_time", body.time);
      }
      if (body.timezone !== undefined) {
        if (typeof body.timezone !== "string" || body.timezone.length > 64 || !validTimeZone(body.timezone)) return json({ error: "bad_timezone" }, 400);
        await putSetting(env.DB, "timezone", body.timezone);
      }
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== "boolean") return json({ error: "bad_enabled" }, 400);
        await putSetting(env.DB, "evening_push", body.enabled ? "on" : "off");
      }
      return json(await getEveningSettings(env.DB));
    }
  }
  if (url.pathname.startsWith("/api/push/") || url.pathname === "/api/settings/evening") return json({ error: "not_found" }, 404);
  return null;
}
