import { INSTALL_HINT_TEXT, b64urlToBytes, isIos, launchImageLinks, needsInstallForPush } from "./core";

export * from "./core";

const HINT_KEY = "uncover.installHint.hiddenUntil";
const HINT_DAYS = 30;

// PWA glue for every page: service worker, offline outbox, push on/off, iOS install hint, launch images.
// Bundled into /js/pwa.js (web/src/pages/pwa.ts) for pages that only need the glue; other pages import it.

export function pushSupported(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;
}

// ---- Service worker and outbox ------------------------------------------

let registration: ServiceWorkerRegistration | null = null;

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    registration = null;
  }
  return registration;
}

async function reg(): Promise<ServiceWorkerRegistration> {
  return registration ?? (await navigator.serviceWorker.ready);
}

function requestFlush(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.ready
    .then((r) => {
      r.active?.postMessage({ type: "flush" });
      const sync = (r as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync;
      sync?.register("uncover-outbox").catch(() => {});
    })
    .catch(() => {});
}

// ---- Push -----------------------------------------------------------------

export type PushState = "unsupported" | "install_first" | "not_configured" | "blocked" | "off" | "on";

interface PushConfig {
  public_key: string | null;
  configured: boolean;
  active_subscriptions: number;
}

async function api<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T | null }> {
  const res = await fetch(path, { credentials: "same-origin", ...init });
  let body: T | null = null;
  try {
    body = (await res.json()) as T;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

const jsonInit = (method: string, data: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

/** "on" means this phone has a live subscription, permission is granted and the server key is set. */
export async function pushState(): Promise<PushState> {
  if (needsInstallForPush()) return "install_first";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const cfg = await api<PushConfig>("/api/push/config");
  if (!cfg.ok || !cfg.body?.configured) return "not_configured";
  const sub = await (await reg()).pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

function sameKey(sub: PushSubscription, publicKey: string): boolean {
  try {
    const k = sub.options?.applicationServerKey;
    if (!k) return true;
    const a = new Uint8Array(k);
    const b = b64urlToBytes(publicKey);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  } catch {
    return true;
  }
}

/** Must run inside a tap handler: iOS asks for permission only after a user gesture. */
export async function enablePush(): Promise<{ ok: boolean; state: PushState }> {
  if (needsInstallForPush()) return { ok: false, state: "install_first" };
  if (!pushSupported()) return { ok: false, state: "unsupported" };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, state: permission === "denied" ? "blocked" : "off" };
  const cfg = await api<PushConfig>("/api/push/config");
  if (!cfg.ok || !cfg.body?.public_key) return { ok: false, state: "not_configured" };
  const r = await reg();
  let sub = await r.pushManager.getSubscription();
  if (sub && !sameKey(sub, cfg.body.public_key)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(cfg.body.public_key) });
  const saved = await api("/api/push/subscribe", jsonInit("POST", sub.toJSON()));
  return { ok: saved.ok, state: saved.ok ? "on" : "off" };
}

export async function disablePush(): Promise<{ ok: boolean; state: PushState }> {
  if (!pushSupported()) return { ok: true, state: "off" };
  const sub = await (await reg()).pushManager.getSubscription();
  if (sub) {
    await api("/api/push/unsubscribe", jsonInit("POST", { endpoint: sub.endpoint }));
    await sub.unsubscribe().catch(() => false);
  }
  return { ok: true, state: "off" };
}

export function sendTestPush(): Promise<{ ok: boolean; status: number; body: unknown }> {
  return api("/api/push/test", jsonInit("POST", {}));
}

export interface EveningSettings {
  enabled: boolean;
  time: string;
  timezone: string;
}

export function getEveningSettings() {
  return api<EveningSettings>("/api/settings/evening");
}

export function saveEveningSettings(patch: Partial<EveningSettings>) {
  return api<EveningSettings>("/api/settings/evening", jsonInit("PUT", patch));
}

// ---- iOS install hint ------------------------------------------------------

function hintHidden(): boolean {
  try {
    return Number(localStorage.getItem(HINT_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

function hideHint(days: number): void {
  try {
    localStorage.setItem(HINT_KEY, String(Date.now() + days * 86_400_000));
  } catch {
    /* storage can be off; the hint then shows again next time */
  }
}


/** The hint element. `inline` renders it in a card (settings); otherwise it is a small bar at the bottom of the screen. */
export function installHintElement(opts: { inline?: boolean } = {}): HTMLElement {
  const el = document.createElement("div");
  el.className = "uc-install-hint";
  el.setAttribute("role", "note");
  el.style.cssText = opts.inline
    ? "border:1px solid rgba(226,178,90,.35);border-radius:16px;padding:16px;margin:0 0 16px;background:rgba(226,178,90,.06);font:15px/1.45 Inter,system-ui,sans-serif"
    : "position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:50;display:flex;gap:12px;align-items:center;border:1px solid rgba(226,178,90,.35);border-radius:16px;padding:12px 12px 12px 16px;color:#EDE3D1;background:#16213A;box-shadow:0 8px 24px rgba(0,0,0,.35);font:15px/1.4 Inter,system-ui,sans-serif";
  const text = document.createElement("p");
  text.style.cssText = "margin:0;flex:1";
  text.textContent = INSTALL_HINT_TEXT;
  el.appendChild(text);
  if (!opts.inline) {
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Not now";
    close.style.cssText = "min-height:56px;min-width:56px;padding:0 14px;border:0;border-radius:12px;background:transparent;color:#E2B25A;font:inherit;font-weight:600";
    close.addEventListener("click", () => {
      hideHint(HINT_DAYS);
      el.remove();
    });
    el.appendChild(close);
  }
  return el;
}

export function mountInstallHint(): void {
  if (!needsInstallForPush() || hintHidden() || document.querySelector(".uc-install-hint")) return;
  // Pages that show the hint inline (settings) opt out of the floating bar.
  if (document.body?.dataset.installHint === "inline") return;
  const bar = installHintElement();
  document.body.appendChild(bar);
  // The bar floats over the page. Reserve room under the content, so it never covers a button (Evan, 2026-12-05:
  // the bar sat on top of Save in First Uncover and blocked the next step).
  const pad = () => {
    document.documentElement.style.setProperty("--hint-space", bar.isConnected && !bar.hidden ? `${bar.offsetHeight + 24}px` : "0px");
  };
  new ResizeObserver(pad).observe(bar);
  // While he types, the keyboard is up and space is short: hide the bar until the field loses focus.
  const typing = (e: Event) => e.target instanceof HTMLElement && e.target.matches("input, textarea, [contenteditable]");
  const onIn = (e: Event) => { if (typing(e)) { bar.hidden = true; bar.style.display = "none"; pad(); } };
  const onOut = () => setTimeout(() => { if (!typing({ target: document.activeElement } as unknown as Event)) { bar.hidden = false; bar.style.display = "flex"; pad(); } }, 0);
  document.addEventListener("focusin", onIn);
  document.addEventListener("focusout", onOut);
  bar.querySelector("button")?.addEventListener("click", () => {
    document.removeEventListener("focusin", onIn);
    document.removeEventListener("focusout", onOut);
    document.documentElement.style.setProperty("--hint-space", "0px");
  });
  pad();
}

// ---- iOS launch images (added at run time, like pwacompat, to keep the HTML head small) -----------

export function addLaunchImages(doc: Document = document): void {
  if (!isIos() || doc.querySelector('link[rel="apple-touch-startup-image"]')) return;
  for (const l of launchImageLinks()) {
    const link = doc.createElement("link");
    link.rel = "apple-touch-startup-image";
    link.href = l.href;
    link.media = l.media;
    doc.head.appendChild(link);
  }
}

// ---- Boot -----------------------------------------------------------------

/** Safe to call more than once (several bundles may include this module). */
export function start(): void {
  const g = globalThis as { __uncoverPwaStarted?: boolean };
  if (g.__uncoverPwaStarted) return;
  g.__uncoverPwaStarted = true;
  addLaunchImages();
  registerServiceWorker().then(requestFlush);
  addEventListener("online", requestFlush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") requestFlush();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
      const d = (e.data ?? {}) as { type?: string; url?: unknown; pending?: number };
      if (d.type === "open" && typeof d.url === "string" && d.url.startsWith("/") && !d.url.startsWith("//")) {
        // The app router can take it without a reload (call preventDefault); otherwise load the page.
        const ev = new CustomEvent("uncover:open", { detail: { url: d.url }, cancelable: true });
        if (dispatchEvent(ev)) location.assign(d.url);
      }
      if (d.type === "outbox") dispatchEvent(new CustomEvent("uncover:outbox", { detail: { pending: d.pending } }));
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountInstallHint);
  else mountInstallHint();
}
