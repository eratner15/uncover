import { describe, expect, it } from "vitest";
import { makeD1 } from "./d1";
import { handle } from "../src/index";
import { calendarDay, recordCalendarHealth } from "../src/morning";
import { CONNECTORS, healthLine } from "../src/shared/connectors";
import type { Env } from "../src/env";

const NOW = new Date("2026-12-06T12:00:00Z");

describe("connector health lines", () => {
  it("says what state each source is in, in plain words", () => {
    expect(healthLine(undefined, false, NOW)).toEqual({ state: "off", line: "Not connected." });
    expect(healthLine({ connector: "github", status: "not_connected", consecutive_failures: 0, last_success_at: null }, true, NOW).state).toBe("waiting");
    expect(healthLine({ connector: "github", status: "ok", consecutive_failures: 0, last_success_at: "2026-12-06T09:00:00Z" }, true, NOW).line).toBe("Working. Last read 3 hours ago.");
    expect(healthLine({ connector: "github", status: "failing", consecutive_failures: 2, last_success_at: "2026-12-04T12:00:00Z" }, true, NOW).line).toBe("Not working. 2 failed reads in a row. Last worked 2 days ago.");
  });
  it("covers every seeded connector, each with reads and never", () => {
    expect(CONNECTORS.map((c) => c.key).sort()).toEqual(["github", "gmail", "google_calendar", "notion", "outlook_calendar", "outlook_mail"]);
    for (const c of CONNECTORS) expect(c.reads && c.never).toBeTruthy();
  });
});

describe("calendar health", () => {
  const G = "https://calendar.google.com/calendar/ical/x/private-abc/basic.ics";
  const O = "https://outlook.office365.com/owa/calendar/y/reachcalendar.ics";
  const ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";

  it("a read marks the feed ok; two failures mark it failing; no URL is ever stored", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local", CALENDAR_ICS_URLS: `${G} ${O}` };
    await calendarDay(env, "2026-12-06", "America/New_York", async (u) => { if (u === O) throw new Error(`boom ${u}`); return ics; });
    const g = await env.DB.prepare(`SELECT status, last_error FROM connector_health WHERE connector = 'google_calendar'`).first<any>();
    expect(g.status).toBe("ok");
    let o = await env.DB.prepare(`SELECT status, consecutive_failures, last_error FROM connector_health WHERE connector = 'outlook_calendar'`).first<any>();
    expect(o).toEqual({ status: "not_connected", consecutive_failures: 1, last_error: "feed read failed" });
    await calendarDay(env, "2026-12-06", "America/New_York", async (u) => { if (u === O) throw new Error("boom"); return ics; });
    o = await env.DB.prepare(`SELECT status FROM connector_health WHERE connector = 'outlook_calendar'`).first<any>();
    expect(o.status).toBe("failing");
    const all = JSON.stringify((await env.DB.prepare(`SELECT * FROM connector_health`).all()).results);
    expect(all).not.toContain("private-abc");
    expect(all).not.toContain("reachcalendar");
  });

  it("success writes at most once per 15 minutes", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local" };
    await recordCalendarHealth(env, [{ name: "Google", ok: true }], NOW);
    await recordCalendarHealth(env, [{ name: "Google", ok: true }], new Date(NOW.getTime() + 5 * 60000));
    expect(await env.DB.prepare(`SELECT last_success_at FROM connector_health WHERE connector = 'google_calendar'`).first("last_success_at")).toBe(NOW.toISOString());
    await recordCalendarHealth(env, [{ name: "Google", ok: true }], new Date(NOW.getTime() + 16 * 60000));
    expect(await env.DB.prepare(`SELECT last_success_at FROM connector_health WHERE connector = 'google_calendar'`).first("last_success_at")).toBe(new Date(NOW.getTime() + 16 * 60000).toISOString());
  });

  it("GET /api/connectors lists all six with lines, and never a URL or token", async () => {
    const env: Env = { DB: makeD1(), ENVIRONMENT: "local", CALENDAR_ICS_URLS: G, GITHUB_TOKEN: "ghp_secret_value", APP_PASSWORD: "pw" } as Env;
    // Sign in through the app password, as the phone does.
    const login = await handle(new Request("https://x/api/login", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" }, body: JSON.stringify({ password: "pw" }) }), env);
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0]!;
    const r = await handle(new Request("https://x/api/connectors", { headers: { cookie } }), env);
    expect(r.status).toBe(200);
    const text = await r.text();
    const body = JSON.parse(text) as { connectors: Array<{ key: string; state: string; configured: boolean }> };
    expect(body.connectors.map((c) => [c.key, c.state])).toEqual([
      ["google_calendar", "waiting"], ["outlook_calendar", "off"], ["github", "waiting"], ["gmail", "off"], ["outlook_mail", "off"], ["notion", "off"],
    ]);
    expect(text).not.toContain("ghp_secret_value");
    expect(text).not.toContain("private-abc");
  });
});
