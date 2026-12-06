// Cloudflare Access guard. Single user. Fails closed outside local dev.
// Verifies the Cf-Access-Jwt-Assertion header (RS256) against the team's public certs
// and checks the application audience (AUD) and expiry.
import type { Env } from "./env";

interface Jwk extends JsonWebKey {
  kid?: string;
}

let certCache: { domain: string; keys: Jwk[]; fetchedAt: number } | null = null;
const CERT_TTL_MS = 60 * 60 * 1000;

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part))) as T;
}

async function getKeys(domain: string, fetchImpl: typeof fetch): Promise<Jwk[]> {
  if (certCache && certCache.domain === domain && Date.now() - certCache.fetchedAt < CERT_TTL_MS) return certCache.keys;
  const res = await fetchImpl(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs fetch failed: ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  certCache = { domain, keys: body.keys, fetchedAt: Date.now() };
  return body.keys;
}

export function resetAccessCertCache(): void {
  certCache = null;
}

export interface AccessResult {
  ok: boolean;
  email?: string;
  reason?: string;
}

export async function verifyAccess(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<AccessResult> {
  if (env.ENVIRONMENT === "local") return { ok: true, email: "local-dev" };
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return { ok: false, reason: "access_not_configured" };

  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { ok: false, reason: "missing_token" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed_token" };
  const [h, p, s] = parts as [string, string, string];

  let header: { alg?: string; kid?: string };
  let payload: { aud?: string | string[]; exp?: number; nbf?: number; email?: string; iss?: string };
  try {
    header = decodeJson(h);
    payload = decodeJson(p);
  } catch {
    return { ok: false, reason: "malformed_token" };
  }
  if (header.alg !== "RS256") return { ok: false, reason: "bad_alg" };

  const keys = await getKeys(env.ACCESS_TEAM_DOMAIN, fetchImpl);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return { ok: false, reason: "unknown_kid" };

  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!valid) return { ok: false, reason: "bad_signature" };

  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return { ok: false, reason: "bad_audience" };
  if (payload.iss && payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return { ok: false, reason: "bad_issuer" };
  if (typeof payload.exp !== "number" || payload.exp < nowSec) return { ok: false, reason: "expired" };
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 60) return { ok: false, reason: "not_yet_valid" };

  return { ok: true, email: payload.email };
}
