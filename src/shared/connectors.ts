// Connector health (M3 item 7, MASTER_PROMPT.md section 11: "If a connector fails twice, log it and continue.
// Show connector health on a settings screen."). What each source reads and never reads, in plain words.
export interface ConnectorInfo { key: string; label: string; reads: string; never: string; how: string; built?: false }

export const CONNECTORS: ConnectorInfo[] = [
  { key: "google_calendar", label: "Google Calendar", reads: "Today's event times, titles and places, to plan your day and switches.", never: "Event titles are not stored. Nothing is changed or sent.", how: "Add its private iCal link to the CALENDAR_ICS_URLS secret." },
  { key: "outlook_calendar", label: "Outlook calendar", reads: "Today's event times, titles and places, to plan your day and switches.", never: "Event titles are not stored. Nothing is changed or sent.", how: "Publish the calendar and add its ICS link to the CALENDAR_ICS_URLS secret." },
  { key: "github", label: "GitHub", reads: "Your repo list, new commits on the main branch, and each STATUS.md.", never: "Source code and secrets. LCS repos: commit counts only.", how: "Add a read-only token as the GITHUB_TOKEN secret." },
  { key: "gmail", label: "Gmail", reads: "Not built yet. Plan: sender, subject and date only, to find flights and threads that wait on you.", never: "Mail bodies. LCS client mail.", how: "Not built yet.", built: false },
  { key: "outlook_mail", label: "Outlook mail", reads: "Not built yet. Plan: sender, subject and date only.", never: "Mail bodies. LCS client mail.", how: "Not built yet.", built: false },
  { key: "notion", label: "Notion", reads: "The title and last edit time of the pages you link on a restart kit, to see when a thread moves.", never: "Page content. Pages you do not link. LCS pages: edit time only.", how: "Make a Notion integration with Read content, share your thread pages with it, add its token as the NOTION_TOKEN secret, then add each page link to the thread's restart kit." },
];

export type HealthStatus = "not_connected" | "ok" | "failing";
export interface HealthRow { connector: string; status: HealthStatus; consecutive_failures: number; last_success_at: string | null }

export const ago = (iso: string | null, now: Date): string => {
  if (!iso) return "never";
  const m = Math.floor((now.getTime() - Date.parse(iso)) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.floor(m / 60);
  if (hrs < 24) return `${hrs} ${hrs === 1 ? "hour" : "hours"} ago`;
  const d = Math.floor(hrs / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};

/** One plain status line for the settings screen. `configured` = its secret is set on the server. */
export function healthLine(row: HealthRow | undefined, configured: boolean, now: Date, built = true): { state: "ok" | "failing" | "waiting" | "off"; line: string } {
  if (!built) return { state: "off", line: "Not built yet." };
  if (row?.status === "failing") return { state: "failing", line: `Not working. ${row.consecutive_failures} failed reads in a row. Last worked ${ago(row.last_success_at, now)}.` };
  if (row?.status === "ok") return { state: "ok", line: `Working. Last read ${ago(row.last_success_at, now)}.` };
  if (configured) return { state: "waiting", line: "Set up. Waiting for the first read." };
  return { state: "off", line: "Not connected." };
}
