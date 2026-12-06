import { describe, expect, it } from "vitest";
import { eventsForDay, zonedToUtc } from "../src/shared/ics.ts";

const NY = "America/New_York";

function cal(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR"].join("\r\n");
}

function ev(...lines: string[]): string {
  return ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
}

const day = (ics: string, d: string, tz = NY) => eventsForDay(ics, d, tz, "work");

describe("zonedToUtc", () => {
  it("converts local wall time to UTC", () => {
    expect(zonedToUtc("2026-12-07", "09:00:00", NY).toISOString()).toBe("2026-12-07T14:00:00.000Z");
    expect(zonedToUtc("2026-07-07", "09:00:00", NY).toISOString()).toBe("2026-07-07T13:00:00.000Z");
    expect(zonedToUtc("2026-12-07", "09:00:00", "UTC").toISOString()).toBe("2026-12-07T09:00:00.000Z");
  });

  it("shifts a time in the spring DST gap forward", () => {
    expect(zonedToUtc("2026-03-08", "02:30:00", NY).toISOString()).toBe("2026-03-08T07:30:00.000Z");
  });

  it("picks the first instant in the fall DST overlap", () => {
    expect(zonedToUtc("2026-11-01", "01:30:00", NY).toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("returns an invalid date for bad input", () => {
    expect(Number.isNaN(zonedToUtc("nope", "09:00:00", NY).getTime())).toBe(true);
  });
});

describe("eventsForDay basics", () => {
  it("reads a UTC event with title, location, source and busy", () => {
    const ics = cal(ev("UID:1", "SUMMARY:Standup", "LOCATION:Room 1", "DTSTART:20261207T150000Z", "DTEND:20261207T153000Z"));
    expect(day(ics, "2026-12-07")).toEqual([
      {
        title: "Standup",
        start: "2026-12-07T15:00:00.000Z",
        end: "2026-12-07T15:30:00.000Z",
        allDay: false,
        location: "Room 1",
        source: "work",
        busy: true,
      },
    ]);
    expect(day(ics, "2026-12-08")).toEqual([]);
  });

  it("defaults the title to Busy and the location to null", () => {
    const [e] = day(cal(ev("DTSTART:20261207T150000Z", "DTEND:20261207T160000Z")), "2026-12-07");
    expect(e?.title).toBe("Busy");
    expect(e?.location).toBeNull();
  });

  it("unfolds lines and unescapes text", () => {
    const ics =
      "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Planning wi\n th the team\r\nLOCATION:Room 4\\, Floor 2\\nBack door\\; side\\\\x\r\n\tyz\n" +
      "DTSTART;TZID=America/New_York:20261207T090000\nDTEND;TZID=America/New_York:20261207T100000\nEND:VEVENT\nEND:VCALENDAR";
    const [e] = day(ics, "2026-12-07");
    expect(e?.title).toBe("Planning with the team");
    expect(e?.location).toBe("Room 4, Floor 2\nBack door; side\\xyz");
    expect(e?.start).toBe("2026-12-07T14:00:00.000Z");
  });

  it("treats floating times as the given tz", () => {
    const ics = cal(ev("SUMMARY:Float", "DTSTART:20261207T090000", "DTEND:20261207T100000"));
    expect(day(ics, "2026-12-07", "America/Chicago")[0]?.start).toBe("2026-12-07T15:00:00.000Z");
  });

  it("maps Windows TZIDs from Outlook to IANA", () => {
    const ics = cal(
      ev("SUMMARY:West", "DTSTART;TZID=Pacific Standard Time:20261207T100000", "DTEND;TZID=Pacific Standard Time:20261207T110000"),
      ev("SUMMARY:Berlin", 'DTSTART;TZID="W. Europe Standard Time":20261207T090000', "DURATION:PT1H"),
      ev("SUMMARY:London", "DTSTART;TZID=GMT Standard Time:20261207T120000", "DURATION:PT30M"),
      ev("SUMMARY:Utc", "DTSTART;TZID=UTC:20261207T130000", "DURATION:PT30M"),
    );
    const out = day(ics, "2026-12-07");
    expect(out.map((e) => [e.title, e.start, e.end])).toEqual([
      ["Berlin", "2026-12-07T08:00:00.000Z", "2026-12-07T09:00:00.000Z"],
      ["London", "2026-12-07T12:00:00.000Z", "2026-12-07T12:30:00.000Z"],
      ["Utc", "2026-12-07T13:00:00.000Z", "2026-12-07T13:30:00.000Z"],
      ["West", "2026-12-07T18:00:00.000Z", "2026-12-07T19:00:00.000Z"],
    ]);
  });

  it("falls back to tz for an unknown TZID", () => {
    const ics = cal(ev("DTSTART;TZID=Mars/Olympus:20261207T090000", "DURATION:PT1H"));
    expect(day(ics, "2026-12-07")[0]?.start).toBe("2026-12-07T14:00:00.000Z");
  });

  it("reads an all-day event", () => {
    const ics = cal(ev("SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261207", "DTEND;VALUE=DATE:20261208"));
    expect(day(ics, "2026-12-07")).toEqual([
      {
        title: "Holiday",
        start: "2026-12-07T05:00:00.000Z",
        end: "2026-12-08T05:00:00.000Z",
        allDay: true,
        location: null,
        source: "work",
        busy: true,
      },
    ]);
    expect(day(ics, "2026-12-08")).toEqual([]);
    expect(day(ics, "2026-12-06")).toEqual([]);
  });

  it("uses one day for an all-day event with no DTEND, and DURATION P1D", () => {
    const a = cal(ev("SUMMARY:A", "DTSTART;VALUE=DATE:20261207"));
    const b = cal(ev("SUMMARY:B", "DTSTART;VALUE=DATE:20261207", "DURATION:P2D"));
    expect(day(a, "2026-12-07")[0]?.end).toBe("2026-12-08T05:00:00.000Z");
    expect(day(a, "2026-12-08")).toEqual([]);
    expect(day(b, "2026-12-08")[0]?.end).toBe("2026-12-09T05:00:00.000Z");
  });

  it("uses DURATION or zero length when DTEND is missing", () => {
    const ics = cal(
      ev("SUMMARY:Half", "DTSTART:20261207T150000Z", "DURATION:PT30M"),
      ev("SUMMARY:Point", "DTSTART:20261207T170000Z"),
    );
    const out = day(ics, "2026-12-07");
    expect(out[0]?.end).toBe("2026-12-07T15:30:00.000Z");
    expect(out[1]).toMatchObject({ title: "Point", start: "2026-12-07T17:00:00.000Z", end: "2026-12-07T17:00:00.000Z" });
  });

  it("does not count a zero-length event at next midnight", () => {
    const ics = cal(ev("DTSTART;TZID=America/New_York:20261208T000000"));
    expect(day(ics, "2026-12-07")).toEqual([]);
    expect(day(ics, "2026-12-08")).toHaveLength(1);
  });

  it("includes multi-day events on every day they cover", () => {
    const ics = cal(
      ev("SUMMARY:Trip", "DTSTART:20261206T200000Z", "DTEND:20261208T020000Z"),
      ev("SUMMARY:Conf", "DTSTART;VALUE=DATE:20261205", "DTEND;VALUE=DATE:20261209"),
    );
    const out = day(ics, "2026-12-07");
    expect(out.map((e) => e.title)).toEqual(["Conf", "Trip"]);
    expect(out[0]).toMatchObject({ allDay: true, start: "2026-12-05T05:00:00.000Z", end: "2026-12-09T05:00:00.000Z" });
    expect(day(ics, "2026-12-08").map((e) => e.title)).toEqual(["Conf"]);
    expect(day(ics, "2026-12-09")).toEqual([]);
  });

  it("does not include an event that ends at local midnight", () => {
    const ics = cal(ev("DTSTART:20261207T030000Z", "DTEND:20261207T050000Z"));
    expect(day(ics, "2026-12-07")).toEqual([]);
    expect(day(ics, "2026-12-06")).toHaveLength(1);
  });

  it("skips cancelled events and marks transparent events not busy", () => {
    const ics = cal(
      ev("SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261207T150000Z", "DURATION:PT1H"),
      ev("SUMMARY:Free", "TRANSP:TRANSPARENT", "DTSTART:20261207T160000Z", "DURATION:PT1H"),
      ev("SUMMARY:Held", "TRANSP:OPAQUE", "DTSTART:20261207T170000Z", "DURATION:PT1H"),
    );
    expect(day(ics, "2026-12-07").map((e) => [e.title, e.busy])).toEqual([
      ["Free", false],
      ["Held", true],
    ]);
  });

  it("sorts by start, then title", () => {
    const ics = cal(
      ev("SUMMARY:Zed", "DTSTART:20261207T150000Z"),
      ev("SUMMARY:Alpha", "DTSTART:20261207T150000Z"),
      ev("SUMMARY:Early", "DTSTART:20261207T140000Z"),
    );
    expect(day(ics, "2026-12-07").map((e) => e.title)).toEqual(["Early", "Alpha", "Zed"]);
  });

  it("ignores VALARM properties inside an event", () => {
    const ics = cal(
      ev("SUMMARY:Real", "DTSTART:20261207T150000Z", "BEGIN:VALARM", "ACTION:DISPLAY", "SUMMARY:Alarm", "END:VALARM"),
    );
    expect(day(ics, "2026-12-07")[0]?.title).toBe("Real");
  });

  it("returns [] for garbage input and never throws", () => {
    expect(day("hello world", "2026-12-07")).toEqual([]);
    expect(day("", "2026-12-07")).toEqual([]);
    expect(day(cal(ev("DTSTART:garbage", "SUMMARY:x")), "2026-12-07")).toEqual([]);
    expect(day(cal(ev("SUMMARY:no start")), "2026-12-07")).toEqual([]);
    expect(day(cal(ev("DTSTART:20261307T150000Z")), "2026-12-07")).toEqual([]);
    expect(day(cal(ev("DTSTART:20261207T150000Z")), "not a day")).toEqual([]);
    expect(day("BEGIN:VEVENT\nDTSTART:20261207T150000Z\nRRULE:FREQ=WEEKLY;BYDAY=XX;INTERVAL=-3", "2026-12-07")).toEqual([]);
    expect(eventsForDay(undefined as unknown as string, "2026-12-07", NY, "x")).toEqual([]);
  });

  it("skips one bad event but keeps the good ones", () => {
    const ics = cal(ev("DTSTART:bad"), ev("SUMMARY:Good", "DTSTART:20261207T150000Z"));
    expect(day(ics, "2026-12-07").map((e) => e.title)).toEqual(["Good"]);
  });
});

describe("eventsForDay recurrence", () => {
  const weekly = ev(
    "UID:weekly-1",
    "SUMMARY:Team sync",
    "DTSTART;TZID=America/New_York:20261026T090000",
    "DTEND;TZID=America/New_York:20261026T093000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO",
  );

  it("keeps a weekly 9:00 New York meeting at 9:00 across the November DST change", () => {
    const ics = cal(weekly);
    expect(day(ics, "2026-10-26")[0]).toMatchObject({ start: "2026-10-26T13:00:00.000Z", end: "2026-10-26T13:30:00.000Z" });
    expect(day(ics, "2026-11-02")[0]).toMatchObject({ start: "2026-11-02T14:00:00.000Z", end: "2026-11-02T14:30:00.000Z" });
    expect(day(ics, "2026-12-07")[0]?.start).toBe("2026-12-07T14:00:00.000Z");
    expect(day(ics, "2026-12-08")).toEqual([]);
    expect(day(ics, "2026-10-19")).toEqual([]);
  });

  it("handles INTERVAL with several BYDAY values", () => {
    const ics = cal(ev("DTSTART;TZID=America/New_York:20261207T100000", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"));
    expect(day(ics, "2026-12-09")).toHaveLength(1);
    expect(day(ics, "2026-12-14")).toEqual([]);
    expect(day(ics, "2026-12-16")).toEqual([]);
    expect(day(ics, "2026-12-21")).toHaveLength(1);
  });

  it("removes EXDATE occurrences (TZID, UTC comma lists, VALUE=DATE)", () => {
    const ics = cal(
      ev(
        "SUMMARY:Daily",
        "DTSTART;TZID=America/New_York:20261201T080000",
        "DURATION:PT15M",
        "RRULE:FREQ=DAILY",
        "EXDATE;TZID=America/New_York:20261207T080000",
        "EXDATE:20261209T130000Z,20261210T130000Z",
        "EXDATE;VALUE=DATE:20261212",
      ),
    );
    expect(day(ics, "2026-12-07")).toEqual([]);
    expect(day(ics, "2026-12-08")[0]?.start).toBe("2026-12-08T13:00:00.000Z");
    expect(day(ics, "2026-12-09")).toEqual([]);
    expect(day(ics, "2026-12-10")).toEqual([]);
    expect(day(ics, "2026-12-11")).toHaveLength(1);
    expect(day(ics, "2026-12-12")).toEqual([]);
  });

  it("applies a RECURRENCE-ID move and a RECURRENCE-ID cancel", () => {
    const ics = cal(
      weekly,
      ev(
        "UID:weekly-1",
        "SUMMARY:Team sync (moved)",
        "RECURRENCE-ID;TZID=America/New_York:20261207T090000",
        "DTSTART;TZID=America/New_York:20261208T150000",
        "DTEND;TZID=America/New_York:20261208T153000",
      ),
      ev("UID:weekly-1", "RECURRENCE-ID;TZID=America/New_York:20261214T090000", "DTSTART;TZID=America/New_York:20261214T090000", "STATUS:CANCELLED"),
    );
    expect(day(ics, "2026-12-07")).toEqual([]);
    expect(day(ics, "2026-12-08")).toEqual([
      expect.objectContaining({ title: "Team sync (moved)", start: "2026-12-08T20:00:00.000Z", end: "2026-12-08T20:30:00.000Z" }),
    ]);
    expect(day(ics, "2026-12-14")).toEqual([]);
    expect(day(ics, "2026-12-21")[0]?.title).toBe("Team sync");
  });

  it("stops after COUNT", () => {
    const ics = cal(ev("DTSTART:20261205T150000Z", "RRULE:FREQ=DAILY;COUNT=3"));
    expect(day(ics, "2026-12-07")).toHaveLength(1);
    expect(day(ics, "2026-12-08")).toEqual([]);
  });

  it("stops after UNTIL (UTC and date forms)", () => {
    const a = cal(ev("DTSTART;TZID=America/New_York:20261201T080000", "RRULE:FREQ=DAILY;UNTIL=20261207T235959Z"));
    expect(day(a, "2026-12-07")).toHaveLength(1);
    expect(day(a, "2026-12-08")).toEqual([]);
    const b = cal(ev("DTSTART;VALUE=DATE:20261201", "RRULE:FREQ=DAILY;UNTIL=20261207"));
    expect(day(b, "2026-12-07")).toHaveLength(1);
    expect(day(b, "2026-12-08")).toEqual([]);
  });

  it("expands monthly -1FR (last Friday)", () => {
    const ics = cal(ev("SUMMARY:Review", "DTSTART;TZID=America/New_York:20261030T100000", "DURATION:PT1H", "RRULE:FREQ=MONTHLY;BYDAY=-1FR"));
    expect(day(ics, "2026-11-27")[0]?.start).toBe("2026-11-27T15:00:00.000Z");
    expect(day(ics, "2026-11-20")).toEqual([]);
    expect(day(ics, "2026-12-25")[0]?.start).toBe("2026-12-25T15:00:00.000Z");
    expect(day(ics, "2026-12-18")).toEqual([]);
  });

  it("expands monthly 1MO and BYMONTHDAY", () => {
    const a = cal(ev("DTSTART;TZID=America/New_York:20261005T100000", "RRULE:FREQ=MONTHLY;BYDAY=1MO"));
    expect(day(a, "2026-12-07")).toHaveLength(1);
    expect(day(a, "2026-12-14")).toEqual([]);
    const b = cal(ev("DTSTART;TZID=America/New_York:20261107T100000", "RRULE:FREQ=MONTHLY;BYMONTHDAY=7,-1"));
    expect(day(b, "2026-12-07")).toHaveLength(1);
    expect(day(b, "2026-12-31")).toHaveLength(1);
    expect(day(b, "2026-12-30")).toEqual([]);
  });

  it("expands a yearly all-day event", () => {
    const ics = cal(ev("SUMMARY:Birthday", "DTSTART;VALUE=DATE:20201207", "RRULE:FREQ=YEARLY"));
    expect(day(ics, "2026-12-07")[0]).toMatchObject({ title: "Birthday", allDay: true, start: "2026-12-07T05:00:00.000Z" });
    expect(day(ics, "2026-12-08")).toEqual([]);
  });

  it("finds occurrences of an old open-ended daily rule", () => {
    const ics = cal(ev("DTSTART;TZID=America/New_York:20000101T070000", "RRULE:FREQ=DAILY"));
    expect(day(ics, "2026-12-07")[0]?.start).toBe("2026-12-07T12:00:00.000Z");
  });

  it("caps iteration for rules that never match", () => {
    const ics = cal(ev("DTSTART:20000101T070000Z", "RRULE:FREQ=DAILY;BYMONTH=2;BYMONTHDAY=31;COUNT=5"));
    const t = Date.now();
    expect(day(ics, "2026-12-07")).toEqual([]);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
