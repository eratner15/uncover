import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { isIos, isStandalone, launchImageLinks, needsInstallForPush, queuedPost, LAUNCH_SCREENS, INSTALL_HINT_TEXT } from "../web/src/pwa/core";
import { LAUNCH_SCREENS as GENERATED_SCREENS, ICON_SIZES } from "../scripts/icons";
import { EVENING_URL } from "../src/push/schedule";

const pub = join(__dirname, "..", "web", "public");
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const nav = (ua: string, extra: Record<string, unknown> = {}) => ({ userAgent: ua, platform: "iPhone", maxTouchPoints: 5, ...extra });

describe("install detection", () => {
  it("knows iPhone and iPad (desktop mode) and not Android", () => {
    expect(isIos(nav(IPHONE))).toBe(true);
    expect(isIos({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Linux; Android 15", platform: "Linux", maxTouchPoints: 5 })).toBe(false);
  });

  it("shows the install hint only on iOS in the browser, not in the installed app", () => {
    const browser = { navigator: nav(IPHONE), matchMedia: () => ({ matches: false }) };
    const installed = { navigator: nav(IPHONE, { standalone: true }), matchMedia: () => ({ matches: false }) };
    const installedMq = { navigator: nav(IPHONE), matchMedia: () => ({ matches: true }) };
    expect(needsInstallForPush(browser)).toBe(true);
    expect(isStandalone(installed)).toBe(true);
    expect(needsInstallForPush(installed)).toBe(false);
    expect(needsInstallForPush(installedMq)).toBe(false);
    expect(INSTALL_HINT_TEXT).not.toMatch(/—/);
  });
});

describe("manifest, icons and launch images", () => {
  const manifest = JSON.parse(readFileSync(join(pub, "manifest.webmanifest"), "utf8"));

  it("has an installable manifest in the prototype palette", () => {
    expect(manifest).toMatchObject({ name: "Uncover", display: "standalone", scope: "/", background_color: "#0E1626", theme_color: "#0E1626" });
    const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}:${i.purpose ?? "any"}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const i of manifest.icons) expect(existsSync(join(pub, i.src)), i.src).toBe(true);
    expect(manifest.shortcuts[0].url).toBe(EVENING_URL);
  });

  it("has every icon file and an opaque apple-touch-icon", () => {
    for (const s of ICON_SIZES) expect(existsSync(join(pub, "icons", `icon-${s}.png`)), `icon-${s}`).toBe(true);
    const png = readFileSync(join(pub, "apple-touch-icon.png"));
    expect(png.readUInt32BE(16)).toBe(180);
    expect(png[25]).toBe(2); // color type RGB, no alpha
  });

  it("links a launch image for every generated iPhone size", () => {
    expect(LAUNCH_SCREENS).toEqual(GENERATED_SCREENS);
    for (const l of launchImageLinks()) expect(existsSync(join(pub, l.href)), l.href).toBe(true);
  });

  it("puts the PWA head on the app pages, with the manifest sent with credentials (Access)", () => {
    for (const page of ["index.html", "settings.html"]) {
      const html = readFileSync(join(pub, page), "utf8");
      expect(html, page).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">');
      expect(html, page).toContain('name="apple-mobile-web-app-capable" content="yes"');
      expect(html, page).toContain('rel="apple-touch-icon"');
    }
  });
});

describe("queuedPost", () => {
  it("marks writes for the outbox and reports a queued answer", async () => {
    let seen: RequestInit | undefined;
    const f = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen = init;
      return new Response(JSON.stringify({ ok: true, queued: true }), { status: 202, headers: { "x-uncover-queued": "1" } });
    }) as typeof fetch;
    const r = await queuedPost("/api/ideas", { text: "x" }, "POST", f);
    expect(r).toMatchObject({ ok: true, status: 202, queued: true });
    const h = seen!.headers as Record<string, string>;
    expect(h["x-uncover-queue"]).toBe("1");
    expect(h["x-idempotency-key"]).toMatch(/.{8,}/);
  });

  it("reports a network failure without a service worker", async () => {
    const r = await queuedPost("/api/ideas", {}, "POST", (async () => { throw new TypeError("offline"); }) as typeof fetch);
    expect(r).toEqual({ ok: false, status: 0, queued: false, body: null });
  });
});

// ---- Service worker outbox core (classic script) ----------------------------

type Item = { id: string; url: string; method: string; headers: Record<string, string>; body: string | null; createdAt: string; attempts: number; lastStatus?: number };
interface Outbox {
  isDone(s: number): boolean;
  makeItem(url: string, method: string, headers: Record<string, string>, body: string): Item;
  flush(store: unknown, f: (url: string, init: RequestInit) => Promise<{ status: number }>): Promise<{ sent: number; left: number }>;
}

function loadOutbox(): Outbox {
  const ctx: Record<string, unknown> = { crypto: globalThis.crypto, Date, Promise, Math, Object, String };
  ctx.self = ctx;
  runInNewContext(readFileSync(join(pub, "sw-outbox.js"), "utf8"), ctx);
  return ctx.UncoverOutbox as Outbox;
}

function memStore(items: Item[]) {
  const m = new Map(items.map((i) => [i.id, i]));
  return {
    m,
    all: async () => [...m.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    put: async (i: Item) => void m.set(i.id, i),
    remove: async (id: string) => void m.delete(id),
  };
}

describe("offline outbox", () => {
  const O = loadOutbox();
  const item = (id: string, t: string): Item => ({ id, url: "/api/ideas", method: "POST", headers: {}, body: `{"id":"${id}"}`, createdAt: t, attempts: 0 });

  it("keeps only the headers the server needs and reuses the idempotency key", () => {
    const i = O.makeItem("/api/ideas", "POST", { "Content-Type": "application/json", "x-idempotency-key": "k1", cookie: "secret", "x-uncover-queue": "1" }, "{}");
    expect(i.headers).toEqual({ "content-type": "application/json", "x-idempotency-key": "k1" });
    expect(i.id).toBe("k1");
  });

  it("sends oldest first and removes what the server saved (2xx or 409 duplicate)", async () => {
    const s = memStore([item("b", "2026-12-05T02:00:00Z"), item("a", "2026-12-05T01:00:00Z")]);
    const order: string[] = [];
    const r = await O.flush(s, async (_u, init) => {
      order.push(String(init.body));
      return { status: order.length === 1 ? 201 : 409 };
    });
    expect(order).toEqual(['{"id":"a"}', '{"id":"b"}']);
    expect(r).toEqual({ sent: 2, left: 0 });
    expect(s.m.size).toBe(0);
  });

  it("stops and keeps everything when offline, on an Access redirect or 401, or a server error", async () => {
    for (const fail of [() => Promise.reject(new TypeError("offline")), () => Promise.resolve({ status: 0 }), () => Promise.resolve({ status: 401 }), () => Promise.resolve({ status: 503 })]) {
      const s = memStore([item("a", "1"), item("b", "2")]);
      const r = await O.flush(s, fail);
      expect(r).toEqual({ sent: 0, left: 2 });
      expect(s.m.size).toBe(2);
    }
  });
});

// ---- Service worker push handlers ----------------------------------------------

function loadServiceWorker() {
  const listeners: Record<string, (e: unknown) => void> = {};
  const shown: Array<{ title: string; opts: Record<string, unknown> }> = [];
  const opened: string[] = [];
  const ctx: Record<string, unknown> = {
    URL, Response, Request, Promise, JSON, Date, Math, Object, String, setTimeout, atob, crypto: globalThis.crypto, Uint8Array,
    location: { origin: "https://uncover.cafecito-ai.com" },
    addEventListener: (t: string, f: (e: unknown) => void) => (listeners[t] = f),
    registration: { showNotification: async (title: string, opts: Record<string, unknown>) => void shown.push({ title, opts }) },
    clients: { matchAll: async () => [], openWindow: async (u: string) => void opened.push(u), claim: async () => {} },
    caches: {},
    indexedDB: {},
    importScripts: () => {},
    UncoverOutbox: { idbStore: () => ({}), QUEUE_HEADER: "x-uncover-queue" },
  };
  ctx.self = ctx;
  runInNewContext(readFileSync(join(pub, "sw.js"), "utf8"), ctx);
  return { listeners, shown, opened };
}

async function fire(listener: ((e: unknown) => void) | undefined, e: Record<string, unknown>) {
  let p: Promise<unknown> = Promise.resolve();
  listener!({ ...e, waitUntil: (x: Promise<unknown>) => (p = x) });
  await p;
}

describe("service worker push", () => {
  it("shows the evening notification from the payload and opens the evening review with the mic", async () => {
    const sw = loadServiceWorker();
    await fire(sw.listeners.push, { data: { json: () => ({ title: "Evening review", body: "One note.", url: "/evening?mic=1", tag: "uncover-evening" }) } });
    expect(sw.shown).toHaveLength(1);
    expect(sw.shown[0]).toMatchObject({ title: "Evening review", opts: { body: "One note.", tag: "uncover-evening", data: { url: "/evening?mic=1" } } });
    let closed = false;
    await fire(sw.listeners.notificationclick, { notification: { data: sw.shown[0]!.opts.data, close: () => (closed = true) } });
    expect(closed).toBe(true);
    expect(sw.opened).toEqual(["https://uncover.cafecito-ai.com/evening?mic=1"]);
  });

  it("falls back to calm defaults and never opens another site", async () => {
    const sw = loadServiceWorker();
    await fire(sw.listeners.push, { data: null });
    expect(sw.shown[0]).toMatchObject({ title: "Evening review", opts: { data: { url: "/evening?mic=1" } } });
    await fire(sw.listeners.push, { data: { json: () => ({ url: "https://evil.example.com/" }) } });
    expect((sw.shown[1]!.opts.data as { url: string }).url).toBe("/evening?mic=1");
  });
});
