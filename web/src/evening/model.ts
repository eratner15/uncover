// Evening review: copy and pure logic (no DOM). Unit tested in test/eveningWeb.test.ts.
// Copy rules: Simplified Technical English, American spelling, no em dashes, no streak or loss words.

export const FIELDS = ["rose", "thorn", "bud", "biggest_win", "grateful_for", "tomorrow_first_step"] as const;
export type Field = (typeof FIELDS)[number];
export type Fields = Record<Field, string | null>;
export const MAIN: readonly Field[] = ["rose", "thorn", "bud", "biggest_win"];

export const LABEL: Record<Field, string> = {
  rose: "Rose",
  thorn: "Thorn",
  bud: "Bud",
  biggest_win: "Win",
  grateful_for: "Grateful",
  tomorrow_first_step: "Tomorrow",
};

/** Long label for the fix editor. */
export const QUESTION: Record<Field, string> = {
  rose: "Rose: the best part of the day.",
  thorn: "Thorn: the hardest part.",
  bud: "Bud: something that starts to grow.",
  biggest_win: "Biggest win.",
  grateful_for: "Grateful for.",
  tomorrow_first_step: "Tomorrow's first step.",
};

export const COLOR: Record<Field, string> = {
  rose: "var(--stuck)",
  thorn: "var(--dead)",
  bud: "var(--alive)",
  biggest_win: "var(--amber)",
  grateful_for: "var(--unsure)",
  tomorrow_first_step: "var(--muted)",
};

export const DOMAINS = ["LCS", "Cafecito", "Joy+Revenue", "Personal", "Self"] as const;

export const COPY = {
  kicker: "Evening review. 60 seconds.",
  prompt: "Rose, thorn, bud, biggest win. Go.",
  promptHint: "One voice note. Say the labels if you can.",
  mic: "Record a voice note",
  typeInstead: "Type it instead",
  skip: "Rough day, skip",
  listening: "Listening. Tap to stop.",
  stop: "Stop recording",
  reading: "Reading your day...",
  textPrompt: "Rose, thorn, bud, biggest win. Type it in one go.",
  textPlaceholder: "Rose was... Thorn was... Bud is... Biggest win...",
  read: "Read it",
  cardTitle: "Here is your day.",
  notHeard: "Not heard",
  suggested: "Suggested from today",
  fixOne: "Fix one field",
  fixPick: "Tap the field to fix.",
  fixSave: "Save",
  looksRight: "Looks right",
  topThree: "Top three. Tap what you did.",
  doneTitle: "Done. Go live your night.",
  doneWin: "Your win is on your Wins Wall.",
  doneNoWin: "Saved.",
  doneSkip: "Rough day noted. No follow-up tonight. Tomorrow is a new day.",
  windDown: "Wind down: 5-minute settle",
  winsWall: "See your Wins Wall",
  // M10 item 5 (spec 8.3: the Wins Wall shows on bad days). One optional tap after "Rough day, skip".
  seeWins: "See your wins",
  winsProof: "Proof you get things done.",
  close: "Close",
  already: "Tonight's review is done.",
  redo: "Change tonight's review",
  noMic: "No mic access. Type it instead.",
  voiceOff: "Voice is not set up yet. Type it instead.",
  voiceFail: "I could not hear that. Try again, or type it.",
  noSpeech: "I heard no words. Try again, or type it.",
  saveFail: "Not saved. Check your connection and try again.",
  empty: "Say or type at least one of rose, thorn, bud or win.",
  crisisTitle: "I am glad you said it.",
  crisisBody: "What you said sounds heavy. You do not have to carry it alone tonight.",
  crisisCall: "If you think about hurting yourself or someone else, call or text 988 now. The 988 Suicide & Crisis Lifeline is free and open all day and night in the US.",
  crisisPerson: "Reach out to someone you trust tonight, too.",
  call988: "Call 988",
  text988: "Text 988",
  winsTitle: "Wins Wall",
  winsAll: "All",
  winsEmpty: "No wins here yet. Tonight's review adds the first one.",
  home: "Home",
} as const;

/** Max length of one voice note. The flow has a 60-second budget; 90 s gives slack for a slow start. */
export const MAX_RECORD_MS = 90_000;

export function ideaLine(ideas: string[]): string | null {
  if (!ideas.length) return null;
  if (ideas.length === 1) return `New idea parked in your inbox for 72 hours: ${ideas[0]}.`.replace(/\.\.$/, ".");
  return `${ideas.length} new ideas parked in your inbox for 72 hours.`;
}

export function doneLine(r: { skipped: boolean; win: boolean; tomorrow: string | null }): string {
  if (r.skipped) return COPY.doneSkip;
  const first = r.win ? COPY.doneWin : COPY.doneNoWin;
  return r.tomorrow ? `${first} Tomorrow starts with: ${r.tomorrow.replace(/[.!?]+$/, "")}.` : first;
}

/** Fill an empty win from the day's activity. Returns the fields and whether the win is a suggestion. */
export function withSuggestedWin(fields: Fields, suggestion: string | null): { fields: Fields; suggested: boolean } {
  if (fields.biggest_win || !suggestion) return { fields, suggested: false };
  return { fields: { ...fields, biggest_win: suggestion }, suggested: true };
}

/** Rows to show on the card: the four main fields always, the optional two only when said. */
export function cardRows(fields: Fields): Field[] {
  return FIELDS.filter((f) => MAIN.includes(f) || !!fields[f]);
}

export function hasContent(fields: Fields): boolean {
  return MAIN.some((f) => !!fields[f]?.trim());
}

export function applyFix(fields: Fields, field: Field, text: string): Fields {
  const v = text.trim();
  return { ...fields, [field]: v ? v : null };
}

export function elapsedSeconds(startMs: number, nowMs: number): number {
  return Math.max(0, Math.round((nowMs - startMs) / 1000));
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "2026-12-04" -> "Fri, Dec 4". Parsed as a calendar date, not a UTC instant. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Pick a MediaRecorder type the browser supports (iOS Safari: audio/mp4). */
export function pickMime(isSupported: (t: string) => boolean): string | undefined {
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/aac"].find((t) => {
    try {
      return isSupported(t);
    } catch {
      return false;
    }
  });
}
