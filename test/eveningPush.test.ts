import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handle } from "../src/index";
import worker from "../src/index";
import { EVENING_CRON, handlePushRoutes, runEveningPush } from "../src/push/evening";
import { EVENING_MESSAGES, EVENING_URL, FORBIDDEN_PING_WORDS, eveningDecision, eveningPayload, localNow, parseHhmm } from "../src/push/schedule";
import { b64urlEncode, generateVapidKeys } from "../src/push/webpush";
import type { Env } from "../src/env";

const ET = "America/New_York";

async function envWithKeys(): Promise<Env> {
  const k = await generateVapidKeys();
  return { DB: makeD1(), ENVIRONMENT: "local", VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey };
}

async function addSubscription(env: Env, endpoint = "https://web.push.apple.com/abc") {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const p256dh = b64urlEncode((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const auth = b64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (?, ?, ?)`).bind(endpoint, p256dh, auth).run();
  return { endpoint, keys: { p256dh, auth } };
}

function fakePush(status = 201) {
  const calls: Request[] = [];
  const f = (async (input: RequestInfo | URL) => {
    calls.push(input as Request);
    return new Response(null, { status });
  }) as typeof fetch;
  return { f, calls };
}

// 21:05 in New York on 2026-12-04 (EST, UTC-5).
const AT_2105_ET = new Date("2026-12-05T02:05:00Z");

describe("evening schedule rules", () => {
  it("parses HH:MM", () => {
    expect(parseHhmm("21:00")).toBe(1260);
    expect(parseHhmm("00:15")).toBe(15);
    expect(parseHhmm("24:00")).toBeNull();
    expect(parseHhmm("9:00")).toBeNull();
  });

  it("uses the local date and time in Evan's time zone, across daylight saving time", () => {
    expect(localNow(AT_2105_ET, ET)).toMatchObject({ date: "2026-12-04", minutes: 21 * 60 + 5 });
    expect(localNow(new Date("2026-07-01T01:05:00Z"), ET)).toMatchObject({ date: "2026-06-30", minutes: 21 * 60 + 5 });
  });

  it("sends only inside the window after the chosen time", () => {
    const s = { enabled: true, time: "21:00", timezone: ET };
    expect(eveningDecision(new Date("2026-12-05T01:55:00Z"), s)).toMatchObject({ send: false, reason: "not_yet" });
    expect(eveningDecision(AT_2105_ET, s)).toMatchObject({ send: true, localDate: "2026-12-04" });
    expect(eveningDecision(new Date("2026-12-05T02:50:00Z"), s)).toMatchObject({ send: false, reason: "window_passed" });
    expect(eveningDecision(AT_2105_ET, { ...s, enabled: false })).toMatchObject({ send: false, reason: "off" });
    expect(eveningDecision(AT_2105_ET, { ...s, timezone: "Mars/Base" })).toMatchObject({ send: false, reason: "bad_settings" });
  });

  it("uses calm copy: no streaks, points, badges or loss language, no em dashes", () => {
    for (const m of EVENING_MESSAGES) {
      expect(`${m.title} ${m.body}`).not.toMatch(FORBIDDEN_PING_WORDS);
      expect(`${m.title} ${m.body}`).not.toMatch(/—/);
    }
    expect("Do not lose your 5-day streak!").toMatch(FORBIDDEN_PING_WORDS);
    expect("You missed yesterday").toMatch(FORBIDDEN_PING_WORDS);
    expect(eveningPayload(3)).toMatchObject({ url: EVENING_URL, tag: "uncover-evening", kind: "evening" });
    expect(EVENING_URL).toBe("/evening?mic=1");
  });
});

describe("evening push cron job", () => {
  it("sends one ping, then nothing more that day", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    const p = fakePush();
    expect(await runEveningPush(env, AT_2105_ET, p.f)).toBe("sent");
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]!.headers.get("ttl")).toBe("1800");
    expect(await runEveningPush(env, new Date("2026-12-05T02:10:00Z"), p.f)).toBe("already_handled");
    expect(await runEveningPush(env, new Date("2026-12-05T02:30:00Z"), p.f)).toBe("already_handled");
    expect(p.calls).toHaveLength(1);
    const log = await env.DB.prepare(`SELECT status FROM push_log WHERE kind = 'evening'`).all();
    expect(log.results).toEqual([{ status: "sent" }]);
    const run = await env.DB.prepare(`SELECT job, status, cost_usd FROM run_log`).all();
    expect(run.results).toEqual([{ job: "evening_push", status: "ok", cost_usd: 0 }]);
    // Next day it sends again.
    expect(await runEveningPush(env, new Date("2026-12-06T02:05:00Z"), p.f)).toBe("sent");
  });

  it("does not ping when tonight's review is already done or skipped", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    await env.DB.prepare(`INSERT INTO evening_reviews (date, skipped) VALUES ('2026-12-04', 1)`).run();
    const p = fakePush();
    expect(await runEveningPush(env, AT_2105_ET, p.f)).toBe("review_done");
    expect(p.calls).toHaveLength(0);
  });

  it("does not retry a failed ping (no nag)", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    const p = fakePush(500);
    expect(await runEveningPush(env, AT_2105_ET, p.f)).toBe("failed");
    expect(await runEveningPush(env, new Date("2026-12-05T02:10:00Z"), p.f)).toBe("already_handled");
    expect(p.calls).toHaveLength(1);
  });

  it("turns off a subscription the push service says is gone", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    expect(await runEveningPush(env, AT_2105_ET, fakePush(410).f)).toBe("failed");
    const row = await env.DB.prepare(`SELECT active, last_status FROM push_subscriptions`).first();
    expect(row).toEqual({ active: 0, last_status: 410 });
  });

  it("skips cleanly without VAPID keys or a subscription", async () => {
    const noKeys: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    expect(await runEveningPush(noKeys, AT_2105_ET, fakePush().f)).toBe("not_configured");
    const run = await noKeys.DB.prepare(`SELECT status FROM run_log`).first();
    expect(run).toEqual({ status: "skipped_config" });
    const noSub = await envWithKeys();
    expect(await runEveningPush(noSub, AT_2105_ET, fakePush().f)).toBe("no_subscription");
  });

  it("does nothing before the chosen time or when off", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    const p = fakePush();
    expect(await runEveningPush(env, new Date("2026-12-04T23:00:00Z"), p.f)).toBe("not_yet");
    await env.DB.prepare(`UPDATE app_settings SET value = 'off' WHERE key = 'evening_push'`).run();
    expect(await runEveningPush(env, AT_2105_ET, p.f)).toBe("off");
    expect(p.calls).toHaveLength(0);
  });

  it("runs the evening job only on its own cron", async () => {
    const env = await envWithKeys();
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    await worker.scheduled!({ cron: EVENING_CRON, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await Promise.all(waits);
    const repoRuns = await env.DB.prepare(`SELECT COUNT(*) AS n FROM run_log WHERE job LIKE 'repo%'`).first<{ n: number }>();
    expect(repoRuns?.n).toBe(0);
  });
});

describe("push and settings routes", () => {
  const req = (method: string, path: string, body?: unknown, ct = "application/json") =>
    new Request(`https://x${path}`, { method, headers: body === undefined ? {} : { "content-type": ct }, body: body === undefined ? undefined : JSON.stringify(body) });

  it("needs Cloudflare Access outside local dev", async () => {
    const r = await handle(req("GET", "/api/push/config"), { DB: makeD1(), ENVIRONMENT: "preview" });
    expect(r.status).toBe(401);
  });

  it("reports config and default settings (21:00 New York, on)", async () => {
    const env = await envWithKeys();
    const r = await handle(req("GET", "/api/push/config"), env);
    expect(await r.json()).toEqual({ public_key: env.VAPID_PUBLIC_KEY, configured: true, active_subscriptions: 0, settings: { time: "21:00", timezone: ET, enabled: true } });
    const none = await handle(req("GET", "/api/push/config"), { DB: makeD1(), ENVIRONMENT: "local" });
    expect(await none.json()).toMatchObject({ public_key: null, configured: false });
  });

  it("saves a valid subscription and rejects bad ones", async () => {
    const env = await envWithKeys();
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const p256dh = b64urlEncode((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
    const auth = b64urlEncode(new Uint8Array(16).fill(7));
    const sub = { endpoint: "https://web.push.apple.com/xyz", expirationTime: null, keys: { p256dh, auth } };
    expect((await handle(req("POST", "/api/push/subscribe", sub), env)).status).toBe(200);
    expect((await handle(req("POST", "/api/push/subscribe", sub), env)).status).toBe(200); // upsert, no duplicate
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE active = 1`).first<{ n: number }>();
    expect(n?.n).toBe(1);
    expect((await handle(req("POST", "/api/push/subscribe", { ...sub, endpoint: "https://evil.example.com/x" }), env)).status).toBe(400);
    expect((await handle(req("POST", "/api/push/subscribe", sub, "text/plain"), env)).status).toBe(400);
    expect((await handle(req("POST", "/api/push/unsubscribe", { endpoint: sub.endpoint }), env)).status).toBe(200);
    const after = await env.DB.prepare(`SELECT active FROM push_subscriptions`).first();
    expect(after).toEqual({ active: 0 });
  });

  it("updates the evening time, time zone and on/off with validation", async () => {
    const env = await envWithKeys();
    const ok = await handle(req("PUT", "/api/settings/evening", { time: "20:30", timezone: "America/Los_Angeles", enabled: false }), env);
    expect(await ok.json()).toEqual({ time: "20:30", timezone: "America/Los_Angeles", enabled: false });
    expect((await handle(req("PUT", "/api/settings/evening", { time: "8pm" }), env)).status).toBe(400);
    expect((await handle(req("PUT", "/api/settings/evening", { timezone: "Nowhere/City" }), env)).status).toBe(400);
    expect((await handle(req("PUT", "/api/settings/evening", { enabled: "yes" }), env)).status).toBe(400);
    expect(await (await handle(req("GET", "/api/settings/evening"), env)).json()).toEqual({ time: "20:30", timezone: "America/Los_Angeles", enabled: false });
  });

  it("sends a test push on request, up to 5 a day, without using the evening slot", async () => {
    const env = await envWithKeys();
    await addSubscription(env);
    const p = fakePush();
    const url = new URL("https://x/api/push/test");
    for (let i = 0; i < 5; i++) expect((await handlePushRoutes(req("POST", "/api/push/test", {}), env, url, p.f))!.status).toBe(200);
    expect((await handlePushRoutes(req("POST", "/api/push/test", {}), env, url, p.f))!.status).toBe(429);
    const evening = await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_log WHERE kind = 'evening'`).first<{ n: number }>();
    expect(evening?.n).toBe(0);
    const noKeys = await handlePushRoutes(req("POST", "/api/push/test", {}), { DB: makeD1(), ENVIRONMENT: "local" }, url, p.f);
    expect(noKeys!.status).toBe(503);
  });

  it("leaves other routes alone", async () => {
    const env = await envWithKeys();
    expect(await handlePushRoutes(req("GET", "/api/threads"), env, new URL("https://x/api/threads"))).toBeNull();
    expect((await handle(req("DELETE", "/api/push/config"), env)).status).toBe(404);
  });
});
