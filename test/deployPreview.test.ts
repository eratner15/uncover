import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { accessFromBindings, looksReal, missingVars, previewConfig, main, withLiveAccess } from "../scripts/deploy-preview";

const base = readFileSync(join(__dirname, "..", "wrangler.toml"), "utf8");
const ID = "3f2a9c1e-1111-4222-8333-944455556666";

describe("preview deploy script", () => {
  it("lists missing credentials", () => {
    expect(missingVars({ CLOUDFLARE_API_TOKEN: "x", ACCESS_AUD: " " })).toEqual(["CLOUDFLARE_ACCOUNT_ID", "ACCESS_TEAM_DOMAIN", "ACCESS_AUD"]);
  });

  it("exits 2 (skipped) without credentials and deploys nothing", () => {
    expect(main([], {})).toBe(2);
  });

  it("refuses arguments, so it cannot target another environment", () => {
    expect(main(["--env", "production"], {})).toBe(1);
  });

  it("sets only the preview D1 id and adds the Access vars to the preview env", () => {
    const out = previewConfig(base, ID, "evan.cloudflareaccess.com", "aud123");
    // Top-level (local) DB keeps the placeholder; preview DB gets the real id.
    const [top, preview] = out.split("[env.preview]");
    expect(top).toContain('database_id = "00000000-0000-0000-0000-000000000000"');
    expect(top).not.toContain(ID);
    expect(preview).toContain(`database_id = "${ID}"`);
    expect(preview).toMatch(/\[env\.preview\.vars\]\nACCESS_TEAM_DOMAIN = "evan\.cloudflareaccess\.com"\nACCESS_AUD = "aud123"/);
    expect(out).not.toContain("netlify");
  });

  it("rejects a placeholder or malformed D1 id", () => {
    expect(() => previewConfig(base, "00000000-0000-0000-0000-000000000000", "a", "b")).toThrow();
    expect(() => previewConfig(base, "not-an-id", "a", "b")).toThrow();
  });
});

describe("looksReal", () => {
  it("rejects proxy placeholders and accepts real shapes", () => {
    expect(looksReal("GITHUB_TOKEN", "proxy-token-x")).toBe(false);
    expect(looksReal("GITHUB_TOKEN", "github_pat_" + "a".repeat(40))).toBe(true);
    expect(looksReal("ANTHROPIC_API_KEY", "dummy")).toBe(false);
    expect(looksReal("ANTHROPIC_API_KEY", "sk-ant-" + "b".repeat(60))).toBe(true);
    expect(looksReal("ENCRYPTION_KEY", btoa("x".repeat(32)))).toBe(true);
    expect(looksReal("ENCRYPTION_KEY", btoa("short"))).toBe(false);
    expect(looksReal("ENCRYPTION_KEY", "not base64!!")).toBe(false);
  });
});

describe("preview backup", () => {
  it("exports the preview database before it applies migrations", () => {
    const src = readFileSync(join(__dirname, "..", "scripts", "deploy-preview.ts"), "utf8");
    const exp = src.indexOf("wrangler(exportArgs(PREVIEW_DB");
    const mig = src.indexOf("wrangler(migrateArgs(PREVIEW_DB");
    expect(exp).toBeGreaterThan(0);
    expect(mig).toBeGreaterThan(exp);
  });
});

describe("Access vars from the live Worker", () => {
  const bindings = [
    { type: "plain_text", name: "ACCESS_AUD", text: "aud123" },
    { type: "plain_text", name: "ACCESS_TEAM_DOMAIN", text: "evan.cloudflareaccess.com" },
    { type: "secret_text", name: "APP_PASSWORD" },
    { type: "plain_text", name: "ENVIRONMENT", text: "preview" },
  ];
  const ok = (async () => new Response(JSON.stringify({ success: true, result: { bindings } }))) as unknown as typeof fetch;

  it("keeps only the two plain-text Access vars", () => {
    expect(accessFromBindings(bindings)).toEqual({ ACCESS_AUD: "aud123", ACCESS_TEAM_DOMAIN: "evan.cloudflareaccess.com" });
  });

  it("fills missing Access vars when the token and account are set", async () => {
    const env = await withLiveAccess({ CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "a" }, ok);
    expect(missingVars(env)).toEqual([]);
  });

  it("does not call the API without credentials, and keeps values already set", async () => {
    let calls = 0;
    const spy = (async () => { calls++; return new Response("{}"); }) as unknown as typeof fetch;
    expect(missingVars(await withLiveAccess({}, spy))).toHaveLength(4);
    const set = { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "a", ACCESS_TEAM_DOMAIN: "x", ACCESS_AUD: "y" };
    expect(await withLiveAccess(set, spy)).toBe(set);
    expect(calls).toBe(0);
  });

  it("leaves env as is when the API fails", async () => {
    const bad = (async () => new Response("no", { status: 403 })) as unknown as typeof fetch;
    const env = await withLiveAccess({ CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "a" }, bad);
    expect(missingVars(env)).toEqual(["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"]);
  });
});
