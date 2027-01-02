import { describe, expect, it } from "vitest";
import { handleMorning } from "../src/morning";
import { decryptField, importKey } from "../src/crypto";
import { freeBlocks, meetingMinutes, prefillTopThree, firstPhysicalStep, threadForTask } from "../src/shared/morning";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 7)));
const NOW = new Date("2026-12-07T12:30:00Z"); // 7:30 AM in New York, Monday
const env = (extra: Partial<Env> = {}): Env => ({ DB: makeD1(), ENVIRONMENT: "local", ...extra });
const get = async (e: Env, fetcher?: (u: string) => Promise<string>) =>
  (await (await handleMorning(new Request("https://x/api/morning"), e, new URL("https://x/api/morning"), { now: NOW, fetch: fetcher }))!.json()) as any;
const post = async (e: Env, body: unknown) => {
  const r = (await handleMorning(new Request("https://x/api/morning", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), e, new URL("https://x/api/morning"), { now: NOW }))!;
  return { status: r.status, body: (await r.json()) as any };
};
const ICS = (summary: string, start: string, end: string) =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${summary}\r\nSUMMARY:${summary}\r\nDTSTART:${start}\r\nDTEND:${end}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

async function seedFocus(e: Env) {
  await e.DB.prepare(`UPDATE threads SET focus_slot = NULL`).run();
  const ids = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 2`).all<{ id: number }>()).results.map((r) => r.id);
  await e.DB.prepare(`UPDATE threads SET focus_slot = 1, name = 'Zenith', next_step = 'send the proposal' WHERE id = ?`).bind(ids[0]).run();
  await e.DB.prepare(`UPDATE threads SET focus_slot = 2, name = 'LCS', next_step = 'review the model' WHERE id = ?`).bind(ids[1]).run();
  await e.DB.prepare(`INSERT INTO evening_reviews (date, tomorrow_first_step) VALUES ('2026-12-06', 'Call the bank')`).run();
}

describe("morning launch API", () => {
  it("pre-fills the top three from last night and the focus threads, without calendars", async () => {
    const e = env();
    await seedFocus(e);
    const m = await get(e);
    expect(m.date).toBe("2026-12-07");
    expect(m.hour).toBe(7);
    expect(m.launched).toBe(false);
    expect(m.calendar.connected).toBe(false);
    expect(m.suggested).toEqual(["Call the bank", "Zenith: send the proposal", "LCS: review the model"]);
    expect(m.focus[0].name).toBe("Zenith");
  });

  it("leads with the accepted Map 7 over focus picks, skipping closed threads (Needs Evan N)", async () => {
    const e = env();
    await seedFocus(e);
    const ids = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 5`).all<{ id: number }>()).results.map((r) => r.id);
    await e.DB.prepare(`UPDATE threads SET name = 'Closed one', status = 'done' WHERE id = ?`).bind(ids[4]).run();
    await e.DB.prepare(`UPDATE threads SET name = 'Third', status = 'active', next_step = NULL WHERE id = ?`).bind(ids[2]).run();
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change, accepted_at) VALUES (?, 'accept', ?)`)
      .bind(JSON.stringify([ids[4], ids[2], ids[1], ids[0]]), NOW.toISOString()).run();
    const m = await get(e);
    expect(m.focus.map((t: any) => t.name)).toEqual(["Third", "LCS", "Zenith"]);
  });

  it("keeps focus picks when the Map 7 is only saved, not accepted", async () => {
    const e = env();
    await seedFocus(e);
    const ids = (await e.DB.prepare(`SELECT id FROM threads ORDER BY id LIMIT 2`).all<{ id: number }>()).results.map((r) => r.id);
    await e.DB.prepare(`INSERT INTO map_seven (thread_ids, change) VALUES (?, 'swap')`).bind(JSON.stringify([ids[1], ids[0]])).run();
    expect((await get(e)).focus[0].name).toBe("Zenith");
  });

  it("reads both calendars, never returns the feed URLs, and survives one failing feed", async () => {
    const e = env({ CALENDAR_ICS_URLS: "https://calendar.google.com/calendar/ical/secret/basic.ics\nwebcal://outlook.office365.com/owa/calendar/secret/calendar.ics" });
    const m = await get(e, async (u) => {
      if (u.includes("google")) return ICS("Standup", "20261207T150000Z", "20261207T153000Z");
      throw new Error(`boom ${u}`);
    });
    expect(m.calendar.connected).toBe(true);
    expect(m.calendar.sources).toEqual(expect.arrayContaining([{ name: "Google", ok: true }, { name: "Outlook", ok: false }]));
    expect(m.calendar.events.map((x: any) => x.title)).toEqual(["Standup"]);
    expect(m.calendar.line).toMatch(/^1 meeting, 30 min\. Longest free block: /);
    expect(JSON.stringify(m)).not.toContain("secret");
  });

  it("saves the launch, mood only encrypted, and keeps done marks for unchanged tasks", async () => {
    const e = env({ ENCRYPTION_KEY: KEY });
    await e.DB.prepare(`INSERT INTO checkins (type, date, top_three, done) VALUES ('morning', '2026-12-07', '["A","B"]', '[true,true]')`).run();
    const r = await post(e, { energy: 4, sleep: "6to7", mood: 3, top_three: ["A", "C", " D "], seconds: 41 });
    expect(r.status).toBe(201);
    expect(r.body.mood_saved).toBe(true);
    const row = await e.DB.prepare(`SELECT * FROM checkins WHERE type = 'morning'`).all<any>();
    expect(row.results).toHaveLength(1);
    const c = row.results[0];
    expect([c.energy, c.sleep_hours, c.completion_seconds, c.top_three, c.done]).toEqual([4, 6.5, 41, '["A","C","D"]', "[true,false,false]"]);
    expect(await decryptField(await importKey(KEY), c.mood_enc)).toBe("3");
    expect((await get(e)).launched).toBe(true);
  });

  it("drops mood without a key, rejects bad input, and stops on crisis words", async () => {
    const e = env();
    expect((await post(e, { mood: 2, top_three: ["A"] })).body.mood_saved).toBe(false);
    expect((await e.DB.prepare(`SELECT mood_enc FROM checkins`).first<any>()).mood_enc).toBeNull();
    for (const bad of [{ energy: 9, top_three: [] }, { sleep: "lots", top_three: [] }, { top_three: "A" }, { top_three: ["a", "b", "c", "d"] }]) {
      expect((await post(e, bad)).status).toBe(400);
    }
    const c = await post(e, { top_three: ["I want to die"] });
    expect(c.body.crisis.call).toBe("tel:988");
    expect((await e.DB.prepare(`SELECT top_three FROM checkins`).first<any>()).top_three).toBe('["A"]');
  });
});

describe("morning logic", () => {
  const ev = (s: string, e: string, extra = {}) => ({ start: `2026-12-07T${s}:00.000Z`, end: `2026-12-07T${e}:00.000Z`, allDay: false, busy: true, ...extra });
  it("finds free blocks of 30 minutes or more around meetings", () => {
    const blocks = freeBlocks([ev("14:00", "15:00"), ev("14:30", "15:15"), ev("16:00", "16:20"), ev("10:00", "23:00", { allDay: true })], new Date("2026-12-07T13:00:00Z"), new Date("2026-12-07T17:00:00Z"));
    expect(blocks.map((b) => b.minutes)).toEqual([60, 45, 40]);
  });
  it("counts overlapping meetings once", () => {
    expect(meetingMinutes([ev("14:00", "15:00"), ev("14:30", "15:15")])).toBe(75);
  });
  it("dedupes the pre-fill and caps it at 3", () => {
    expect(prefillTopThree("Zenith: send it", [{ name: "Zenith", next_step: "send it" }, { name: "A", next_step: null }, { name: "B", next_step: "b" }, { name: "C", next_step: "c" }]))
      .toEqual(["Zenith: send it", "B: b", "C: c"]);
  });
  it("gives a small first step", () => {
    expect(firstPhysicalStep("Zenith: email Jaime the deck")).toMatch(/^Open a blank draft/);
  });
});

describe("threadForTask", () => {
  const focus = [{ id: 1, name: "LCS research outputs" }, { id: 2, name: "Zenith" }, { id: 3, name: "Family TV block" }];
  it("picks the thread that task one names", () => {
    expect(threadForTask("Zenith: email Jaime the deck", focus)?.id).toBe(2);
    expect(threadForTask("family tv block: write the one-page concept", focus)?.id).toBe(3);
    expect(threadForTask("Send the Zenith deck", focus)?.id).toBe(2);
  });
  it("needs a whole name, not part of a word", () => {
    expect(threadForTask("Zeniths are high points", focus)?.id).toBe(1);
  });
  it("prefers the longest matching name", () => {
    const f = [{ id: 1, name: "LCS" }, { id: 2, name: "LCS research outputs" }];
    expect(threadForTask("LCS research outputs: pick the note", f)?.id).toBe(2);
  });
  it("falls back to the first focus thread, or null with none", () => {
    expect(threadForTask("Call the dentist", focus)?.id).toBe(1);
    expect(threadForTask("Call the dentist", [])).toBeNull();
  });
});
