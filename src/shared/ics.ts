// Minimal iCalendar (RFC 5545) reader: events that overlap one local day.
// Pure and dependency-free. Runs in Workers and Node (zone math via Intl).

export interface DayEvent {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  source: string;
  busy: boolean;
}

const DAY_MS = 86_400_000;
const MAX_STEPS = 5000;

// ---------- calendar math (dates as days since 1970-01-01) ----------

function daysFromCivil(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

function civil(n: number): [number, number, number] {
  const dt = new Date(n * DAY_MS);
  return [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
}

function weekday(n: number): number {
  return (((n + 4) % 7) + 7) % 7; // 0 = Sunday
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// ---------- time zones ----------

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();

function formatter(zone: string): Intl.DateTimeFormat | null {
  if (fmtCache.has(zone)) return fmtCache.get(zone) ?? null;
  let f: Intl.DateTimeFormat | null = null;
  try {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    f = null;
  }
  fmtCache.set(zone, f);
  return f;
}

function isZone(zone: string): boolean {
  return zone.length > 0 && formatter(zone) !== null;
}

// Wall-clock parts [y, m, d, h, mi, s] of an instant in a zone.
function partsAt(ms: number, zone: string): number[] {
  const f = zone === "UTC" ? null : formatter(zone);
  if (!f) {
    const d = new Date(ms);
    return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  }
  const out = [0, 0, 0, 0, 0, 0];
  const idx: Record<string, number> = { year: 0, month: 1, day: 2, hour: 3, minute: 4, second: 5 };
  for (const p of f.formatToParts(new Date(ms))) {
    const i = idx[p.type];
    if (i !== undefined) out[i] = Number(p.value);
  }
  if (out[3] === 24) out[3] = 0;
  return out;
}

function offsetAt(ms: number, zone: string): number {
  const p = partsAt(ms, zone);
  return Date.UTC(p[0]!, p[1]! - 1, p[2]!, p[3]!, p[4]!, p[5]!) - Math.floor(ms / 1000) * 1000;
}

function dateInZone(ms: number, zone: string): number {
  const p = partsAt(ms, zone);
  return daysFromCivil(p[0]!, p[1]!, p[2]!);
}

// Local wall time (date + seconds of day) in zone -> UTC ms.
// DST gap: shifts forward by the gap. DST overlap: picks the first instant.
function wallToUtc(date: number, secs: number, zone: string): number {
  const wall = date * DAY_MS + secs * 1000;
  if (zone === "UTC") return wall;
  const o1 = offsetAt(wall, zone);
  const t1 = wall - o1;
  const o2 = offsetAt(t1, zone);
  if (o2 === o1) return t1;
  const t2 = wall - o2;
  if (offsetAt(t2, zone) === o2) return t2;
  return Math.max(t1, t2);
}

export function zonedToUtc(day: string, time: string, tz: string): Date {
  const d = parseDay(day);
  const t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time ?? "");
  if (d === null || !t) return new Date(NaN);
  const secs = Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3] ?? 0);
  return new Date(wallToUtc(d, secs, isZone(tz) ? tz : "UTC"));
}

const WINDOWS_ZONES: Record<string, string> = {
  "utc": "UTC",
  "coordinated universal time": "UTC",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "w. europe standard time": "Europe/Berlin",
  "romance standard time": "Europe/Paris",
  "central europe standard time": "Europe/Budapest",
  "central european standard time": "Europe/Warsaw",
  "e. europe standard time": "Europe/Chisinau",
  "fle standard time": "Europe/Helsinki",
  "gtb standard time": "Europe/Bucharest",
  "turkey standard time": "Europe/Istanbul",
  "russian standard time": "Europe/Moscow",
  "israel standard time": "Asia/Jerusalem",
  "egypt standard time": "Africa/Cairo",
  "south africa standard time": "Africa/Johannesburg",
  "w. central africa standard time": "Africa/Lagos",
  "morocco standard time": "Africa/Casablanca",
  "arab standard time": "Asia/Riyadh",
  "arabian standard time": "Asia/Dubai",
  "iran standard time": "Asia/Tehran",
  "pakistan standard time": "Asia/Karachi",
  "india standard time": "Asia/Kolkata",
  "nepal standard time": "Asia/Kathmandu",
  "bangladesh standard time": "Asia/Dhaka",
  "se asia standard time": "Asia/Bangkok",
  "china standard time": "Asia/Shanghai",
  "singapore standard time": "Asia/Singapore",
  "taipei standard time": "Asia/Taipei",
  "tokyo standard time": "Asia/Tokyo",
  "korea standard time": "Asia/Seoul",
  "w. australia standard time": "Australia/Perth",
  "cen. australia standard time": "Australia/Adelaide",
  "e. australia standard time": "Australia/Brisbane",
  "aus eastern standard time": "Australia/Sydney",
  "tasmania standard time": "Australia/Hobart",
  "new zealand standard time": "Pacific/Auckland",
  "azores standard time": "Atlantic/Azores",
  "cape verde standard time": "Atlantic/Cape_Verde",
  "e. south america standard time": "America/Sao_Paulo",
  "argentina standard time": "America/Argentina/Buenos_Aires",
  "sa eastern standard time": "America/Cayenne",
  "sa pacific standard time": "America/Bogota",
  "pacific sa standard time": "America/Santiago",
  "venezuela standard time": "America/Caracas",
  "newfoundland standard time": "America/St_Johns",
  "atlantic standard time": "America/Halifax",
  "eastern standard time": "America/New_York",
  "us eastern standard time": "America/Indiana/Indianapolis",
  "eastern standard time (mexico)": "America/Cancun",
  "central standard time": "America/Chicago",
  "central standard time (mexico)": "America/Mexico_City",
  "central america standard time": "America/Guatemala",
  "canada central standard time": "America/Regina",
  "mountain standard time": "America/Denver",
  "mountain standard time (mexico)": "America/Mazatlan",
  "us mountain standard time": "America/Phoenix",
  "pacific standard time": "America/Los_Angeles",
  "pacific standard time (mexico)": "America/Tijuana",
  "alaskan standard time": "America/Anchorage",
  "hawaiian standard time": "Pacific/Honolulu",
  "dateline standard time": "Etc/GMT+12",
};

function resolveZone(tzid: string | undefined, fallback: string): string {
  const z = (tzid ?? "").trim().replace(/^"|"$/g, "").trim();
  if (!z) return fallback;
  const win = WINDOWS_ZONES[z.toLowerCase()];
  if (win) return win;
  if (isZone(z)) return z;
  // e.g. "/mozilla.org/20050126_1/America/New_York"
  const parts = z.split("/").filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const c = parts.slice(i).join("/");
    if (isZone(c)) return c;
  }
  return fallback;
}

// ---------- content lines ----------

interface Prop {
  params: Record<string, string>;
  value: string;
}
type Component = Map<string, Prop[]>;

function parseLine(line: string): [string, Prop] | null {
  let inQ = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ":" && !inQ) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const segs: string[] = [];
  let cur = "";
  inQ = false;
  for (const c of head) {
    if (c === '"') inQ = !inQ;
    if (c === ";" && !inQ) {
      segs.push(cur);
      cur = "";
    } else cur += c;
  }
  segs.push(cur);
  const name = (segs.shift() ?? "").trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const s of segs) {
    const eq = s.indexOf("=");
    if (eq > 0) params[s.slice(0, eq).trim().toUpperCase()] = s.slice(eq + 1).trim().replace(/^"|"$/g, "");
  }
  return [name, { params, value: line.slice(colon + 1) }];
}

function readEvents(ics: string): Component[] {
  const lines = ics.replace(/^﻿/, "").replace(/\r?\n[ \t]/g, "").split(/\r\n|\n|\r/);
  const out: Component[] = [];
  const stack: string[] = [];
  let cur: Component | null = null;
  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue;
    const [name, prop] = p;
    const v = prop.value.trim().toUpperCase();
    if (name === "BEGIN") {
      stack.push(v);
      if (v === "VEVENT") cur = new Map();
      continue;
    }
    if (name === "END") {
      const i = stack.lastIndexOf(v);
      if (i >= 0) stack.length = i;
      if (v === "VEVENT" && cur) {
        out.push(cur);
        cur = null;
      }
      continue;
    }
    if (cur && stack[stack.length - 1] === "VEVENT") {
      const list = cur.get(name) ?? [];
      list.push(prop);
      cur.set(name, list);
    }
  }
  return out;
}

function unescapeText(s: string): string {
  return s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

// ---------- values ----------

interface RawTime {
  dateOnly: boolean;
  date: number;
  secs: number;
  utc: boolean;
}

function parseDay(day: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof day === "string" ? day.trim() : "");
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return daysFromCivil(y, mo, d);
}

function parseTime(value: string): RawTime | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  const dateOnly = m[4] === undefined;
  const h = Number(m[4] ?? 0), mi = Number(m[5] ?? 0), s = Number(m[6] ?? 0);
  if (h > 23 || mi > 59 || s > 60) return null;
  return { dateOnly, date: daysFromCivil(y, mo, d), secs: h * 3600 + mi * 60 + Math.min(s, 59), utc: !!m[7] };
}

// A parsed time, resolved to its zone.
interface When {
  dateOnly: boolean;
  date: number; // wall date in zone
  secs: number;
  zone: string;
  ms: number;
}

function resolveTime(prop: Prop | undefined, defaultZone: string, value?: string): When | null {
  if (!prop) return null;
  const raw = parseTime(value ?? prop.value);
  if (!raw) return null;
  const forceDate = (prop.params.VALUE ?? "").toUpperCase() === "DATE";
  if (raw.dateOnly || forceDate) {
    return { dateOnly: true, date: raw.date, secs: 0, zone: defaultZone, ms: raw.date * DAY_MS };
  }
  const zone = raw.utc ? "UTC" : resolveZone(prop.params.TZID, defaultZone);
  return { dateOnly: false, date: raw.date, secs: raw.secs, zone, ms: wallToUtc(raw.date, raw.secs, zone) };
}

interface Duration {
  days: number;
  ms: number;
}

function parseDuration(s: string): Duration | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(s.trim());
  if (!m || !/\d/.test(s)) return null;
  if (m[1] === "-") return { days: 0, ms: 0 };
  const days = Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0);
  const ms = (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * 1000;
  return { days, ms };
}

// ---------- RRULE ----------

const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

interface Rule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count?: number;
  until?: { date: number; ms?: number };
  byDay: { n: number; wd: number }[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  wkst: number;
}

function intList(v: string | undefined, min: number, max: number): number[] {
  if (!v) return [];
  return v
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n !== 0 && Math.abs(n) >= min && Math.abs(n) <= max);
}

function parseRule(value: string, zone: string, allDay: boolean): Rule | null {
  const kv: Record<string, string> = {};
  for (const part of value.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) kv[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim().toUpperCase();
  }
  const freq = kv.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return null;
  const interval = Math.max(1, Math.floor(Number(kv.INTERVAL ?? 1)) || 1);
  const rule: Rule = {
    freq,
    interval,
    byDay: [],
    byMonthDay: intList(kv.BYMONTHDAY, 1, 31),
    byMonth: intList(kv.BYMONTH, 1, 12).filter((n) => n > 0),
    bySetPos: intList(kv.BYSETPOS, 1, 366),
    wkst: WD[kv.WKST ?? "MO"] ?? 1,
  };
  if (kv.COUNT !== undefined) {
    const c = Math.floor(Number(kv.COUNT));
    if (Number.isFinite(c) && c > 0) rule.count = c;
  }
  if (kv.UNTIL) {
    const raw = parseTime(kv.UNTIL);
    if (raw) {
      if (raw.dateOnly || allDay) rule.until = { date: raw.date };
      else {
        const ms = wallToUtc(raw.date, raw.secs, raw.utc ? "UTC" : zone);
        rule.until = { date: dateInZone(ms, zone), ms };
      }
    }
  }
  for (const d of (kv.BYDAY ?? "").split(",")) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim());
    if (m) rule.byDay.push({ n: m[1] ? Number(m[1]) : 0, wd: WD[m[2]!]! });
  }
  return rule;
}

// Dates in [first, last] with weekday wd, filtered by ordinal n (0 = all).
function weekdayDates(first: number, last: number, wd: number, n: number): number[] {
  const all: number[] = [];
  for (let d = first + ((wd - weekday(first) + 7) % 7); d <= last; d += 7) all.push(d);
  if (n === 0) return all;
  const pick = n > 0 ? all[n - 1] : all[all.length + n];
  return pick === undefined ? [] : [pick];
}

function monthDates(y: number, m: number, rule: Rule, defaultDay: number): number[] {
  const dim = daysInMonth(y, m);
  const first = daysFromCivil(y, m, 1);
  let days: Set<number> | null = null;
  if (rule.byMonthDay.length) {
    days = new Set(rule.byMonthDay.map((x) => (x > 0 ? x : dim + x + 1)).filter((x) => x >= 1 && x <= dim).map((x) => first + x - 1));
  }
  if (rule.byDay.length) {
    const set = new Set<number>();
    for (const bd of rule.byDay) for (const d of weekdayDates(first, first + dim - 1, bd.wd, bd.n)) set.add(d);
    days = days ? new Set([...days].filter((d) => set.has(d))) : set;
  }
  if (!days) days = new Set(defaultDay <= dim ? [first + defaultDay - 1] : []);
  return [...days];
}

// Candidate dates for period k, or null when the period starts after hi.
function periodDates(rule: Rule, start: number, k: number, hi: number): number[] | null {
  const [sy, sm, sd] = civil(start);
  let dates: number[];
  if (rule.freq === "DAILY") {
    const d = start + k * rule.interval;
    if (d > hi) return null;
    dates = [d];
    if (rule.byMonthDay.length) {
      const [y, m, md] = civil(d);
      const dim = daysInMonth(y, m);
      if (!rule.byMonthDay.some((x) => (x > 0 ? x : dim + x + 1) === md)) dates = [];
    }
    if (rule.byDay.length) dates = dates.filter((x) => rule.byDay.some((b) => b.wd === weekday(x)));
  } else if (rule.freq === "WEEKLY") {
    const ws = start - ((weekday(start) - rule.wkst + 7) % 7) + k * 7 * rule.interval;
    if (ws > hi) return null;
    const wds = rule.byDay.length ? rule.byDay.map((b) => b.wd) : [weekday(start)];
    dates = wds.map((wd) => ws + ((wd - rule.wkst + 7) % 7));
  } else if (rule.freq === "MONTHLY") {
    const mi = sy * 12 + (sm - 1) + k * rule.interval;
    const y = Math.floor(mi / 12), m = (mi % 12) + 1;
    if (y > 9999 || daysFromCivil(y, m, 1) > hi) return null;
    dates = monthDates(y, m, rule, sd);
  } else {
    const y = sy + k * rule.interval;
    if (y > 9999 || daysFromCivil(y, 1, 1) > hi) return null;
    if (rule.byDay.length && !rule.byMonth.length && !rule.byMonthDay.length) {
      const first = daysFromCivil(y, 1, 1), last = daysFromCivil(y, 12, 31);
      dates = rule.byDay.flatMap((b) => weekdayDates(first, last, b.wd, b.n));
    } else {
      const months = rule.byMonth.length ? rule.byMonth : [sm];
      dates = months.flatMap((m) => monthDates(y, m, rule, sd));
    }
  }
  if (rule.byMonth.length && rule.freq !== "YEARLY") dates = dates.filter((d) => rule.byMonth.includes(civil(d)[1]));
  dates = [...new Set(dates)].sort((a, b) => a - b);
  if (rule.bySetPos.length) {
    const all = dates;
    dates = rule.bySetPos.map((p) => (p > 0 ? all[p - 1] : all[all.length + p])).filter((d): d is number => d !== undefined);
    dates = [...new Set(dates)].sort((a, b) => a - b);
  }
  return dates;
}

// First period index worth checking for dates >= lo (only safe without COUNT).
function fastForward(rule: Rule, start: number, lo: number): number {
  if (lo <= start) return 0;
  const [sy, sm] = civil(start);
  const [ly, lm] = civil(lo);
  let k = 0;
  if (rule.freq === "DAILY") k = Math.floor((lo - start) / rule.interval);
  else if (rule.freq === "WEEKLY") {
    const ws = start - ((weekday(start) - rule.wkst + 7) % 7);
    k = Math.floor((lo - ws) / (7 * rule.interval));
  } else if (rule.freq === "MONTHLY") k = Math.floor((ly * 12 + lm - (sy * 12 + sm)) / rule.interval);
  else k = Math.floor((ly - sy) / rule.interval);
  return Math.max(0, k);
}

// Occurrence dates (wall dates in the event zone) within [lo, hi].
function occurrenceDates(rule: Rule, start: number, lo: number, hi: number, untilOk: (d: number) => boolean): number[] {
  const out: number[] = [];
  if (start >= lo && start <= hi) out.push(start);
  let emitted = 1;
  if (rule.count !== undefined && emitted >= rule.count) return out;
  let k = rule.count === undefined ? fastForward(rule, start, lo) : 0;
  for (let steps = 0; steps < MAX_STEPS; steps++, k++) {
    const dates = periodDates(rule, start, k, hi);
    if (dates === null) break;
    for (const d of dates) {
      if (d <= start) continue;
      if (d > hi || !untilOk(d)) return out;
      if (d >= lo) out.push(d);
      emitted++;
      if (rule.count !== undefined && emitted >= rule.count) return out;
    }
  }
  return out;
}

// ---------- events ----------

interface Ev {
  uid: string;
  title: string;
  location: string | null;
  busy: boolean;
  cancelled: boolean;
  start: When;
  dur: Duration;
  rule: Rule | null;
  exMs: Set<number>;
  exDates: Set<number>;
  rid: When | null;
}

function first(c: Component, name: string): Prop | undefined {
  return c.get(name)?.[0];
}

function parseEvent(c: Component, tz: string): Ev | null {
  const start = resolveTime(first(c, "DTSTART"), tz);
  if (!start) return null;
  const allDay = start.dateOnly;
  let dur: Duration;
  const endProp = first(c, "DTEND");
  const end = resolveTime(endProp, start.zone);
  const durProp = first(c, "DURATION");
  const parsedDur = durProp ? parseDuration(durProp.value) : null;
  if (allDay) {
    let days = 1;
    if (end) days = end.date - start.date;
    else if (parsedDur) days = parsedDur.days + Math.floor(parsedDur.ms / DAY_MS);
    dur = { days: Math.max(1, days), ms: 0 };
  } else if (end) {
    const endMs = end.dateOnly ? wallToUtc(end.date, 0, start.zone) : end.ms;
    dur = { days: 0, ms: Math.max(0, endMs - start.ms) };
  } else {
    dur = parsedDur ?? { days: 0, ms: 0 };
  }
  const rrule = first(c, "RRULE");
  const exMs = new Set<number>();
  const exDates = new Set<number>();
  for (const p of c.get("EXDATE") ?? []) {
    for (const v of p.value.split(",")) {
      const w = resolveTime(p, start.zone, v);
      if (!w) continue;
      if (w.dateOnly || allDay) exDates.add(w.date);
      else exMs.add(w.ms);
    }
  }
  const summary = first(c, "SUMMARY");
  const loc = first(c, "LOCATION");
  const location = loc ? unescapeText(loc.value).trim() : "";
  return {
    uid: (first(c, "UID")?.value ?? "").trim(),
    title: (summary ? unescapeText(summary.value).trim() : "") || "Busy",
    location: location || null,
    busy: (first(c, "TRANSP")?.value ?? "").trim().toUpperCase() !== "TRANSPARENT",
    cancelled: (first(c, "STATUS")?.value ?? "").trim().toUpperCase() === "CANCELLED",
    start,
    dur,
    rule: rrule ? parseRule(rrule.value, start.zone, allDay) : null,
    exMs,
    exDates,
    rid: resolveTime(first(c, "RECURRENCE-ID"), start.zone),
  };
}

interface Ctx {
  day: number;
  tz: string;
  dayStart: number;
  dayEnd: number;
  source: string;
  out: DayEvent[];
}

// Emit one occurrence starting on wall date d (event zone) if it overlaps the day.
function emit(ev: Ev, d: number, ctx: Ctx): void {
  if (ev.start.dateOnly) {
    const endDate = d + ev.dur.days;
    if (!(d <= ctx.day && ctx.day < endDate)) return;
    ctx.out.push(make(ev, wallToUtc(d, 0, ctx.tz), wallToUtc(endDate, 0, ctx.tz), true, ctx));
    return;
  }
  const s = d === ev.start.date ? ev.start.ms : wallToUtc(d, ev.start.secs, ev.start.zone);
  const e = ev.dur.days ? wallToUtc(d + ev.dur.days, ev.start.secs, ev.start.zone) + ev.dur.ms : s + ev.dur.ms;
  const overlaps = s < ctx.dayEnd && (e > ctx.dayStart || (e === s && s >= ctx.dayStart));
  if (overlaps) ctx.out.push(make(ev, s, e, false, ctx));
}

function make(ev: Ev, s: number, e: number, allDay: boolean, ctx: Ctx): DayEvent {
  return {
    title: ev.title,
    start: new Date(s).toISOString(),
    end: new Date(e).toISOString(),
    allDay,
    location: ev.location,
    source: ctx.source,
    busy: ev.busy,
  };
}

function expand(ev: Ev, overrides: Ev[], ctx: Ctx): void {
  const allDay = ev.start.dateOnly;
  const spanDays = ev.dur.days + Math.ceil(ev.dur.ms / DAY_MS);
  const lo = ctx.day - spanDays - 3;
  const hi = ctx.day + 2;
  const dates = ev.rule
    ? occurrenceDates(ev.rule, ev.start.date, lo, hi, (d) => {
        const u = ev.rule!.until;
        if (!u) return true;
        if (u.ms === undefined || allDay || d !== u.date) return d <= u.date;
        return wallToUtc(d, ev.start.secs, ev.start.zone) <= u.ms;
      })
    : ev.start.date >= lo && ev.start.date <= hi
      ? [ev.start.date]
      : [];
  for (const d of dates) {
    if (allDay) {
      if (ev.exDates.has(d)) continue;
      if (overrides.some((o) => o.rid!.date === d)) continue;
    } else {
      const ms = d === ev.start.date ? ev.start.ms : wallToUtc(d, ev.start.secs, ev.start.zone);
      if (ev.exMs.has(ms) || ev.exDates.has(d)) continue;
      if (overrides.some((o) => (o.rid!.dateOnly ? o.rid!.date === d : o.rid!.ms === ms))) continue;
    }
    emit(ev, d, ctx);
  }
}

export function eventsForDay(ics: string, day: string, tz: string, source: string): DayEvent[] {
  try {
    if (typeof ics !== "string") return [];
    const D = parseDay(day);
    if (D === null) return [];
    const zone = isZone(tz) ? tz : "UTC";
    const ctx: Ctx = {
      day: D,
      tz: zone,
      dayStart: wallToUtc(D, 0, zone),
      dayEnd: wallToUtc(D + 1, 0, zone),
      source,
      out: [],
    };
    const events: Ev[] = [];
    for (const c of readEvents(ics)) {
      try {
        const ev = parseEvent(c, zone);
        if (ev) events.push(ev);
      } catch {
        // skip bad event
      }
    }
    const overrides = new Map<string, Ev[]>();
    for (const ev of events) {
      if (!ev.rid) continue;
      const list = overrides.get(ev.uid) ?? [];
      list.push(ev);
      overrides.set(ev.uid, list);
    }
    for (const ev of events) {
      try {
        if (ev.cancelled) continue;
        if (ev.rid) expand({ ...ev, rule: null }, [], ctx);
        else expand(ev, ev.uid ? (overrides.get(ev.uid) ?? []) : [], ctx);
      } catch {
        // skip bad event
      }
    }
    return ctx.out.sort((a, b) =>
      a.start < b.start ? -1 : a.start > b.start ? 1 : a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
    );
  } catch {
    return [];
  }
}
