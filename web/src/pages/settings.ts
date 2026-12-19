// Settings page (web/public/settings.html, served at /settings): evening ping time and push on this phone.
import {
  disablePush,
  enablePush,
  getEveningSettings,
  installHintElement,
  needsInstallForPush,
  pushState,
  saveEveningSettings,
  sendTestPush,
  start,
  type EveningSettings,
  type PushState,
} from "../pwa";

import { h } from "../dom";

start();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const phoneTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
let current: EveningSettings | null = null;

const q = new URLSearchParams(location.search);
const theme = q.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;

function showSettings(s: EveningSettings): void {
  current = s;
  $<HTMLInputElement>("ev-on").checked = s.enabled;
  $<HTMLInputElement>("ev-time").value = s.time;
  $<HTMLInputElement>("ev-time").disabled = !s.enabled;
  $("tz").textContent = s.timezone.replace(/_/g, " ");
  const differ = !!phoneTz && phoneTz !== s.timezone;
  $("tz-use").hidden = !differ;
  if (differ) $("tz-use").textContent = `Use this phone's time zone (${phoneTz.replace(/_/g, " ")})`;
}

async function save(patch: Partial<EveningSettings>): Promise<void> {
  $("ev-note").textContent = "Saving...";
  const r = await saveEveningSettings(patch).catch(() => ({ ok: false, status: 0, body: null }));
  if (r.ok && r.body) {
    showSettings(r.body);
    $("ev-note").textContent = r.body.enabled ? `Saved. The ping comes at ${r.body.time}.` : "Saved. The evening ping is off.";
  } else {
    $("ev-note").textContent = "Not saved. Check your connection and try again.";
    if (current) showSettings(current);
  }
}

$("ev-on").addEventListener("change", (e) => save({ enabled: (e.target as HTMLInputElement).checked }));
$("ev-time").addEventListener("change", (e) => {
  const v = (e.target as HTMLInputElement).value;
  if (v) save({ time: v.slice(0, 5) });
});
$("tz-use").addEventListener("click", () => save({ timezone: phoneTz }));

const STATES: Record<PushState, [string, string]> = {
  on: ["On for this phone.", "The evening ping comes here."],
  off: ["Off for this phone.", "Turn it on to get the evening ping."],
  blocked: ["Blocked.", "Open iPhone Settings, then Notifications, then Uncover, and allow notifications."],
  install_first: ["Not available yet.", ""],
  not_configured: ["Not ready on the server.", "The push key is not set yet. Run npm run vapid:secrets once."],
  unsupported: ["Not available in this browser.", "Open Uncover from the Home Screen on your iPhone."],
};

async function showPush(state?: PushState): Promise<void> {
  const s = state ?? (await pushState().catch((): PushState => "unsupported"));
  const [status, help] = STATES[s];
  $("np-status").textContent = status;
  $("np-help").textContent = help;
  $("np-on").hidden = s !== "off";
  $("np-test").hidden = s !== "on";
  $("np-off").hidden = s !== "on";
  const slot = $("hint-slot");
  slot.replaceChildren();
  if (s === "install_first" || needsInstallForPush()) slot.appendChild(installHintElement({ inline: true }));
}

$("np-on").addEventListener("click", async () => {
  $("np-note").textContent = "";
  const r = await enablePush().catch(() => ({ ok: false, state: "off" as PushState }));
  await showPush(r.state);
  $("np-note").textContent = r.ok ? "Done." : r.state === "off" ? "Not turned on. Try again." : "";
});
$("np-off").addEventListener("click", async () => {
  await disablePush().catch(() => undefined);
  await showPush("off");
  $("np-note").textContent = "Turned off on this phone.";
});
$("np-test").addEventListener("click", async () => {
  $("np-note").textContent = "Sending...";
  const r = await sendTestPush().catch(() => ({ ok: false, status: 0 }));
  $("np-note").textContent = r.ok ? "Sent. It can take a few seconds." : r.status === 429 ? "That is enough tests for today." : "Not sent. Turn notifications off and on, then try again.";
});

getEveningSettings()
  .then((r) => {
    if (r.ok && r.body) showSettings(r.body);
    else $("ev-note").textContent = "Could not load. Check your connection.";
  })
  .catch(() => {
    $("ev-note").textContent = "Could not load. Check your connection.";
  });
showPush();

// Connections (M3 item 7): connector health, what each source reads and never reads.
type Conn = { key: string; label: string; reads: string; never: string; how: string; state: "ok" | "failing" | "waiting" | "off"; line: string };
const STATE_WORD: Record<Conn["state"], string> = { ok: "Working", failing: "Not working", waiting: "Set up", off: "Off" };
fetch("/api/connectors", { credentials: "same-origin" })
  .then((r) => (r.ok ? (r.json() as Promise<{ connectors: Conn[] }>) : Promise.reject(new Error(String(r.status)))))
  .then(({ connectors }) => {
    $("cn-list").replaceChildren(...connectors.map((c) => h("div", { class: "cn", "data-connector": c.key },
      h("h3", {}, h("span", {}, c.label), h("span", { class: `state ${c.state}` }, STATE_WORD[c.state])),
      h("p", { class: "muted" }, c.line),
      h("details", {}, h("summary", {}, "What it reads"),
        h("p", {}, c.reads),
        h("p", { class: "muted" }, `Never: ${c.never}`),
        c.state === "off" && c.line !== "Not built yet." ? h("p", { class: "muted" }, `To connect: ${c.how}`) : null))));
  })
  .catch(() => { $("cn-list").replaceChildren(h("p", { class: "muted" }, "Could not load. Check your connection.")); });

// App health (production readiness, 2026-12-11): a failed cron job or server error shows here, not only in logs.
type Health = { ok: boolean; lines: string[] };
fetch("/api/health/jobs", { credentials: "same-origin" })
  .then((r) => (r.ok ? (r.json() as Promise<Health>) : Promise.reject(new Error(String(r.status)))))
  .then(({ ok, lines }) => {
    $("ah-list").replaceChildren(...lines.map((l) => h("p", { class: ok ? "ah-line" : "ah-line warn" }, l)));
  })
  .catch(() => { $("ah-list").replaceChildren(h("p", { class: "muted" }, "Could not load. Check your connection.")); });

// Model cost (M10 item 5): this month's spend, the cap, what is left. Paid calls stop at 80% of the cap.
type Cost = { month_to_date_usd: number; cap_usd: number | null; stop_at_usd: number | null; remaining_usd: number | null; stopped: boolean; month?: string };
const usd = (n: number) => `$${n.toFixed(2)}`;
const monthName = (m?: string) => {
  const d = m ? new Date(`${m}-01T00:00:00Z`) : new Date();
  return d.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
};
fetch("/api/cost", { credentials: "same-origin" })
  .then((r) => (r.ok ? (r.json() as Promise<Cost>) : Promise.reject(new Error(String(r.status)))))
  .then((c) => {
    const spent = c.month_to_date_usd;
    const out: Array<HTMLElement> = [h("p", { class: "mc-spent", id: "mc-spent" }, `${usd(spent)} spent in ${monthName(c.month)}`)];
    if (c.cap_usd === null) {
      out.push(h("p", { class: "muted" }, "No monthly cap is set."));
    } else {
      const pct = Math.min(100, Math.round((spent / c.cap_usd) * 100));
      out.push(
        h("div", { class: "mc-bar", "aria-hidden": "true" }, h("span", { style: `width:${pct}%` })),
        h("p", { class: "muted", id: "mc-pct" }, `${pct}% of the cap`),
        h("p", { class: "ah-line", id: "mc-cap" }, `Cap: ${usd(c.cap_usd)} a month. Left: ${usd(c.remaining_usd ?? 0)}.`),
        h("p", { class: "muted" }, `Model calls stop at ${usd(c.stop_at_usd ?? c.cap_usd * 0.8)}, which is 80% of the cap.`),
      );
      if (c.stopped) out.push(h("p", { class: "ah-line warn", id: "mc-warn" }, "Spend passed 80% of the cap. The coach uses plain replies until next month."));
    }
    $("mc-body").replaceChildren(...out);
  })
  .catch(() => { $("mc-body").replaceChildren(h("p", { class: "muted" }, "Could not load. Check your connection.")); });

// Your data: download a copy, or delete it all. The delete asks him to type the phrase first.
const DELETE_PHRASE = "delete all my data";
const ydConfirm = $("yd-confirm");
const ydPhrase = $<HTMLInputElement>("yd-phrase");
const ydGo = $<HTMLButtonElement>("yd-go");
$("yd-delete").addEventListener("click", () => {
  ydConfirm.hidden = false;
  $("yd-delete").hidden = true;
  $("yd-note").textContent = "";
  ydPhrase.focus();
});
$("yd-cancel").addEventListener("click", () => {
  ydConfirm.hidden = true;
  $("yd-delete").hidden = false;
  ydPhrase.value = "";
  ydGo.disabled = true;
});
ydPhrase.addEventListener("input", () => {
  ydGo.disabled = ydPhrase.value.trim().toLowerCase() !== DELETE_PHRASE;
});
ydGo.addEventListener("click", async () => {
  ydGo.disabled = true;
  $("yd-note").textContent = "Deleting...";
  const r = await fetch("/api/data/delete", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirm: ydPhrase.value.trim().toLowerCase() }),
  }).catch(() => null);
  if (r && r.ok) {
    const body = (await r.json().catch(() => ({}))) as { total?: number };
    ydConfirm.hidden = true;
    ydPhrase.value = "";
    $("yd-note").textContent = `Deleted. ${body.total ?? 0} items are gone. Uncover starts again from the beginning.`;
  } else {
    ydGo.disabled = false;
    $("yd-note").textContent = r && r.status === 401 ? "Your session ended. Reload the page to sign in again." : "Nothing was deleted. Check your connection and try again.";
  }
});
