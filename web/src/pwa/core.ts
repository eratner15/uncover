// DOM-free PWA helpers (unit tested in node). The DOM parts live in ./index.ts.

export const EVENING_URL = "/evening?mic=1";

export type NavLike = { userAgent?: string; platform?: string; maxTouchPoints?: number; standalone?: boolean };
export type WinLike = { navigator?: NavLike; matchMedia?: (q: string) => { matches: boolean } };

export function isIos(nav: NavLike | undefined = (globalThis as { navigator?: NavLike }).navigator): boolean {
  if (!nav) return false;
  return /iPhone|iPad|iPod/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && (nav.maxTouchPoints || 0) > 1);
}

export function isStandalone(win: WinLike = globalThis as unknown as WinLike): boolean {
  try {
    if (win.matchMedia && win.matchMedia("(display-mode: standalone)").matches) return true;
  } catch {
    /* ignore */
  }
  return !!(win.navigator && win.navigator.standalone === true);
}

/** iOS shows web push only for apps added to the Home Screen (iOS 16.4 and later). */
export function needsInstallForPush(win: WinLike = globalThis as unknown as WinLike): boolean {
  return isIos(win.navigator) && !isStandalone(win);
}

export function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface QueuedResult {
  ok: boolean;
  status: number;
  /** true when the write is kept on the phone and will be sent later. */
  queued: boolean;
  body: unknown;
}

/**
 * POST (or PUT) JSON that must never be lost, for example a "Tell me anything" capture.
 * Online: a normal request. Offline, or the Access sign-in ran out: the service worker keeps it on the phone and
 * answers 202 { queued: true }. It is sent later, in order, with the same x-idempotency-key.
 * Without a service worker (first visit), a network failure is reported as ok: false, queued: false.
 */
export async function queuedPost(url: string, data: unknown, method: "POST" | "PUT" = "POST", fetchImpl: typeof fetch = fetch): Promise<QueuedResult> {
  const key = typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method,
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-uncover-queue": "1", "x-idempotency-key": key },
      body: JSON.stringify(data),
    });
  } catch {
    return { ok: false, status: 0, queued: false, body: null };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, queued: res.headers.get("x-uncover-queued") === "1", body };
}

export const INSTALL_HINT_TEXT = "To get the evening ping, add Uncover to your Home Screen. Tap Share, then Add to Home Screen. Then open Uncover from there.";

/** [css width, css height, pixel ratio]. Must match scripts/icons.ts LAUNCH_SCREENS. */
export const LAUNCH_SCREENS: ReadonlyArray<readonly [number, number, number]> = [
  [440, 956, 3], [402, 874, 3], [430, 932, 3], [393, 852, 3], [428, 926, 3],
  [390, 844, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [375, 667, 2],
];

export function launchImageLinks(): Array<{ href: string; media: string }> {
  return LAUNCH_SCREENS.map(([w, h, r]) => ({
    href: `/icons/launch-${w * r}x${h * r}.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
  }));
}

