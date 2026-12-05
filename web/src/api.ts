// API client. Same origin, so Cloudflare Access cookies go with every call.
export type State = Record<string, any> & { step: string };

async function call(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(path, { credentials: "same-origin", ...init });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  if (!res.ok) throw new Error(`Save failed (${res.status}). Check your connection and try again.`);
  return res.json();
}

export const getOnboarding = (): Promise<State> => call("/api/onboarding");

export const act = (body: Record<string, unknown>): Promise<State> =>
  call("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const post = (path: string, body: unknown): Promise<any> =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const sendFeedback = (body: { kind: string; text: string; screen: string; context: Record<string, unknown> }) => post("/api/feedback", body);
export const getFixes = (): Promise<{ fixes: Array<{ id: number; text: string; resolution: string | null }> }> => call("/api/feedback/fixes");
export const markFixesSeen = (ids: number[]) => post("/api/feedback/seen", { ids });
