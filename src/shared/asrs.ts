// ASRS v1.1 Part A screener (MASTER_PROMPT.md sections 3.7 and 7.3 chapter 5.5; M5 item 5). Six questions about the
// last 6 months. Always labeled "screener, not a diagnosis". The result is stored only encrypted and shows only on the
// clinician summary he chooses to print or download. Pure.

export const ASRS_LABEL = "Screener, not a diagnosis.";
export const ASRS_NAME = "Adult ADHD Self-Report Scale (ASRS v1.1), Part A";
export const ASRS_OPTIONS = ["Never", "Rarely", "Sometimes", "Often", "Very often"] as const;

/** The six Part A questions, with the first answer (index into ASRS_OPTIONS) in the scale's marked range. */
export const ASRS_QUESTIONS: ReadonlyArray<{ text: string; marked_from: number }> = [
  { text: "How often do you have trouble wrapping up the final details of a project, once the challenging parts have been done?", marked_from: 2 },
  { text: "How often do you have difficulty getting things in order when you have to do a task that requires organization?", marked_from: 2 },
  { text: "How often do you have problems remembering appointments or obligations?", marked_from: 2 },
  { text: "When you have a task that requires a lot of thought, how often do you avoid or delay getting started?", marked_from: 3 },
  { text: "How often do you fidget or squirm with your hands or feet when you have to sit down for a long time?", marked_from: 3 },
  { text: "How often do you feel overly active and compelled to do things, like you were driven by a motor?", marked_from: 3 },
];
/** The scale's own cut point: 4 or more answers in the marked range suggest a full evaluation is worth doing. */
export const ASRS_THRESHOLD = 4;

export function validAnswers(a: unknown): number[] | null {
  if (!Array.isArray(a) || a.length !== ASRS_QUESTIONS.length) return null;
  return a.every((x) => Number.isInteger(x) && x >= 0 && x < ASRS_OPTIONS.length) ? (a as number[]) : null;
}

export function scoreAsrs(answers: number[]): { marked: number; at_threshold: boolean } {
  const marked = answers.filter((a, i) => a >= ASRS_QUESTIONS[i]!.marked_from).length;
  return { marked, at_threshold: marked >= ASRS_THRESHOLD };
}

/** One plain line for the result screen and the clinician summary. Never a diagnosis. */
export function asrsLine(marked: number, date?: string): string {
  const when = date ? `, ${date}` : "";
  return `ASRS v1.1 Part A${when}: ${marked} of 6 answers in the marked range. ${marked >= ASRS_THRESHOLD ? "4 or more is the screener's sign that a full evaluation by a clinician is worth doing." : "Under 4, the screener's sign for a full evaluation."} ${ASRS_LABEL}`;
}
