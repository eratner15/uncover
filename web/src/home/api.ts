// Client for the Home v1 API (src/home.ts). Same origin, so the Access cookie goes with every call.
import { queuedPost } from "../pwa/core";

export interface TopItem { text: string; done: boolean }
export interface HomeData {
  date: string;
  one_thing: { thread_id: number; name: string; next_step: string | null; why?: string | null } | null;
  now_state?: { energy: "low" | "medium" | "high" | null; minutes: number | null } | null;
  top_three: { items: TopItem[]; saved: boolean; travel?: boolean };
  travel?: boolean;
  outcomes: { on_time_exits: number; threads_closed: number; wins: number; first_steps: number; line: string | null };
  ideas_cooling: number;
  focus_seconds: number;
}
export interface Crisis { crisis: true; title: string; body: string; call: string; text: string }
export interface FrozenStep { step: string; source: "coach" | "fallback"; thread: { id: number; name: string } | null; focus_seconds: number; breath_seconds: number }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin", ...init });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`That did not save (${res.status}). Check your connection and try again.`);
  return (await res.json()) as T;
}
const post = <T>(path: string, body: unknown): Promise<T> =>
  call<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const getHome = (): Promise<HomeData> => call("/api/home");
export const saveNow = (b: { energy?: string; minutes?: number }): Promise<HomeData> => post("/api/home/now", b);
export const setTop = (index: number, done: boolean, text: string) => post<{ items: TopItem[] }>("/api/home/top", { index, done, text });
export const getFrozen = (): Promise<{ question: string; threads: Array<{ id: number; name: string; domain: string }> }> => call("/api/home/frozen");
export const frozenStep = (pick: { thread_id: number; too_big?: string } | { text: string }): Promise<FrozenStep | Crisis> => post("/api/home/frozen", pick);
export const focusDone = (body: { thread_id: number | null; step: string; seconds: number; started: boolean; from: "frozen" | "next_step" }) =>
  post<{ ok: true; message: string }>("/api/home/frozen/done", body);

export type CaptureResult =
  | { kind: "saved"; message: string }
  | { kind: "queued" }
  | { kind: "crisis"; crisis: Crisis }
  | { kind: "error"; message: string };

/** A capture must never be lost: offline, the service worker keeps it on the phone and sends it later. */
export async function capture(text: string): Promise<CaptureResult> {
  const r = await queuedPost("/api/home/capture", { text });
  const body = r.body as Partial<Crisis> & { message?: string } | null;
  if (r.queued) return { kind: "queued" };
  if (r.ok && body?.crisis) return { kind: "crisis", crisis: body as Crisis };
  if (r.ok && body?.message) return { kind: "saved", message: body.message };
  if (r.status === 401) return { kind: "error", message: "Your session ended. Reload the page to sign in again." };
  return { kind: "error", message: "That did not save. Your words are still here. Try again." };
}
