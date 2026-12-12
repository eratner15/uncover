// The Uncover space (Evan, 2026-12-06: "two separate products: the AI coach, and Uncover, a path for ideation and
// building"). One app, two doors: Home is the daily coach; #uncover is the build path for threads and ideas.
import { h } from "./dom";
import { openMap } from "./map";

export interface UncoverHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement; firstUncoverOpen: () => boolean; resume: () => void }

const go = (hash: string) => () => { location.hash = hash; };
const get = <T>(path: string): Promise<T | null> => fetch(path, { credentials: "same-origin" }).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);

function door(title: string, line: string, onclick: () => void, primary = false): { el: HTMLElement; sub: HTMLElement } {
  const sub = h("span", { class: "small", style: primary ? "opacity:.85" : "color:var(--muted)" }, line);
  const el = h("button", { class: primary ? "btn primary" : "btn", style: "display:flex;justify-content:flex-start;text-align:left;padding:14px 16px;min-height:72px", onclick },
    h("span", { style: "display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0" },
      h("span", { style: "font-weight:600;font-size:17px" }, title), sub));
  return { el, sub };
}

export function renderUncover(host: UncoverHost): boolean {
  if (!/^#uncover\/?$/.test(location.hash)) return false;
  const paths = door("Where you are, and what next", "3 paths for the next 2 weeks, each with a master prompt", go("#paths"), !host.firstUncoverOpen());
  const ideas = door("Idea inbox", "New ideas cool here for 72 hours", go("#ideas/uncover"));
  const merge = door("Merge threads", "Find threads that are really one thing", go("#merge"));
  const restart = door("Restart a project", "Where was I? Next step and one command", go("#restart"));
  const stalls = door("Where things stall", "Stalled threads by stage", go("#stalls"));
  const playbook = door("Your playbook", "Rules that work for you", go("#playbook"));
  const curve = door("Compounding Curve", "Real outcomes so far. It only goes up", go("#curve/uncover"));
  const retro = door("Monthly retro", "What compounds, what leveled off, what to remove", go("#retro/uncover"));
  const serving = door("Still serving you?", "Keep, change or drop each ritual", go("#serving/uncover"));
  const north = door("What success looks like", "Your north stars for the next 12 months", go("#northstar/uncover"));
  const brain = door("Your days and your brain", "Day ring, energy, hard transitions, patterns", go("#brain/uncover"));
  const map = door("Your map", "All your threads, and what I see", () => void openMap({ show: host.show, back: () => void renderUncover(host) }));
  host.show(h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Uncover"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: go("") }, "Coach")))),
    h("div", { class: "screen fade stagger", style: "gap:12px" },
      h("h1", { class: "serif", style: "font-size:30px;line-height:1.1" }, "Build path"),
      h("p", { class: "muted" }, "Your ideas and threads, and what to build next. Fewer, bigger, finished."),
      host.firstUncoverOpen() ? h("button", { class: "btn primary", onclick: host.resume }, "Continue First Uncover") : null,
      paths.el, ideas.el, north.el, brain.el, merge.el, restart.el, stalls.el, playbook.el, curve.el, retro.el, serving.el, map.el)));
  void get<{ stars: string[] }>("/api/northstar").then((n) => {
    if (n?.stars.length) north.sub.textContent = n.stars[0]!;
  });
  void get<{ counts: { inbox: number; ready: number; parked: number } }>("/api/ideas").then((d) => {
    if (!d) return;
    const { inbox, ready, parked } = d.counts;
    if (!inbox && !parked) return;
    ideas.sub.textContent = `${inbox} ${inbox === 1 ? "idea" : "ideas"}, ${ready} ready to score${parked ? `. ${parked} parked` : ""}`;
  });
  void get<{ plan: { paths: Array<{ name: string }> } | null }>("/api/paths").then((p) => {
    const first = p?.plan?.paths[0];
    if (first) paths.sub.textContent = `Path A: ${first.name}`;
  });
  void get<{ total: number; line: string }>("/api/stalls").then((v) => {
    if (!v) return;
    const most = /^I think most of your stalls happen (.*): \d+ of \d+\.$/.exec(v.line);
    stalls.sub.textContent = !v.total ? v.line : most ? `${v.total} stalled. Most stall ${most[1]}.` : `${v.total} stalled, spread across stages.`;
  });
  void get<{ live: number; graduated: number; pending: unknown }>("/api/playbook").then((p) => {
    if (!p) return;
    if (p.pending) playbook.sub.textContent = "A kept experiment can become a rule";
    else if (p.live || p.graduated) playbook.sub.textContent = `${p.live} in use${p.graduated ? `, ${p.graduated} graduated` : ""}`;
  });
  void get<{ suggestions: unknown[]; merged: unknown[] }>("/api/merge").then((m) => {
    if (!m) return;
    if (m.suggestions.length) merge.sub.textContent = `${m.suggestions.length} ${m.suggestions.length === 1 ? "group" : "groups"} to look at`;
    else if (m.merged.length) merge.sub.textContent = `${m.merged.length} merged. Find more`;
  });
  return true;
}
