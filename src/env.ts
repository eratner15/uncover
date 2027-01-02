export interface Env {
  DB: D1Database;
  /** Static files in web/public. Every request reaches the Worker first (run_worker_first = true). */
  ASSETS?: Fetcher;
  AUDIO?: R2Bucket;
  CONTEXT?: KVNamespace;
  /** Workers AI (Whisper speech to text, Aura text to speech). Optional: voice routes answer 503 without it. */
  AI?: { run(model: string, input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> };

  /** "local" | "preview" | "production". Only "local" skips Cloudflare Access checks. */
  ENVIRONMENT: string;
  /** Hard monthly API cap in USD. LLM calls stop at 80% (MASTER_PROMPT.md section 14A.4). */
  MONTHLY_BUDGET_USD?: string;
  /** Cloudflare Access team domain, e.g. "evan.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** Cloudflare Access application audience (AUD) tag. */
  ACCESS_AUD?: string;
  /** Owners to list repos for, comma separated. */
  GITHUB_OWNERS?: string;

  // Secrets (wrangler secret put / .dev.vars). Never commit.
  ANTHROPIC_API_KEY?: string;
  ENCRYPTION_KEY?: string;
  /** App password (Evan sets it in the Cloudflare dashboard). Without it nobody can sign in, except local dev. */
  APP_PASSWORD?: string;
  /** Secret path token for the chat connection at /mcp/<token> (chat-first week, 2026-12-15). Unset: /mcp is off. */
  MCP_TOKEN?: string;
  GITHUB_TOKEN?: string;
  /** Notion internal integration token (read content only). Pages must be shared with the integration. */
  NOTION_TOKEN?: string;
  /** Web push (VAPID). Set both with `npm run vapid:secrets`. The private key is a Worker secret only. */
  /** Private iCal feed URLs (Google, Outlook), one per line. Worker secret only. Read only, never stored. */
  CALENDAR_ICS_URLS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** "mailto:..." or "https://...". Defaults to the app URL. */
  VAPID_SUBJECT?: string;
}
