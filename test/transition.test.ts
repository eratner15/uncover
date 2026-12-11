import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handleTransitions, runTransitionPushes } from "../src/transition";
import { b64urlEncode, generateVapidKeys } from "../src/push/webpush";
import { FORBIDDEN_PING_WORDS } from "../src/push/schedule";
import { deltaLine, duePush, isOnline, transitionTimes } from "../src/shared/transition";
import type { Env } from "../src/env";

const T = (iso: string) => new Date(iso);
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const ICS = (summary: string, start: string, end: string, location = "") =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${summary}\r\nSUMMARY:${summary}\r\nDTSTART:${start}\r\nDTEND:${end}\r\n${location ? `LOCATION:${location}\r\n` : ""}END:VEVENT\r\nEND:VCALENDAR\r\n`;
async function call(e: Env, now: Date, path: string, body?: unknown, calFetch?: (u: string) => Promise<string>) {
  const req = body === undefined ? new Request(`https://x${path}`) : new Request(`https://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const r = (await handleTransitions(req, e, new URL(`https://x${path}`), { now, calFetch }))!;
  return { status: r.status, body: (await r.json()) as any };
}

describe("transition math", () => {
  it("leave_by = start - travel x 1.5 - 15 in person; start - 5 online", () => {
    const start = T("2026-12-07T19:00:00Z");
    expect(transitionTimes(start, false, 20).leaveBy.toISOString()).toBe("2026-12-07T18:15:00.000Z");
    expect(transitionTimes(start, false, 20).wrapAt.toISOString()).toBe("2026-12-07T17:55:00.000Z");
    expect(transitionTimes(start, false, 20).walkAt.toISOString()).toBe("2026-12-07T18:10:00.000Z");
    expect(transitionTimes(start, true, 0).leaveBy.toISOString()).toBe("2026-12-07T18:55:00.000Z");
  });
  it("sends each push once and never more than 10 minutes late", () => {
    const t = transitionTimes(T("2026-12-07T19:00:00Z"), false, 20);
    const no = { wrap: false, walk: false };
    expect(duePush(T("2026-12-07T17:54:00Z"), t, no)).toBeNull();
    expect(duePush(T("2026-12-07T17:56:00Z"), t, no)).toBe("wrap");
    expect(duePush(T("2026-12-07T17:56:00Z"), t, { wrap: true, walk: false })).toBeNull();
    expect(duePush(T("2026-12-07T18:11:00Z"), t, { wrap: true, walk: false })).toBe("walk");
    expect(duePush(T("2026-12-07T18:25:00Z"), t, { wrap: true, walk: false })).toBeNull();
    expect(duePush(T("2026-12-07T18:11:00Z"), t, no)).toBe("walk"); // wrap was missed: only walk
  });
  it("knows online from the location", () => {
    expect(isOnline("https://zoom.us/j/1")).toBe(true);
    expect(isOnline(null)).toBe(true);
    expect(isOnline("Microsoft Teams Meeting")).toBe(true);
    expect(isOnline("200 Park Ave, New York")).toBe(false);
  });
  it("says the delta plainly", () => {
    expect(deltaLine(0.5)).toBe("You left on time.");
    expect(deltaLine(7)).toBe("You left 7 minutes after the plan.");
    expect(deltaLine(-4)).toBe("You left 4 minutes early.");
  });
});

describe("transition API", () => {
  const NOW = T("2026-12-07T17:00:00Z"); // noon in New York
  it("manual switch: add, change travel, wrap with next step, leave, and answer what slowed you", async () => {
    const e = env();
    const id = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
    await e.DB.prepare(`INSERT INTO focus_sessions (thread_id, step, planned_minutes, in_focus, started_at) VALUES (?, 'draft', 25, 1, ?)`).bind(id, NOW.toISOString()).run();
    const n = await call(e, NOW, "/api/transitions/new", { label: "School pickup", at: "14:00", travel: 20 });
    expect(n.status).toBe(201);
    let g = await call(e, NOW, "/api/transitions");
    expect(g.body.items).toHaveLength(1);
    expect(g.body.items[0]).toMatchObject({ key: n.body.key, title: "School pickup", online: false, travel: 20, leave_by: "2026-12-07T18:15:00.000Z" });
    expect(g.body.session.thread_id).toBe(id);
    expect((await call(e, NOW, "/api/transitions/plan", { key: n.body.key, travel: 30 })).status).toBe(200);
    g = await call(e, NOW, "/api/transitions");
    expect(g.body.items[0].leave_by).toBe("2026-12-07T18:00:00.000Z");
    const w = await call(e, NOW, "/api/transitions/wrap", { key: n.body.key, next_step: "Send the deck to Jaime", thread_id: id });
    expect(w.body.saved_step).toBe(true);
    expect((await e.DB.prepare(`SELECT next_step FROM threads WHERE id = ?`).bind(id).first<any>()).next_step).toBe("Send the deck to Jaime");
    expect((await e.DB.prepare(`SELECT outcome FROM focus_sessions`).first<any>()).outcome).toBe("switched");
    const l = await call(e, T("2026-12-07T18:07:00Z"), "/api/transitions/left", { id: w.body.id, breath_used: true });
    expect(l.body).toEqual({ delta: 7, line: "You left 7 minutes after the plan." });
    g = await call(e, T("2026-12-07T19:00:00Z"), "/api/transitions");
    expect(g.body.open.actual_at).toBeTruthy();
    expect((await call(e, NOW, "/api/transitions/after", { id: w.body.id, tags: ["one_more", "bogus"], fix: "Pack the bag at 1" })).status).toBe(200);
    const row = await e.DB.prepare(`SELECT label, friction_tags, fix_next_time, breath_used FROM transitions`).first<any>();
    expect(row).toEqual({ label: "School pickup", friction_tags: '["one_more"]', fix_next_time: "Pack the bag at 1", breath_used: 1 });
    expect((await call(e, T("2026-12-07T19:00:00Z"), "/api/transitions")).body.open).toBeNull();
  });

  it("calendar events: keyed by hash, the title is never stored", async () => {
    const e = env({ CALENDAR_ICS_URLS: "https://calendar.google.com/x.ics" });
    const cal = async () => ICS("Acme client review", "20261207T190000Z", "20261207T200000Z", "200 Park Ave");
    const g = await call(e, NOW, "/api/transitions", undefined, cal);
    const it = g.body.items[0];
    expect(it).toMatchObject({ kind: "event", title: "Acme client review", online: false, leave_by: "2026-12-07T18:15:00.000Z" });
    expect(it.key).toMatch(/^e[0-9a-f]{16}$/);
    await call(e, NOW, "/api/transitions/plan", { key: it.key, travel: 10 }, cal);
    await call(e, NOW, "/api/transitions/wrap", { key: it.key }, cal);
    const dump = JSON.stringify([
      (await e.DB.prepare(`SELECT * FROM transition_plans`).all()).results,
      (await e.DB.prepare(`SELECT * FROM transitions`).all()).results,
    ]);
    expect(dump).not.toContain("Acme");
    expect(dump).toContain("Calendar event");
  });

  it("rejects bad input and stops on crisis words", async () => {
    const e = env();
    expect((await call(e, NOW, "/api/transitions/new", { label: "x", at: "25:00" })).status).toBe(400);
    expect((await call(e, NOW, "/api/transitions/plan", { key: "../x", travel: 10 })).status).toBe(400);
    expect((await call(e, NOW, "/api/transitions/after", { id: 99, tags: [] })).status).toBe(400);
    const c = await call(e, NOW, "/api/transitions/new", { label: "I want to end my life", at: "14:00" });
    expect(c.body.crisis.call).toBe("tel:988");
    expect((await e.DB.prepare(`SELECT COUNT(*) AS n FROM transition_plans`).first<any>()).n).toBe(0);
  });
});

describe("transition pushes (cron)", () => {
  it("sends Wrap up then Walk out once each, with plain words", async () => {
    const k = await generateVapidKeys();
    const e = env({ VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey });
    const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    await e.DB.prepare(`INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (?, ?, ?)`)
      .bind("https://web.push.apple.com/abc", b64urlEncode((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer), b64urlEncode(crypto.getRandomValues(new Uint8Array(16)))).run();
    await call(e, T("2026-12-07T17:00:00Z"), "/api/transitions/new", { label: "Dentist", at: "14:00", travel: 20 });
    const sent: Request[] = [];
    const push = (async (input: RequestInfo | URL) => { sent.push(input as Request); return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
    expect(await runTransitionPushes(e, T("2026-12-07T17:50:00Z"), push)).toBe("nothing_due");
    expect(await runTransitionPushes(e, T("2026-12-07T17:56:00Z"), push)).toBe("sent_wrap");
    expect(await runTransitionPushes(e, T("2026-12-07T18:01:00Z"), push)).toBe("nothing_due");
    expect(await runTransitionPushes(e, T("2026-12-07T18:11:00Z"), push)).toBe("sent_walk");
    expect(await runTransitionPushes(e, T("2026-12-07T18:16:00Z"), push)).toBe("nothing_due");
    expect(sent).toHaveLength(2);
    const { pushPayload } = await import("../src/transition");
    for (const kind of ["wrap", "walk"] as const) {
      const p = pushPayload(kind, { key: "m1", kind: "manual", title: "Dentist", start: "2026-12-07T19:00:00Z", location: null, online: false, travel: 20, skip: false, leave_by: "2026-12-07T18:15:00Z", wrap_at: "", walk_at: "", sent: { wrap: false, walk: false } }, "America/New_York");
      expect(`${p.title} ${p.body}`).not.toMatch(FORBIDDEN_PING_WORDS);
      expect(`${p.title} ${p.body}`).not.toContain("—");
    }
  });
  it("does nothing without keys, a phone, or when turned off", async () => {
    expect(await runTransitionPushes(env())).toBe("not_configured");
    const k = await generateVapidKeys();
    expect(await runTransitionPushes(env({ VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey }))).toBe("no_subscription");
  });
});

describe("transition done", () => {
  it("drops a switch from the list once he left for it", async () => {
    const e = env();
    const NOW = T("2026-12-07T17:00:00Z");
    const n = await call(e, NOW, "/api/transitions/new", { label: "Gym", at: "14:00", travel: 10 });
    const w = await call(e, NOW, "/api/transitions/wrap", { key: n.body.key });
    await call(e, T("2026-12-07T18:20:00Z"), "/api/transitions/left", { id: w.body.id });
    expect((await call(e, T("2026-12-07T18:21:00Z"), "/api/transitions")).body.items).toEqual([]);
  });
});
