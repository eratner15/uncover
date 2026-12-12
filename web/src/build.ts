// Uncover build path screens (Evan, 2026-12-06).
//   #merge   threads that are really one thing: merge into a lead thread, rename, undo
//   #paths   where you are, 3 paths for the next 2 weeks, and a master prompt to copy for each
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";

export interface BuildHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Member = { id: number; name: string; domain: string; status: string; next_step: string | null };
type Group = { id: number; name: string; keep: number | null; why: string | null; shared: string | null; first_step: string | null; source: string; status: string; members: Member[] };
type MergeState = { suggestions: Group[]; merged: Group[]; source?: string; notice?: string | null; crisis?: Care };
type PathView = { name: string; why: string; threads: Array<{ id: number; name: string }>; steps: string[]; park: string[]; done: string; guard: string; prompt: string };
type PlanState = { plan: { id: number; source: string; created_at: string; where: string[]; paths: PathView[] } | null; notice?: string | null; crisis?: Care };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as T & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `That did not work (${res.status}). Try again.`);
  return b;
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const ta = h("textarea", { style: "position:fixed;opacity:0;top:0;left:0" }) as HTMLTextAreaElement;
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  return ok;
}

const leave = () => { location.hash = "#uncover"; };
function frame(host: BuildHost, kicker: string, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, kicker),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          h("button", { class: "btn text small", onclick: leave }, "Back")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}
const field = "min-height:48px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px;width:100%";

// ---- Merge ----------------------------------------------------------------

function groupCard(host: BuildHost, g: Group, redraw: (s: MergeState) => void): HTMLElement {
  const picked = new Set(g.members.map((m) => m.id));
  let keep = g.keep ?? g.members[0]?.id ?? 0;
  const msg = h("p", { class: "small", role: "status" });
  const name = h("input", { type: "text", maxlength: "60", "aria-label": `Name for ${g.name}`, style: field }) as HTMLInputElement;
  name.value = g.name;
  const rows = h("div", { style: "display:flex;flex-direction:column;gap:6px" });
  const draw = () => rows.replaceChildren(...g.members.map((m) => {
    const on = picked.has(m.id);
    return h("div", { class: "row", style: "gap:8px;align-items:center" },
      h("button", {
        class: "btn small", role: "checkbox", "aria-checked": String(on), "aria-label": `Include ${m.name}`,
        style: `flex:1;min-width:0;justify-content:flex-start;text-align:left;min-height:48px;padding:8px 12px;${on ? "" : "opacity:.5;text-decoration:line-through"}`,
        onclick: () => { if (on) picked.delete(m.id); else picked.add(m.id); if (!picked.has(keep)) keep = [...picked][0] ?? keep; draw(); },
      }, h("span", { style: "display:flex;flex-direction:column;gap:1px;min-width:0" },
        h("span", { style: "font-weight:600;overflow-wrap:anywhere" }, m.name),
        h("span", { class: "small muted" }, `${m.domain} · ${m.status}`))),
      h("button", {
        class: "btn small", role: "radio", "aria-checked": String(keep === m.id), "aria-label": `Make ${m.name} the lead`, disabled: on ? undefined : "",
        style: `flex:none;min-height:48px;padding:0 12px;${keep === m.id ? "border-color:var(--amber);color:var(--amber)" : ""}`,
        onclick: () => { keep = m.id; draw(); },
      }, keep === m.id ? "Lead" : "Make lead"));
  }));
  draw();
  const merge = h("button", { class: "btn primary" }, "Merge these");
  merge.addEventListener("click", async () => {
    const n = name.value.trim();
    if (picked.size < 2) { msg.textContent = "Keep at least 2 threads in the group."; return; }
    if (!n) { msg.textContent = "Give the merged thread a name."; return; }
    if (suggestsCrisis(n)) { host.show(frame(host, "Merge", careCard())); return; }
    merge.setAttribute("disabled", "");
    try {
      const r = await api<{ ok?: true; crisis?: Care }>(`/api/merge/${g.id}/accept`, { name: n, keep, members: [...picked] });
      if (r.crisis) { host.show(frame(host, "Merge", careCard(r.crisis))); return; }
      redraw(await api<MergeState>("/api/merge"));
    } catch (e) { msg.textContent = (e as Error).message; merge.removeAttribute("disabled"); }
  });
  const dismiss = h("button", { class: "btn text small", style: "align-self:center" }, "Not these");
  dismiss.addEventListener("click", async () => { await api(`/api/merge/${g.id}/dismiss`, {}).catch(() => undefined); redraw(await api<MergeState>("/api/merge")); });
  return h("div", { class: "card", "data-merge": String(g.id), style: "display:flex;flex-direction:column;gap:10px;padding:14px" },
    name,
    g.why ? h("p", {}, g.why) : null,
    g.shared ? h("p", { class: "small muted" }, g.shared) : null,
    rows,
    g.first_step ? h("p", { class: "small" }, h("span", { class: "muted" }, "First step: "), g.first_step) : null,
    merge, msg, dismiss);
}

function mergeScreen(host: BuildHost, s: MergeState): void {
  const redraw = (n: MergeState) => mergeScreen(host, n);
  const msg = h("p", { class: "small muted", role: "status" }, s.notice ?? "");
  const find = (deep: boolean) => async () => {
    msg.textContent = deep ? "Your coach is reading all your threads..." : "Looking for overlaps...";
    try {
      const r = await api<MergeState>("/api/merge/suggest", { deep });
      if (r.crisis) { host.show(frame(host, "Merge", careCard(r.crisis))); return; }
      redraw(r);
    } catch (e) { msg.textContent = (e as Error).message; }
  };
  const merged = s.merged.map((g) => {
    const undo = h("button", { class: "btn small", style: "flex:none;min-height:44px" }, "Undo");
    undo.addEventListener("click", async () => { undo.setAttribute("disabled", ""); await api(`/api/merge/${g.id}/undo`, {}).catch((e) => { msg.textContent = (e as Error).message; }); redraw(await api<MergeState>("/api/merge")); });
    return h("div", { class: "row card", style: "gap:10px;padding:12px 14px;align-items:center" },
      h("span", { style: "flex:1;min-width:0;display:flex;flex-direction:column;gap:2px" },
        h("span", { style: "font-weight:600;overflow-wrap:anywhere" }, g.name),
        h("span", { class: "small muted", style: "overflow-wrap:anywhere" }, g.members.map((m) => m.name).join(", "))),
      undo);
  });
  host.show(frame(host, "Uncover · Merge",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Merge threads"),
    h("p", { class: "muted" }, "Many threads are one product in parts. Merge them, and you finish fewer, bigger things. You can undo a merge."),
    ...s.suggestions.map((g) => groupCard(host, g, redraw)),
    s.suggestions.length ? null : h("p", { class: "note" }, "No merges to suggest right now."),
    h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" },
      h("button", { class: "btn", onclick: find(false) }, "Find again"),
      h("button", { class: "btn", onclick: find(true) }, "Get a deeper read")),
    msg,
    merged.length ? h("p", { class: "kicker" }, "Merged") : null,
    ...merged));
}

// ---- Paths ----------------------------------------------------------------

function pathCard(p: PathView, i: number): HTMLElement {
  const msg = h("p", { class: "small", role: "status", "aria-live": "polite" });
  const pre = h("pre", { hidden: true, tabindex: "0", "aria-label": `Master prompt for ${p.name}`, style: "margin:0;padding:12px;border-radius:12px;background:var(--card-2);white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:360px;overflow:auto" }, p.prompt);
  const show = h("button", { class: "btn text small" }, "Show the prompt");
  show.addEventListener("click", () => { pre.hidden = !pre.hidden; show.textContent = pre.hidden ? "Show the prompt" : "Hide the prompt"; });
  const copy = h("button", { class: i === 0 ? "btn primary" : "btn" }, "Copy master prompt");
  copy.addEventListener("click", async () => {
    msg.textContent = (await copyText(p.prompt)) ? "Copied. Paste it into a new Claude Code session." : "Could not copy. Open the prompt and copy it by hand.";
  });
  return h("div", { class: "card", "data-path": String(i), style: "display:flex;flex-direction:column;gap:8px;padding:14px" },
    h("p", { class: "kicker amber" }, `Path ${"ABC"[i]}`),
    h("p", { class: "serif", style: "font-size:21px;line-height:1.2;overflow-wrap:anywhere" }, p.name),
    h("p", {}, p.why),
    h("p", { class: "small", style: "overflow-wrap:anywhere" }, h("span", { class: "muted" }, "Threads: "), p.threads.map((t) => t.name).join(", ")),
    h("ol", { style: "margin:0;padding-left:20px;display:flex;flex-direction:column;gap:4px" }, ...p.steps.map((s) => h("li", {}, s))),
    p.done ? h("p", { class: "small" }, h("span", { class: "muted" }, "Done in 2 weeks: "), p.done) : null,
    p.guard ? h("p", { class: "small" }, h("span", { class: "muted" }, "Guard: "), p.guard) : null,
    p.park.length ? h("p", { class: "small muted", style: "overflow-wrap:anywhere" }, `Park for 2 weeks: ${p.park.join(", ")}`) : null,
    copy, msg, show, pre);
}

function pathsScreen(host: BuildHost, s: PlanState): void {
  const msg = h("p", { class: "small muted", role: "status" }, s.notice ?? "");
  const gen = (deep: boolean) => async () => {
    msg.textContent = deep ? "Your coach is reviewing where you are..." : "Making paths...";
    try {
      const r = await api<PlanState>("/api/paths/generate", { deep });
      if (r.crisis) { host.show(frame(host, "Paths", careCard(r.crisis))); return; }
      pathsScreen(host, r);
    } catch (e) { msg.textContent = (e as Error).message; }
  };
  const plan = s.plan;
  host.show(frame(host, "Uncover · Paths",
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Where you are, and what next"),
    plan ? h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px" },
      h("p", { class: "kicker" }, plan.source === "coach" ? "Your coach's review" : "Review from your own data"),
      ...plan.where.map((w) => h("p", { class: "small" }, w))) : null,
    ...(plan?.paths ?? []).map((p, i) => pathCard(p, i)),
    plan ? h("p", { class: "small muted" }, "Pick one path. Copy its master prompt into a new Claude Code session. The other paths wait.") : h("p", { class: "note" }, "No paths yet."),
    h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" },
      h("button", { class: "btn", onclick: gen(false) }, plan ? "Make new paths" : "Make paths"),
      h("button", { class: "btn", onclick: gen(true) }, "Get a deeper read")),
    msg));
}

// ---- Router ---------------------------------------------------------------

export function renderBuild(host: BuildHost): boolean {
  const here = location.hash;
  const fail = (e: unknown) => { if (location.hash === here) host.show(frame(host, "Uncover", h("p", { class: "error", role: "alert" }, (e as Error).message), h("button", { class: "btn", onclick: () => renderBuild(host) }, "Try again"))); };
  if (/^#merge\/?$/.test(here)) {
    host.show(frame(host, "Uncover · Merge", h("p", { class: "muted", role: "status" }, "Loading...")));
    api<MergeState>("/api/merge")
      .then(async (s) => (s.suggestions.length || s.merged.length ? s : api<MergeState>("/api/merge/suggest", { deep: false })))
      .then((s) => { if (location.hash === here) mergeScreen(host, s); }).catch(fail);
    return true;
  }
  if (/^#paths\/?$/.test(here)) {
    host.show(frame(host, "Uncover · Paths", h("p", { class: "muted", role: "status" }, "Loading...")));
    api<PlanState>("/api/paths")
      .then(async (s) => (s.plan ? s : api<PlanState>("/api/paths/generate", { deep: false })))
      .then((s) => { if (location.hash === here) pathsScreen(host, s); }).catch(fail);
    return true;
  }
  return false;
}
