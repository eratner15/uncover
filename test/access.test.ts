import { beforeEach, describe, expect, it } from "vitest";
import { resetAccessCertCache, verifyAccess } from "../src/access";
import type { Env } from "../src/env";

const TEAM = "evan.cloudflareaccess.com";
const AUD = "aud-123";
const NOW = 1_800_000_000;

const b64url = (b: Uint8Array | string) => Buffer.from(typeof b === "string" ? b : b).toString("base64url");

async function setup() {
  const kp = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
  const certsFetch = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as unknown as typeof fetch;
  const sign = async (payload: object, header: object = { alg: "RS256", kid: "k1" }) => {
    const h = b64url(JSON.stringify(header));
    const p = b64url(JSON.stringify(payload));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
  };
  return { certsFetch, sign };
}

const env = (o: Partial<Env> = {}): Env => ({ DB: {} as D1Database, ENVIRONMENT: "preview", ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ...o });
const req = (token?: string) => new Request("https://x/api/threads", { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} });
const good = { aud: [AUD], exp: NOW + 600, iss: `https://${TEAM}`, email: "evan@example.com" };

describe("Cloudflare Access guard", () => {
  beforeEach(() => resetAccessCertCache());

  it("allows local dev without a token", async () => {
    expect((await verifyAccess(req(), env({ ENVIRONMENT: "local" }))).ok).toBe(true);
  });

  it("fails closed when Access is not configured", async () => {
    expect(await verifyAccess(req(), env({ ACCESS_AUD: undefined }))).toMatchObject({ ok: false, reason: "access_not_configured" });
  });

  it("rejects a missing token", async () => {
    expect(await verifyAccess(req(), env())).toMatchObject({ ok: false, reason: "missing_token" });
  });

  it("accepts a valid token", async () => {
    const { certsFetch, sign } = await setup();
    expect(await verifyAccess(req(await sign(good)), env(), certsFetch, NOW)).toEqual({ ok: true, email: "evan@example.com" });
  });

  it("rejects wrong audience, expiry, issuer, alg and a forged signature", async () => {
    const { certsFetch, sign } = await setup();
    expect((await verifyAccess(req(await sign({ ...good, aud: ["other"] })), env(), certsFetch, NOW)).reason).toBe("bad_audience");
    expect((await verifyAccess(req(await sign({ ...good, exp: NOW - 1 })), env(), certsFetch, NOW)).reason).toBe("expired");
    expect((await verifyAccess(req(await sign({ ...good, iss: "https://evil" })), env(), certsFetch, NOW)).reason).toBe("bad_issuer");
    expect((await verifyAccess(req(await sign(good, { alg: "none", kid: "k1" })), env(), certsFetch, NOW)).reason).toBe("bad_alg");
    const other = await setup();
    const forged = await other.sign(good);
    expect((await verifyAccess(req(forged), env(), certsFetch, NOW)).reason).toBe("bad_signature");
  });
});
