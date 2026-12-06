// First Uncover screens. Flow, copy and look follow prototype/Main.dc.html.
import { h, micIcon } from "./dom";
import type { State } from "./api";

export interface Ctx {
  /** Sends one answer. False when it did not save (error, or a tap too soon after a new screen). */
  act: (body: Record<string, unknown>) => Promise<boolean>;
  /** Redraws the current screen, which closes an open "Say more" panel. */
  back: () => void;
  go: (screen: string) => void;
  /** The Feedback button for the header. */
  feedback: () => HTMLElement;
  sayMore: (opts: { prompt: string; onText: (text: string) => Promise<boolean | void>; onCancel?: () => void; context: string }) => HTMLElement;
}

const COLORS: Record<string, string> = { alive: "var(--alive)", stuck: "var(--stuck)", parked: "var(--parked)", dead: "var(--dead)", unsure: "var(--unsure)" };
const LABELS: Record<string, string> = { alive: "Alive", stuck: "Stuck", parked: "Parked", dead: "Dead", unsure: "Not sure" };

/** Chapter label and progress (percent), as in the prototype. */
export function chapter(s: State): [string, number] {
  switch (s.step) {
    case "arrive": return ["Arrive", 4];
    case "beliefs": return ["What we know", 4 + Math.round((8 * (s.num - 1)) / Math.max(s.total, 1))];
    case "sweep": return ["Sweep", 20 + Math.round((30 * (s.num - 1)) / Math.max(s.total, 1))];
    case "cull": return ["Let go", 52];
    case "reveal": return ["Your map", 58];
    case "tourney": return ["Rank", 60 + Math.round((15 * (s.num - 1)) / Math.max(s.total, 1))];
    case "ranked": return ["Rank", 76];
    case "deep": return ["Go deep", 78 + Math.min(20, Math.round((20 * ((s.thread?.rank ?? 1) - 1)) / 7))];
    case "seven": return ["Go deep", 90];
    default: return ["", 0];
  }
}

export function header(s: State, ctx: Ctx): HTMLElement {
  const [label, pct] = chapter(s);
  return h("div", { class: "top" },
    h("div", { class: "between kicker" },
      h("span", { style: "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0" }, label),
      h("span", { class: "row", style: "gap:14px;flex:none" },
        ctx.feedback(),
        h("button", { class: "btn text small", onclick: () => ctx.act({ action: "pause" }) }, "Pause"))),
    h("div", { class: "bar", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": "First Uncover progress" },
      h("i", { style: `width:${pct}%` })));
}

export function arrive(ctx: Ctx): HTMLElement {
  return h("div", { class: "screen center stagger", style: "gap:44px" },
    h("div", { class: "breath-ring", style: "width:240px;height:240px", "aria-hidden": "true" },
      h("div", { class: "breath-orb", style: "width:220px;height:220px" })),
    h("div", { style: "display:flex;flex-direction:column;gap:10px" },
      h("h1", {}, "Breathe with ", h("em", { class: "gold" }, "the circle."), ""),
      h("p", { class: "muted", style: "font-size:15px;line-height:1.5" }, "In as it grows. Out as it shrinks.", h("br"), "This is built for you. We start with what we already know.")),
    h("button", { class: "btn primary", style: "width:100%", onclick: () => ctx.act({ action: "arrive" }) }, "I'm here"));
}

export function beliefs(s: State, ctx: Ctx): HTMLElement {
  const b = s.belief;
  const guess = b.tag === "I think";
  let correcting = false;
  const body = h("div", { class: "deck enter" }, h("div", { class: "card", style: "justify-content:center;gap:20px;padding:30px 28px" },
    h("span", { class: "tag", style: `background:${guess ? "var(--tag-think-bg)" : "var(--tag-know-bg)"};color:${guess ? "var(--amber)" : "var(--alive)"}` }, b.tag),
    h("p", { class: "serif", style: "font-size:28px;line-height:1.28" }, b.text),
    h("p", { class: "muted small" }, guess ? "My guess. Correct me." : "You told me this.")));
  const answer = (a: string) => () => ctx.act({ action: "belief", id: b.id, answer: a });
  const buttons = h("div", { class: "grid3" },
    h("button", { class: "btn status good", onclick: answer("yes") }, "Yes"),
    h("button", { class: "btn", onclick: () => {
      if (correcting) return;
      correcting = true;
      buttons.replaceWith(ctx.sayMore({ prompt: "What is true instead?", context: "onboarding:beliefs", onCancel: ctx.back, onText: (text) => ctx.act({ action: "belief", id: b.id, answer: "not_quite", text }) }));
    } }, "Not quite"),
    h("button", { class: "btn", onclick: answer("no") }, "No"));
  return h("div", { class: "screen fade", style: "gap:20px" },
    h("div", { style: "display:flex;flex-direction:column;gap:6px" },
      h("h2", {}, "What we know"),
      h("p", { class: "muted num", style: "font-size:14px" }, `Card ${s.num} of ${s.total}. Tap fast. You can fix details by voice later.`)),
    body, buttons);
}

export function sweep(s: State, ctx: Ctx): HTMLElement {
  const t = s.thread;
  const rate = (r: string) => () => ctx.act({ action: "sweep", id: t.id, rating: r });
  return h("div", { class: "screen fade", style: "gap:14px;padding-top:18px" },
    h("div", { class: "between" }, h("h2", { style: "font-size:24px" }, "Sweep every thread"), h("span", { class: "muted small num" }, `${s.num} of ${s.total}`)),
    h("div", { class: "deck enter", style: "flex:0 0 auto" }, h("div", { class: "card", style: "padding:26px;gap:14px" },
      h("span", { class: "kicker" }, t.domain),
      h("p", { class: "serif", style: "font-size:32px;line-height:1.08" }, t.name),
      h("p", { style: "font-size:16px;line-height:1.45" }, t.what),
      h("div", { style: "margin-top:10px;display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:14px" },
        h("span", { class: "kicker amber" }, "Last I heard"),
        h("span", { style: "font-size:14px;line-height:1.45;color:var(--ink-2)" }, t.last),
        t.seen ? h("span", { class: "small", style: "color:var(--faint)" }, `Last noted ${t.seen}`) : null))),
    h("p", { class: "muted", style: "font-size:14px;text-align:center;margin-top:auto" }, "Quick pass. Where is this right now?"),
    h("div", { class: "grid2" },
      h("button", { class: "btn status good", onclick: rate("alive") }, "Alive"),
      h("button", { class: "btn status warn", onclick: rate("stuck") }, "Stuck"),
      h("button", { class: "btn status park", onclick: rate("parked") }, "Parked"),
      h("button", { class: "btn status dead", onclick: rate("dead") }, "Dead")),
    h("button", { class: "btn text", style: "align-self:center", onclick: rate("unsure") }, "Not sure"));
}

export function cull(s: State, ctx: Ctx): HTMLElement {
  const dead = s.dead as Array<{ id: number; name: string; rescued: boolean }>;
  const closing = dead.filter((d) => !d.rescued).length;
  return h("div", { class: "screen stagger" },
    h("h2", {}, dead.length ? `You marked ${dead.length} threads dead.` : "No dead threads."),
    h("p", { class: "muted", style: "font-size:14px;line-height:1.5" }, "Closing a thread is a win. It frees attention. Tap a name to keep it alive."),
    h("div", { class: "chips", style: "flex:1;overflow:auto" },
      dead.map((d) => h("button", {
        class: d.rescued ? "chip kept" : "chip dead",
        "aria-pressed": d.rescued ? "true" : "false",
        onclick: () => ctx.act({ action: "rescue", id: d.id, rescued: !d.rescued }),
      }, d.name))),
    h("div", { class: "note" }, closing ? `${closing} threads will close. Each one keeps its history, so nothing is lost.` : "Nothing to close. Every thread stays."),
    h("button", { class: "btn primary", onclick: () => ctx.act({ action: "cull" }) }, closing ? `Let ${closing} go and continue` : "Continue"));
}

/** Thread Constellation: golden-angle spiral. Size = status weight, color = status, closed threads fade. */
export function constellation(stars: Array<{ id: number; name: string; rating: string | null; closed: boolean }>): HTMLElement {
  const n = stars.length;
  const sky = h("div", { class: "sky", role: "img", "aria-label": `Constellation of ${n} threads` });
  let labels = 0;
  stars.forEach((t, i) => {
    const a = i * 2.39996;
    const r = 28 + 138 * Math.sqrt((i + 0.5) / Math.max(n, 1));
    const x = 171 + r * Math.cos(a);
    const y = 171 + r * Math.sin(a);
    const size = !t.rating ? 7 : t.closed ? 5 : t.rating === "stuck" ? 17 : t.rating === "alive" ? 15 : 10;
    const color = t.closed ? "var(--dead)" : t.rating ? COLORS[t.rating] : "var(--unswept)";
    sky.append(h("div", { class: "star", title: t.name, style: `left:${Math.round(x - size / 2)}px;top:${Math.round(y - size / 2)}px;width:${size}px;height:${size}px;background:${color};--sc:${t.closed || !t.rating ? "transparent" : color};opacity:${t.closed ? 0.25 : 1};animation-delay:${(i % 7) * 0.5}s` }));
    if (t.rating === "stuck" && !t.closed && labels < 7) {
      labels++;
      sky.append(h("span", { class: "star-label", style: `left:${Math.round(Math.min(x + size / 2 + 4, 250))}px;top:${Math.round(y - 7)}px` }, t.name));
    }
  });
  return sky;
}

export function legend(): HTMLElement {
  const item = (c: string, l: string) => h("span", {}, h("i", { class: "dot", style: `background:${c}` }), l);
  return h("div", { class: "legend" }, item("var(--alive)", "Alive"), item("var(--stuck)", "Stuck"), item("var(--parked)", "Parked"), item("var(--dead)", "Closed"), item("var(--unswept)", "Not swept yet"));
}

export function reveal(s: State, ctx: Ctx): HTMLElement {
  const c = s.counts as Record<string, number>;
  const total = Object.values(c).reduce((x, y) => x + y, 0);
  return h("div", { class: "screen stagger" },
    h("div", { style: "display:flex;flex-direction:column;gap:6px" },
      h("h2", {}, "Your ", h("em", { class: "gold" }, "constellation")),
      h("p", { class: "muted", style: "font-size:14px" }, "All your threads, in one view. Size shows energy. Color shows status.")),
    constellation(s.constellation), legend(),
    h("div", { class: "note" }, `All ${total} threads swept: ${c.alive} alive, ${c.stuck} stuck, ${c.parked} parked, ${c.unsure} not sure. ${c.closed} let go. Next: rank the live ones head to head.`),
    h("button", { class: "btn primary", onclick: () => ctx.act({ action: "reveal_seen" }) }, "Rank what is left"));
}

export function tourney(s: State, ctx: Ctx): HTMLElement {
  const side = (t: any, winner: boolean) => h("button", {
    class: "card enter", style: "flex:1;justify-content:center;gap:8px;text-align:left;color:var(--ink)",
    onclick: () => ctx.act({ action: "match", a: s.a.id, b: s.b.id, winner: (winner ? s.a : s.b).id }),
  },
    h("span", { class: "kicker", style: `color:${COLORS[t.rating] ?? "var(--muted)"}` }, `${t.domain} · ${LABELS[t.rating] ?? ""}`),
    h("span", { class: "serif", style: "font-size:26px;line-height:1.15" }, t.name),
    h("span", { style: "font-size:14px;line-height:1.4;color:var(--ink-2)" }, t.what));
  return h("div", { class: "screen fade", style: "gap:14px;padding-top:18px" },
    h("div", { class: "between" }, h("h2", { style: "font-size:24px" }, "Head to head"), h("span", { class: "muted small num" }, `Match ${s.num} of ${s.total}`)),
    h("p", { class: "serif", style: "font-size:19px;color:var(--ink-2);font-style:italic" }, "Which one deserves your next hour?"),
    side(s.a, true),
    h("div", { class: "vs" }, "or"),
    side(s.b, false),
    h("button", { class: "btn text", style: "align-self:center;font-size:14px", onclick: () => ctx.act({ action: "match", a: s.a.id, b: s.b.id, tooClose: true }) }, "Too close. Keep the top one."));
}

export function ranked(s: State, ctx: Ctx): HTMLElement {
  return h("div", { class: "screen fade", style: "gap:14px" },
    h("h2", {}, "Your ", h("em", { class: "gold" }, "ranking")),
    h("p", { class: "muted", style: "font-size:14px;line-height:1.5" }, "Now we go deep, one thread at a time, from the top. Stop when you want. Progress saves."),
    h("div", { class: "scroll" },
      (s.ranking as any[]).map((r, i) => [
        i === 7 ? h("div", { class: "line-label kicker" }, "Waits safely") : null,
        h("div", { class: i < 7 ? "rank top7" : "rank" },
        h("span", { class: "n" }, i + 1),
        h("i", { class: "dot", style: `width:9px;height:9px;background:${COLORS[r.rating] ?? "var(--muted)"}` }),
        h("span", { style: "font-size:15px" }, r.name))])),
    h("button", { class: "btn primary", onclick: () => ctx.act({ action: "start_deep" }) }, "Go deep on number 1"));
}

export function deep(s: State, ctx: Ctx): HTMLElement {
  const t = s.thread;
  const q = s.question;
  const send = (body: Record<string, unknown>) => ctx.act({ action: "deep", id: t.id, key: q.key, ...body });
  // One text panel at a time: it takes the place of the options, and "Say more" hides while it is open.
  const openPanel = (prompt: string) => {
    opts.replaceWith(ctx.sayMore({ prompt, context: `onboarding:deep:${q.key}`, onCancel: ctx.back, onText: (text) => send({ text }) }));
    more.hidden = true;
  };
  const opts = h("div", { class: "stagger", style: "display:flex;flex-direction:column;gap:8px" },
    (q.opts as string[]).map((label) => h("button", {
      class: "btn opt",
      onclick: () => (label === q.own ? openPanel("Say or type the next step.") : send({ option: label })),
    }, label)));
  const morePrompt = q.key === "anything" ? "Say anything. Feelings, history, people." : q.key === "decide" ? "Say more. I keep it as a note. Then pick an answer." : "Say more. I save it with this answer.";
  const more = h("button", { class: "btn mic", style: "flex:1", onclick: () => openPanel(morePrompt) }, micIcon(), "Say more");
  return h("div", { class: "screen fade", style: "gap:14px;padding-top:18px" },
    h("div", { class: "thread-pill" },
      h("span", { class: "serif", style: "font-size:18px;color:var(--amber)" }, `#${t.rank}`),
      h("span", { class: "serif", style: "font-size:20px" }, t.name),
      h("span", { class: "small", style: `margin-left:auto;color:${COLORS[t.rating] ?? "var(--muted)"}` }, LABELS[t.rating] ?? "")),
    h("div", { class: "segs", "aria-hidden": "true" },
      Array.from({ length: s.qTotal }, (_, i) => h("span", { class: i < s.qNum ? "on" : "" }))),
    h("div", { class: "fade", style: "display:flex;flex-direction:column;gap:6px" },
      h("span", { class: "kicker amber" }, `${q.kicker} · ${s.qNum} of ${s.qTotal}`),
      h("h2", { style: "font-size:27px;line-height:1.2" }, q.q),
      h("p", { class: "muted", style: "font-size:14px;line-height:1.45" }, q.hint)),
    opts,
    h("div", { class: "row", style: "margin-top:auto" },
      more,
      h("button", { class: "btn text", style: "padding:0 12px", onclick: () => ctx.act({ action: "pause" }) }, "Pause")));
}

export function seven(ctx: Ctx): HTMLElement {
  return h("div", { class: "screen center stagger", style: "gap:20px" },
    h("div", { class: "breath-ring", style: "width:120px;height:120px;margin-bottom:12px", "aria-hidden": "true" }, h("div", { class: "breath-orb", style: "width:96px;height:96px" })),
    h("h2", { style: "font-size:34px;line-height:1.2" }, "That is your ", h("em", { class: "gold" }, "top 7.")),
    h("p", { class: "muted", style: "font-size:15px;line-height:1.5" }, "These are your proposed active threads. Everything below them waits safely. You can go deeper on the rest now or another day."),
    h("button", { class: "btn primary", style: "width:100%", onclick: () => ctx.act({ action: "stop_after_seven" }) }, "Stop here. Show my home."),
    h("button", { class: "btn", style: "width:100%", onclick: () => ctx.act({ action: "seven_seen" }) }, "Keep going"));
}
