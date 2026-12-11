// POST /api/voice: "Say more" speech to text (First Uncover, Home capture, Reset).
// - Audio in, transcript out. Nothing is stored: not the audio, not the text. The screen shows the
//   text in the box, Evan checks it, and the feature's own Save stores it as if he typed it.
// - Needs only the Workers AI binding. Without it: 503, and the screen says to type instead.
// - The evening review keeps its own route (/api/evening/voice), which also saves encrypted audio.
import type { Env } from "./env";
import { transcribe, whisperErrorCost, WHISPER_MODEL } from "./evening/routes";
import { writeRunLog } from "./runlog";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_CHARS = 4000;
// Where the recording came from, for example "onboarding:deep:block". Up to 4 parts.
const CONTEXT = /^[a-z0-9_]{1,32}(:[a-z0-9_-]{1,40}){0,3}$/;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleSayMoreVoice(request: Request, env: Env, url: URL, now = new Date()): Promise<Response | null> {
  if (url.pathname !== "/api/voice") return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!env.AI) return json({ error: "voice_not_configured" }, 503);
  const context = url.searchParams.get("context") ?? "";
  if (!CONTEXT.test(context)) return json({ error: "bad_context" }, 400);
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!type.startsWith("audio/") && !type.startsWith("video/")) return json({ error: "audio_required" }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0) return json({ error: "empty_audio" }, 400);
  if (bytes.length > MAX_AUDIO_BYTES) return json({ error: "audio_too_large" }, 413);

  const startedAt = now.toISOString();
  let transcript: string;
  try {
    const t = await transcribe(env, bytes);
    transcript = t.text.slice(0, MAX_CHARS);
    // Estimated Workers AI cost. It counts toward the monthly total that the 80% stop in llm.ts reads.
    await writeRunLog(env.DB, { job: "whisper_say_more", model: WHISPER_MODEL, status: "ok", costUsd: t.costUsd, startedAt });
  } catch (e) {
    await writeRunLog(env.DB, { job: "whisper_say_more", model: WHISPER_MODEL, status: "error", error: String(e).slice(0, 300), costUsd: whisperErrorCost(bytes.length), startedAt });
    return json({ error: "transcribe_failed" }, 502);
  }
  if (!transcript) return json({ error: "no_speech" }, 422);
  return json({ transcript });
}
