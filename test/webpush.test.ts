import { describe, expect, it } from "vitest";
import {
  b64urlDecode,
  b64urlEncode,
  buildPushRequest,
  encryptPayload,
  generateVapidKeys,
  isAllowedEndpoint,
  sendPush,
  validSubscription,
  vapidJwt,
} from "../src/push/webpush";

const enc = new TextEncoder();

async function ecdhPairFromRaw(privB64: string, pubB64: string): Promise<CryptoKeyPair> {
  const pub = b64urlDecode(pubB64);
  const jwk = { kty: "EC", crv: "P-256", x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)), d: privB64, ext: true };
  const privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKey = await crypto.subtle.importKey("raw", pub, { name: "ECDH", namedCurve: "P-256" }, true, []);
  return { privateKey, publicKey };
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, n: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, n * 8));
}

/** Receiver side of RFC 8291, as the browser does it. */
async function decrypt(body: Uint8Array<ArrayBuffer>, ua: CryptoKeyPair, authB64: string): Promise<string> {
  const salt = body.slice(0, 16);
  const idlen = body[20]!;
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
  const info = new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(b64urlDecode(authB64), ecdh, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function browserSubscription() {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const p256dh = b64urlEncode((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const auth = b64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
  return { ua, sub: { endpoint: "https://web.push.apple.com/QGuQyavXutnMjDsdW_SDhd", p256dh, auth } };
}

describe("web push encryption (RFC 8291)", () => {
  it("matches the RFC 8291 appendix A example byte for byte", async () => {
    const as = await ecdhPairFromRaw(
      "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
      "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    );
    const body = await encryptPayload(
      enc.encode("When I grow up, I want to be a watermelon"),
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      "BTBZMqHH6r4Tts7J_aSIgg",
      { salt: b64urlDecode("DGv6ra1nlYgDCS1FRnbzlw"), senderKeys: as },
    );
    expect(b64urlEncode(body)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("round-trips a JSON payload that the browser can decrypt", async () => {
    const { ua, sub } = await browserSubscription();
    const body = await encryptPayload(enc.encode(JSON.stringify({ title: "Evening review" })), sub.p256dh, sub.auth);
    expect(body.slice(16, 20)).toEqual(new Uint8Array([0, 0, 16, 0])); // record size 4096
    expect(body[20]).toBe(65);
    expect(JSON.parse(await decrypt(body, ua, sub.auth))).toEqual({ title: "Evening review" });
  });
});

describe("VAPID (RFC 8292)", () => {
  it("signs an ES256 JWT for the push service origin that verifies with the public key", async () => {
    const keys = await generateVapidKeys();
    expect(b64urlDecode(keys.publicKey)).toHaveLength(65);
    expect(b64urlDecode(keys.privateKey)).toHaveLength(32);
    const jwt = await vapidJwt("https://web.push.apple.com/abc", { ...keys, subject: "https://uncover.cafecito-ai.com" }, 1_000_000);
    const [h, c, s] = jwt.split(".") as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h)))).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(c)))).toEqual({ aud: "https://web.push.apple.com", exp: 1_000_000 + 43200, sub: "https://uncover.cafecito-ai.com" });
    const pub = await crypto.subtle.importKey("raw", b64urlDecode(keys.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(b64urlDecode(s)).toHaveLength(64);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, b64urlDecode(s), enc.encode(`${h}.${c}`))).toBe(true);
  });

  it("builds the push request with the VAPID header, aes128gcm and a TTL", async () => {
    const keys = await generateVapidKeys();
    const { ua, sub } = await browserSubscription();
    const req = await buildPushRequest(sub, { hi: 1 }, { ...keys, subject: "mailto:x@example.com" }, 1800);
    expect(req.method).toBe("POST");
    expect(req.url).toBe(sub.endpoint);
    expect(req.headers.get("authorization")).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
    expect(req.headers.get("content-encoding")).toBe("aes128gcm");
    expect(req.headers.get("ttl")).toBe("1800");
    const body = new Uint8Array(await req.arrayBuffer());
    expect(JSON.parse(await decrypt(body, ua, sub.auth))).toEqual({ hi: 1 });
  });

  it("reports gone subscriptions", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:x@example.com" };
    const { sub } = await browserSubscription();
    const gone = await sendPush(sub, {}, keys, (async () => new Response(null, { status: 410 })) as typeof fetch);
    expect(gone).toEqual({ ok: false, status: 410, gone: true });
    const ok = await sendPush(sub, {}, keys, (async () => new Response(null, { status: 201 })) as typeof fetch);
    expect(ok).toEqual({ ok: true, status: 201, gone: false });
  });
});

describe("push endpoint checks", () => {
  it("allows only https push services", () => {
    expect(isAllowedEndpoint("https://web.push.apple.com/x")).toBe(true);
    expect(isAllowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isAllowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isAllowedEndpoint("http://web.push.apple.com/x")).toBe(false);
    expect(isAllowedEndpoint("https://evil.example.com/push.apple.com")).toBe(false);
    expect(isAllowedEndpoint("https://push.apple.com.evil.com/x")).toBe(false);
    expect(isAllowedEndpoint("https://web.push.apple.com:8443/x")).toBe(false);
    expect(isAllowedEndpoint("not a url")).toBe(false);
  });

  it("validates the subscription keys", async () => {
    const { sub } = await browserSubscription();
    expect(validSubscription(sub)).toBe(true);
    expect(validSubscription({ ...sub, auth: "AAAA" })).toBe(false);
    expect(validSubscription({ ...sub, p256dh: b64urlEncode(new Uint8Array(65)) })).toBe(false);
    expect(validSubscription({ ...sub, endpoint: "https://example.com/x" })).toBe(false);
    expect(validSubscription(null)).toBe(false);
  });
});
