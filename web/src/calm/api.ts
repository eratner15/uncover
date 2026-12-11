// Client for the calm sessions API. Mood is sent over HTTPS and encrypted by the Worker before D1.
import type { CalmTrigger, Mood } from "../../../src/shared/breath";
import type { CalmKind } from "../../../src/shared/calmTools";

export interface CalmSessionLog {
  protocol: CalmKind;
  variant?: string | null;
  trigger: CalmTrigger;
  duration_seconds: number;
  mood_before: Mood | null;
  mood_after: Mood | null;
}

export async function logCalmSession(log: CalmSessionLog, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const r = await fetchImpl("/api/calm/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(log),
      keepalive: true,
    });
    return r.ok;
  } catch {
    return false;
  }
}
