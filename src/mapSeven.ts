// The saved active 7 from Your Map (M10 item 3). Needs Evan N (2026-12-15): "one order everywhere". Once he accepts
// the 7 on the Map, Home and the coach read the same order. With no accepted 7, they keep their own order.
import type { Env } from "./env";

export interface SavedSeven { ids: number[]; accepted_at: string | null }

/** The newest saved 7 (accepted or changed), or null. */
export async function savedSeven(env: Env): Promise<SavedSeven | null> {
  const r = await env.DB.prepare(`SELECT thread_ids, accepted_at FROM map_seven ORDER BY id DESC LIMIT 1`).first<{ thread_ids: string; accepted_at: string | null }>().catch(() => null);
  if (!r) return null;
  try {
    const ids = JSON.parse(r.thread_ids) as unknown;
    return Array.isArray(ids) ? { ids: ids.filter((x): x is number => Number.isInteger(x)), accepted_at: r.accepted_at } : null;
  } catch {
    return null;
  }
}

/** The accepted 7 in his Map order, or null when he has not accepted a 7 yet. Later swaps keep it accepted. */
export async function acceptedSevenIds(env: Env): Promise<number[] | null> {
  const s = await savedSeven(env);
  return s?.accepted_at ? s.ids : null;
}
