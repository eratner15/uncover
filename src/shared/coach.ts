// Coach in a box: pure parts shared by the Worker, the phone and tests.

export const MAX_TURN_CHARS = 4000;
export const MAX_HISTORY = 16; // messages sent back to the model each turn

/** Quick starts. One tap opens the conversation with a clear ask. */
export const STARTERS = [
  { key: "stuck", label: "I'm stuck", text: "I'm stuck. Help me get moving on one thing." },
  { key: "too_many", label: "Too many things", text: "I have too many things in my head. Help me pick one." },
  { key: "next_hour", label: "Plan my next hour", text: "Plan my next hour with me." },
  { key: "avoiding", label: "I'm avoiding something", text: "I'm avoiding something. Help me look at it." },
  { key: "decide", label: "Help me decide", text: "I need to make a decision. Help me think it through." },
  { key: "spiral", label: "My head is loud", text: "My head is loud and I'm spiraling a bit." },
  { key: "snap", label: "I'm about to snap", text: "I'm angry and about to snap. Help me slow down." },
  { key: "stung", label: "That stung", text: "Someone criticized me or it felt like rejection, and it stung." },
] as const;
export type StarterKey = (typeof STARTERS)[number]["key"];

/** App actions the coach may offer. The phone shows one button; Evan taps it or not. */
export type Action =
  | { kind: "reset" }
  | { kind: "breathe" }
  | { kind: "snap" }
  | { kind: "facts" }
  | { kind: "thought" }
  | { kind: "rsd" }
  | { kind: "capture" }
  | { kind: "morning" }
  | { kind: "focus"; threadId: number };

export const COACH_JOB = `Job: Coach in a box. Evan opens this when he needs guidance during the day.
- You know his threads, focus, beliefs, recent days and calendar from the context pack. Use them by name.
- Answer in 120 words or less. Then end with ONE question or ONE next action, not both.
- ADHD skills first: shrink the task to a 2-minute first step, externalize (write it down), body doubling, timers, decide finish, shrink, park or kill.
- If he names many things, help him pick one and park the rest in the idea inbox.
- If stress is high, offer a calm protocol or the 3-minute reset. Offer, never force.
- You can draft a message or an email for him to send himself. You never send anything.
- When one app action would help right now, put it alone on the last line, exactly one of:
  ACTION: reset
  ACTION: breathe
  ACTION: snap   (the Snap kit, under 60 seconds, when he is angry or about to snap)
  ACTION: facts  (check the facts + opposite action, about a minute, when a strong feeling may not fit the facts)
  ACTION: thought  (a thought record, about 3 minutes, when one harsh thought keeps looping)
  ACTION: rsd  (the RSD reframe, about 2 minutes, when criticism or a cold reply stung)
  ACTION: capture
  ACTION: morning
  ACTION: focus <thread id from the context pack>
  Use at most one ACTION line. Leave it out when no action fits.`;

const ACTION_LINE = /\n?[ \t]*ACTION:[ \t]*(reset|breathe|snap|facts|thought|rsd|capture|morning|focus[ \t]+(\d+))[ \t]*$/i;

/** Splits the reply into text and one optional action. Unknown or malformed action lines are dropped. */
export function parseReply(raw: string, threadIds: ReadonlySet<number>): { text: string; action: Action | null } {
  let text = raw.trim();
  let action: Action | null = null;
  const m = ACTION_LINE.exec(text);
  if (m) {
    text = text.slice(0, m.index).trim();
    const kind = m[1]!.toLowerCase();
    if (kind.startsWith("focus")) {
      const id = Number(m[2]);
      if (threadIds.has(id)) action = { kind: "focus", threadId: id };
    } else action = { kind: kind as "reset" | "breathe" | "snap" | "facts" | "thought" | "rsd" | "capture" | "morning" };
  }
  text = text.replace(/^ACTION:.*$/gim, "").replace(/\s*\u2014\s*/g, ", ").trim(); // no stray action lines, no em dashes
  return { text, action };
}

export function actionKey(a: Action | null): string | null {
  return a ? (a.kind === "focus" ? `focus:${a.threadId}` : a.kind) : null;
}

export function actionFromKey(k: string | null): Action | null {
  if (!k) return null;
  const m = /^focus:(\d+)$/.exec(k);
  if (m) return { kind: "focus", threadId: Number(m[1]) };
  return ["reset", "breathe", "snap", "facts", "thought", "rsd", "capture", "morning"].includes(k) ? ({ kind: k } as Action) : null;
}

export interface Turn { role: "user" | "assistant"; text: string }

/** Cleans the history the phone sends: right roles, strings only, trimmed, last MAX_HISTORY, starts with user. */
export function cleanHistory(v: unknown): Turn[] {
  if (!Array.isArray(v)) return [];
  const turns = v
    .filter((t): t is Turn => !!t && typeof t === "object" && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .map((t) => ({ role: t.role, text: t.text.trim().slice(0, MAX_TURN_CHARS) }))
    .filter((t) => t.text)
    .slice(-MAX_HISTORY);
  while (turns.length && turns[0]!.role !== "user") turns.shift();
  // The API wants user and assistant to alternate. Merge repeats.
  const out: Turn[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.text += `\n\n${t.text}`;
    else out.push({ ...t });
  }
  return out;
}
