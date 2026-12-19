// POST /api/coach/speak { text } -> audio (the coach's voice in talk mode).
// - Workers AI text to speech (Deepgram Aura 2, Cloudflare-hosted, zero data retention). Nothing is stored:
//   not the text, not the audio. The text is a coach reply the phone already shows.
// - Cost ($0.03 per 1,000 characters) goes to run_log and counts toward the monthly cap, like Whisper.
// - Fails closed on the budget like callClaude: over the 80% stop, or no cap outside local dev, answers 402.
//   Then the phone uses its own free device voice. Without the AI binding: 503, same fallback.
import type { Env } from "./env";
import { BUDGET_STOP_FRACTION, budgetCap } from "./llm";
import { monthToDateCost, writeRunLog } from "./runlog";

export const TTS_MODEL = "@cf/deepgram/aura-2-en";
export const TTS_USD_PER_1K_CHARS = 0.03;
export const MAX_SPEAK_CHARS = 2000;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Plain words for the voice: no markdown marks, no links, no list bullets, one line. */
export function speakable(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SPEAK_CHARS);
}

export const ttsCost = (chars: number): number => (chars / 1000) * TTS_USD_PER_1K_CHARS;

async function toAudio(out: unknown): Promise<{ body: BodyInit; type: string } | null> {
  if (out instanceof Response) return out.ok ? { body: await out.arrayBuffer(), type: out.headers.get("content-type") || "audio/mpeg" } : null;
  if (out instanceof ReadableStream) return { body: await new Response(out).arrayBuffer(), type: "audio/mpeg" };
  if (out instanceof ArrayBuffer || ArrayBuffer.isView(out)) return { body: out as ArrayBuffer, type: "audio/mpeg" };
  const audio = (out as { audio?: unknown } | null)?.audio;
  if (typeof audio === "string") {
    const bin = atob(audio);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { body: bytes, type: "audio/mpeg" };
  }
  return null;
}

export async function handleSpeak(request: Request, env: Env, url: URL, now = new Date()): Promise<Response | null> {
  if (url.pathname !== "/api/coach/speak") return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!env.AI) return json({ error: "voice_not_configured" }, 503);
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? speakable(body.text) : "";
  if (!text) return json({ error: "bad_request", reason: "text is required" }, 400);

  const startedAt = now.toISOString();
  const base = { job: "tts_coach", model: TTS_MODEL, startedAt };
  const cap = budgetCap(env);
  if (cap === null && env.ENVIRONMENT !== "local") {
    await writeRunLog(env.DB, { ...base, status: "skipped_budget", error: "MONTHLY_BUDGET_USD is not set" });
    return json({ error: "budget" }, 402);
  }
  if (cap !== null && (await monthToDateCost(env.DB, now)) >= cap * BUDGET_STOP_FRACTION) {
    await writeRunLog(env.DB, { ...base, status: "skipped_budget", error: "monthly budget stop" });
    return json({ error: "budget" }, 402);
  }
  try {
    const out = await env.AI.run(TTS_MODEL, { text, encoding: "mp3" }, { returnRawResponse: true });
    const audio = await toAudio(out);
    if (!audio) throw new Error("no audio in the reply");
    await writeRunLog(env.DB, { ...base, status: "ok", costUsd: ttsCost(text.length) });
    return new Response(audio.body, { headers: { "content-type": audio.type, "cache-control": "no-store" } });
  } catch (e) {
    await writeRunLog(env.DB, { ...base, status: "error", error: String(e).slice(0, 300) });
    return json({ error: "speak_failed" }, 502);
  }
}
