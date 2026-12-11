// Compounding Curve API (M5 item 1).
//   GET /api/curve -> { points: weekly cumulative totals, total, this_week, line, kinds: totals per kind }
// Dates only; no text is read. The highest total ever shown is kept in app_settings ('curve_high'), so the curve never
// drops even if a win is deleted or a thread is reopened.
import type { Env } from "./env";
import { localNow, validTimeZone } from "./push/schedule";
import { buildCurve, CURVE_KINDS, curveLine, type CurveKind } from "./shared/curve";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const SOURCES: Record<CurveKind, string> = {
  checkins: `SELECT date AS d FROM checkins WHERE type = 'morning' AND skipped = 0`,
  evenings: `SELECT date AS d FROM evening_reviews WHERE skipped = 0`,
  wins: `SELECT date AS d FROM wins`,
  closed: `SELECT substr(updated_at, 1, 10) AS d FROM threads WHERE status IN ('done','killed') AND merged_into IS NULL AND domain != 'Self'`,
  catches: `SELECT substr(created_at, 1, 10) AS d FROM snap_events WHERE kind = 'about_to'`,
};

export async function getCurve(env: Env, now: Date) {
  const tzRow = await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'timezone'`).first<{ value: string }>().catch(() => null);
  const tz = tzRow?.value && validTimeZone(tzRow.value) ? tzRow.value : "America/New_York";
  const today = localNow(now, tz).date;
  const lists = await Promise.all(CURVE_KINDS.map((k) => env.DB.prepare(SOURCES[k.key]).all<{ d: string }>().then((r) => (r.results ?? []).map((x) => x.d)).catch(() => [] as string[])));
  const high = Number((await env.DB.prepare(`SELECT value FROM app_settings WHERE key = 'curve_high'`).first<{ value: string }>().catch(() => null))?.value ?? 0) || 0;
  const c = buildCurve(lists.flat(), today, high);
  if (c.total > high) {
    await env.DB.prepare(`INSERT INTO app_settings (key, value) VALUES ('curve_high', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(String(c.total)).run();
  }
  return { ...c, line: curveLine(c.total, c.this_week), kinds: CURVE_KINDS.map((k, i) => ({ key: k.key, label: k.label, count: lists[i]!.length })) };
}

export async function handleCurve(request: Request, env: Env, url: URL, deps: { now?: () => Date } = {}): Promise<Response | null> {
  if (!/^\/api\/curve\/?$/.test(url.pathname)) return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
  return json(await getCurve(env, (deps.now ?? (() => new Date()))()));
}
