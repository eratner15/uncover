// Evening review API client. Same origin: Cloudflare Access cookies go with every call.
import type { Fields } from "./model";

export interface EveningState {
  date: string;
  review: (Fields & { id: number; skipped: boolean }) | null;
  top_three: { items: string[]; done: boolean[] } | null;
  suggested_win: string | null;
  voice: boolean;
  touched?: Array<{ id: number; name: string; next_step: string | null }>;
}

export type Parsed =
  | { crisis: true }
  | { crisis: false; fields: Fields; ideas: string[]; win_domain: string | null; transcript?: string; voice_note_id?: number };

export interface Win { id: number; date: string; text: string; domain: string | null }

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin", ...init });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, String(body.error ?? res.status));
  return body as T;
}

const postJson = <T>(path: string, data: unknown) =>
  call<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

export const getEvening = () => call<EveningState>("/api/evening");
export const parseText = (text: string) => postJson<Parsed>("/api/evening/parse", { text });
export const sendVoice = (blob: Blob) =>
  call<Parsed>("/api/evening/voice", { method: "POST", headers: { "content-type": blob.type || "audio/webm" }, body: blob });
export const saveReview = (data: {
  fields: Fields; ideas: string[]; win_domain: string | null; voice_note_id: number | null; completion_seconds: number; top_three_done: boolean[] | null;
}) => postJson<{ ok: true; win_id: number | null; tomorrow_first_step: string | null }>("/api/evening", data);
export const saveThreadLines = (updates: Array<{ thread_id: number; line: string }>) => postJson<{ ok: true; saved: number } | { crisis: true }>("/api/evening/threads", { updates });
export const saveCatch = (day: string) => postJson<{ ok: true; saved: boolean }>("/api/catch", { day });
export const skipReview = (completion_seconds: number) => postJson<{ ok: true; already: boolean }>("/api/evening/skip", { completion_seconds });
export const getWins = (domain: string | null) =>
  call<{ wins: Win[]; total: number; by_domain: Record<string, number> }>(`/api/wins${domain ? `?domain=${encodeURIComponent(domain)}` : ""}`);
