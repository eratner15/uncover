// Restart kits (M2 item 4, MASTER_PROMPT.md section 7.4). One tap from "where was I?" to working again.
//   #restart            open threads, focus first: which ones have a kit
//   #restart/<id>       the kit: next step, the exact resume command (copy), repo and chat links, last status
//   #restart/<id>/edit  where it lives: folder, repo link, chat link, how to run it, last status
// The app never runs anything. It copies the command; Evan pastes it on his computer.
import { h } from "./dom";
import { careCard, type Care } from "./care";
import { suggestsCrisis } from "../../src/shared/crisis";

export interface RestartHost { show: (el: HTMLElement) => void; feedback: () => HTMLElement }

type Kit = { folder: string | null; repo_url: string | null; chat_url: string | null; run_cmd: string | null; status_note: string | null; notion_url?: string | null };
type Row = { id: number; name: string; domain: string; status: string; next_step: string | null; focus_slot: number | null; ready: boolean; where: string | null; last_restart_at: string | null; last_activity_at: string | null };
type Detail = {
  thread: { id: number; slug: string; name: string; domain: string; status: string; next_step: string | null; lives_in: string | null; stall_reason: string | null; last_activity_at: string | null };
  kit: Kit; saved: boolean; suggested_repo: boolean; last_restart_at: string | null; status_source?: string | null; status_at?: string | null;
  resume: { cmd: string; kind: "folder" | "clone" } | null; tidy: string[]; ask_first: keyof Kit | null;
  events: Array<{ summary: string; occurred_at: string }>;
};

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 401) throw new Error("Your session ended. Reload the page to sign in again.");
  const b = (await res.json().catch(() => ({}))) as T & { reason?: string };
  if (!res.ok) throw new Error(b.reason ? `Could not save: ${b.reason}.` : `That did not load (${res.status}). Try again.`);
  return b;
}

const leave = () => { location.hash = "#uncover"; };
const go = (hash: string) => () => { location.hash = hash; };
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function frame(host: RestartHost, back: string | null, ...children: Array<HTMLElement | null>): HTMLElement {
  return h("div", { class: "app-col" },
    h("div", { class: "top" },
      h("div", { class: "between kicker" },
        h("span", {}, "Restart"),
        h("span", { class: "row", style: "gap:14px;flex:none" },
          host.feedback(),
          back !== null ? h("button", { class: "btn text small", onclick: go(back) }, "Back") : null,
          h("button", { class: "btn text small", onclick: leave }, "Close")))),
    h("div", { class: "screen fade", style: "gap:14px" }, ...children));
}

const field = "min-height:50px;border-radius:14px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:16px;padding:0 14px;width:100%";

async function list(host: RestartHost): Promise<void> {
  const { threads } = await api<{ threads: Row[] }>("/api/restart");
  const row = (t: Row) => h("button", {
    class: "btn", style: "display:flex;justify-content:space-between;align-items:center;gap:12px;text-align:left;padding:12px 14px;min-height:64px",
    onclick: go(`#restart/${t.id}`),
  },
    h("span", { style: "display:flex;flex-direction:column;gap:2px;min-width:0" },
      h("span", { style: "font-weight:600;overflow-wrap:anywhere" }, t.focus_slot ? `${t.focus_slot}. ${t.name}` : t.name),
      h("span", { class: "small muted", style: "overflow-wrap:anywhere" }, t.next_step ? `Next: ${t.next_step}` : "No next step yet")),
    h("span", { style: "flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:2px" },
      h("span", { class: "small", style: `color:${t.ready ? "var(--amber)" : "var(--muted)"}` }, t.ready ? "Ready" : "Add"),
      t.last_activity_at ? h("span", { class: "small muted", style: "font-size:12px" }, cap(ago(t.last_activity_at))) : null));
  const focus = threads.filter((t) => t.focus_slot);
  const rest = threads.filter((t) => !t.focus_slot);
  host.show(frame(host, null,
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15" }, "Where was I?"),
    h("p", { class: "muted" }, "Pick a project. You get the next step and one command to start again."),
    focus.length ? h("p", { class: "kicker amber" }, "Your focus") : null,
    ...focus.map(row),
    rest.length ? h("p", { class: "kicker" }, focus.length ? "Everything else, latest first" : "Your threads, latest first") : null,
    ...rest.map(row)));
}

/** A master prompt for this one project (Uncover build path): context, goal, next step, kit, ADHD guard rails. */
function promptButton(id: number): HTMLElement {
  const note = h("p", { class: "small", role: "status", "aria-live": "polite" });
  const b = h("button", { class: "btn" }, "Copy a master prompt for this project");
  b.addEventListener("click", async () => {
    try {
      const r = await api<{ prompt: string }>(`/api/paths/thread/${id}`);
      note.textContent = (await copyText(r.prompt)) ? "Copied. Paste it into a new Claude Code session." : "Could not copy. Try again.";
    } catch (e) { note.textContent = (e as Error).message; }
  });
  return h("div", { style: "display:flex;flex-direction:column;gap:6px" }, b, note);
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* iOS without permission falls through */ }
  const ta = h("textarea", { style: "position:fixed;opacity:0;top:0;left:0" }) as HTMLTextAreaElement;
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  return ok;
}

async function kitView(host: RestartHost, id: number): Promise<void> {
  const d = await api<Detail>(`/api/restart/${id}`);
  const t = d.thread;
  const msg = h("p", { class: "small", role: "status", "aria-live": "polite" });
  const cmdBox = d.resume
    ? h("pre", { class: "card", style: "margin:0;padding:12px 14px;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;user-select:all", "aria-label": "Resume command" }, d.resume.cmd)
    : null;
  const copy = d.resume ? h("button", { class: "btn primary" }, "Copy restart command") : null;
  copy?.addEventListener("click", async () => {
    const ok = await copyText(d.resume!.cmd);
    msg.textContent = ok ? "Copied. Paste it in a terminal on your computer." : "Could not copy. Press and hold the command to copy it.";
    if (ok) void api(`/api/restart/${id}/restarted`, {}).catch(() => undefined);
  });
  const links = h("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
    d.kit.repo_url ? h("a", { class: "btn small", href: d.kit.repo_url, target: "_blank", rel: "noopener noreferrer", style: "display:inline-flex;align-items:center;min-height:44px" }, d.suggested_repo ? "Open repo (matched)" : "Open repo") : null,
    d.kit.chat_url ? h("a", { class: "btn small", href: d.kit.chat_url, target: "_blank", rel: "noopener noreferrer", style: "display:inline-flex;align-items:center;min-height:44px" }, "Open chat") : null,
    d.kit.notion_url ? h("a", { class: "btn small", href: d.kit.notion_url, target: "_blank", rel: "noopener noreferrer", style: "display:inline-flex;align-items:center;min-height:44px" }, "Open Notion page") : null);
  const lastEvent = d.events[0];
  host.show(frame(host, "#restart",
    h("p", { class: "kicker" }, `${t.domain} · last activity ${ago(t.last_activity_at)}`),
    h("h1", { class: "serif", style: "font-size:28px;line-height:1.15;overflow-wrap:anywhere" }, t.name),
    h("div", { class: "card", style: "display:flex;flex-direction:column;gap:6px;padding:14px;border-color:var(--amber)" },
      h("p", { class: "kicker amber" }, "Next step"),
      h("p", { style: "font-size:18px" }, t.next_step ?? "No next step yet. Start a focus session and name one.")),
    d.resume
      ? h("div", { style: "display:flex;flex-direction:column;gap:8px" },
          h("p", { class: "kicker" }, d.resume.kind === "folder" ? "Resume where you left off" : "Get the code and start"),
          cmdBox, copy, msg)
      : h("div", { class: "note", style: "display:flex;flex-direction:column;gap:8px" },
          h("p", {}, d.kit.chat_url ? "This one lives in a chat. Open it to pick up." : "No folder or repo yet. Add where the work lives, and the command shows here."),
          d.kit.chat_url ? null : h("button", { class: "btn", onclick: go(`#restart/${id}/edit`) }, "Add where it lives")),
    links.childElementCount ? links : null,
    d.kit.run_cmd ? h("p", { class: "small" }, h("span", { class: "muted" }, "How to run it: "), d.kit.run_cmd) : null,
    d.kit.status_note ? h("p", { class: "small" }, h("span", { class: "muted" }, d.status_source === "github" ? `Last status (STATUS.md on GitHub, ${ago(d.status_at ?? null)}): ` : d.status_source === "paste" ? `Last status (pasted, ${ago(d.status_at ?? null)}): ` : "Last status: "), d.kit.status_note)
      : lastEvent ? h("p", { class: "small" }, h("span", { class: "muted" }, `Last note (${ago(lastEvent.occurred_at)}): `), lastEvent.summary) : null,
    t.stall_reason ? h("p", { class: "small" }, h("span", { class: "muted" }, "What got in the way: "), t.stall_reason) : null,
    h("button", { class: "btn", onclick: go(`#focus/start/${id}`) }, "Start a focus session on this"),
    promptButton(id),
    d.tidy.length ? h("div", { style: "display:flex;flex-direction:column;gap:4px" }, h("p", { class: "kicker" }, "Tidy up (optional)"), ...d.tidy.map((x) => h("p", { class: "small muted" }, x))) : null,
    h("button", { class: "btn", onclick: go(`#restart/${id}/paste`) }, "Paste a STATUS.md or chat summary"),
    h("button", { class: "btn text small", style: "align-self:center", onclick: go(`#restart/${id}/edit`) }, d.saved ? "Edit the kit" : "Fill in the kit")));
}

type Draft = { status: string | null; next_step: string | null; blocker: string | null };

/** Paste import (M3 item 3): paste, read, confirm or fix, save. The pasted text is never stored. */
async function pasteView(host: RestartHost, id: number): Promise<void> {
  const d = await api<Detail>(`/api/restart/${id}`);
  const t = d.thread;
  const box = h("textarea", { "aria-label": "Pasted text", rows: "9", placeholder: "Paste a STATUS.md, or ask the Claude chat: \"Summarize where this project stands and the next step.\" Then paste the answer here.", style: `${field};min-height:180px;padding:12px 14px;line-height:1.45;resize:vertical` }) as HTMLTextAreaElement;
  const msg = h("p", { class: "small", role: "status", "aria-live": "polite" });
  const read = h("button", { class: "btn primary" }, "Read it");
  const out = h("div", { style: "display:flex;flex-direction:column;gap:12px" });
  read.addEventListener("click", async () => {
    const text = box.value.trim();
    if (!text) { msg.textContent = "Paste some text first."; return; }
    if (suggestsCrisis(text)) { host.show(frame(host, `#restart/${id}`, careCard())); return; }
    read.setAttribute("disabled", "");
    msg.textContent = "Reading...";
    try {
      const r = await api<{ draft?: Draft; notice?: string | null; crisis?: Care }>(`/api/restart/${id}/paste`, { text });
      if (r.crisis) { host.show(frame(host, `#restart/${id}`, careCard(r.crisis))); return; }
      msg.textContent = r.notice ?? "";
      confirm(r.draft!);
    } catch (e) { msg.textContent = (e as Error).message; }
    read.removeAttribute("disabled");
  });
  const confirm = (dr: Draft) => {
    const row = (key: keyof Draft, label: string) => {
      const el = h("textarea", { "aria-label": label, rows: "2", style: `${field};min-height:56px;padding:10px 14px;line-height:1.4;resize:vertical` }) as HTMLTextAreaElement;
      el.value = dr[key] ?? "";
      return { key, el, wrap: h("label", { style: "display:flex;flex-direction:column;gap:6px" }, h("span", { class: "kicker" }, label), el) };
    };
    const rows = [row("status", "Where it stands"), row("next_step", "Next step"), row("blocker", "What is in the way")];
    const save = h("button", { class: "btn primary" }, "Looks right. Save");
    save.addEventListener("click", async () => {
      const body = Object.fromEntries(rows.map((r) => [r.key, r.el.value.trim()]));
      if (suggestsCrisis(Object.values(body).join(" "))) { host.show(frame(host, `#restart/${id}`, careCard())); return; }
      save.setAttribute("disabled", "");
      try {
        const r = await api<{ ok?: true; crisis?: Care }>(`/api/restart/${id}/paste/save`, body);
        if (r.crisis) { host.show(frame(host, `#restart/${id}`, careCard(r.crisis))); return; }
        location.hash = `#restart/${id}`;
      } catch (e) { msg.textContent = (e as Error).message; save.removeAttribute("disabled"); }
    });
    out.replaceChildren(h("p", { class: "small muted" }, "Fix anything that is off. Empty fields are not saved."), ...rows.map((r) => r.wrap), save);
    rows[0]!.el.focus();
  };
  host.show(frame(host, `#restart/${id}`,
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15;overflow-wrap:anywhere" }, t.name),
    h("p", { class: "muted small" }, `I pull out where it stands, the next step and what is in the way. You check it before it saves. The pasted text is not kept.${t.domain === "LCS" ? " Do not paste client data." : ""}`),
    box, read, msg, out));
}

async function editView(host: RestartHost, id: number): Promise<void> {
  const d = await api<Detail>(`/api/restart/${id}`);
  const t = d.thread;
  const input = (key: keyof Kit, label: string, placeholder: string, type = "text") => {
    const el = h("input", { type, "aria-label": label, placeholder, style: field, autocapitalize: "off", autocorrect: "off", spellcheck: "false" }) as HTMLInputElement;
    el.value = d.kit[key] ?? "";
    return { key, el, wrap: h("label", { style: "display:flex;flex-direction:column;gap:6px" }, h("span", { class: "kicker" }, label), el) };
  };
  const fields = [
    input("folder", "Folder on your computer", `~/Code/${t.slug}`),
    input("repo_url", "GitHub repo link", "https://github.com/you/project", "url"),
    input("chat_url", "claude.ai chat or artifact link", "https://claude.ai/chat/...", "url"),
    input("run_cmd", "How to run it", "npm run dev"),
    input("status_note", "Last status, one line", "Voice layer works. Note import half done."),
    input("notion_url", "Notion page link", "https://www.notion.so/...", "url"),
  ];
  // Put the field his First Uncover answer points to first.
  if (d.ask_first) fields.sort((a, b) => Number(b.key === d.ask_first) - Number(a.key === d.ask_first));
  const msg = h("p", { class: "small", role: "status" });
  const save = h("button", { class: "btn primary" }, "Save the kit");
  save.addEventListener("click", async () => {
    const body = Object.fromEntries(fields.map((f) => [f.key, f.el.value.trim()]));
    if (suggestsCrisis(`${body.run_cmd} ${body.status_note}`)) { host.show(frame(host, `#restart/${id}`, careCard())); return; }
    save.setAttribute("disabled", "");
    try {
      const r = await api<{ ok?: true; crisis?: Care }>(`/api/restart/${id}`, body);
      if (r.crisis) { host.show(frame(host, `#restart/${id}`, careCard(r.crisis))); return; }
      location.hash = `#restart/${id}`;
    } catch (e) { msg.textContent = (e as Error).message; save.removeAttribute("disabled"); }
  });
  host.show(frame(host, `#restart/${id}`,
    h("h1", { class: "serif", style: "font-size:26px;line-height:1.15;overflow-wrap:anywhere" }, t.name),
    h("p", { class: "muted small" }, t.lives_in ? `You said: ${t.lives_in}. Fill in what you know. Links and paths only, no client data.` : "Fill in what you know. Links and paths only, no client data."),
    ...fields.map((f) => f.wrap),
    save, msg));
}

export function renderRestart(host: RestartHost): boolean {
  const m = /^#restart(?:\/(\d+))?(\/edit|\/paste)?\/?$/.exec(location.hash);
  if (!m) return false;
  const here = location.hash;
  host.show(frame(host, m[1] ? "#restart" : null, h("p", { class: "muted", role: "status" }, "Loading...")));
  const run = !m[1] ? list(host) : m[2] === "/edit" ? editView(host, Number(m[1])) : m[2] === "/paste" ? pasteView(host, Number(m[1])) : kitView(host, Number(m[1]));
  run.catch((e) => {
    if (location.hash !== here) return;
    host.show(frame(host, m[1] ? "#restart" : null, h("p", { class: "error", role: "alert" }, (e as Error).message),
      h("button", { class: "btn", onclick: () => renderRestart(host) }, "Try again")));
  });
  return true;
}
