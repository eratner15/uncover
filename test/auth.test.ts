import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { COOKIE, makeSession, validSession } from "../src/auth";
import { makeD1 } from "./d1";
import type { Env } from "../src/env";

const PW = "correct horse battery staple";
const env = (pw: string | undefined = PW): Env => ({
  DB: makeD1(), ENVIRONMENT: "preview", APP_PASSWORD: pw,
  ASSETS: { fetch: async () => new Response("asset", { status: 200 }) } as unknown as Fetcher,
});
const login = (e: Env, password: unknown, ip = "1.2.3.4") =>
  handle(new Request("https://x/api/login", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ password }) }), e);
const cookieOf = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0]!;

describe("app password", () => {
  it("signs in with the right password and sets a secure 30-day cookie", async () => {
    const e = env();
    const r = await login(e, PW);
    expect(r.status).toBe(200);
    const sc = r.headers.get("set-cookie")!;
    expect(sc).toMatch(/HttpOnly/);
    expect(sc).toMatch(/Secure/);
    expect(sc).toMatch(/SameSite=Lax/);
    expect(sc).toMatch(/Max-Age=2592000/);
    const api = await handle(new Request("https://x/api/threads", { headers: { cookie: cookieOf(r) } }), e);
    expect(api.status).toBe(200);
  });

  it("refuses a wrong password and locks an IP after 8 wrong tries", async () => {
    const e = env();
    for (let i = 0; i < 8; i++) expect((await login(e, "nope")).status).toBe(401);
    expect((await login(e, PW)).status).toBe(429); // locked, even with the right one
    expect((await login(e, PW, "5.6.7.8")).status).toBe(200); // another IP is fine
  });

  it("fails closed when no password is set", async () => {
    const e = env("");
    expect((await login(e, "anything")).status).toBe(503);
    expect((await handle(new Request("https://x/api/threads"), e)).status).toBe(401);
  });

  it("rejects forged, tampered and expired cookies", async () => {
    const e = env();
    const good = await makeSession(e);
    const [exp, sig] = good.split(".");
    const req = (v: string) => new Request("https://x/", { headers: { cookie: `${COOKIE}=${v}` } });
    expect(await validSession(req(good), e)).toBe(true);
    expect(await validSession(req(`${Number(exp) + 999}.${sig}`), e)).toBe(false);
    expect(await validSession(req(`${exp}.${"A".repeat(43)}`), e)).toBe(false);
    expect(await validSession(req(good), env("another password"))).toBe(false); // password changed
    const old = await makeSession(e, Date.now() - 31 * 86400 * 1000);
    expect(await validSession(req(old), e)).toBe(false);
  });

  it("sends pages to the login page, and serves the login page and icons without a session", async () => {
    const e = env();
    const page = await handle(new Request("https://x/focus?x=1"), e);
    expect(page.status).toBe(302);
    expect(page.headers.get("location")).toBe("/login?next=%2Ffocus%3Fx%3D1");
    expect((await handle(new Request("https://x/login"), e)).status).toBe(200);
    expect((await handle(new Request("https://x/icons/icon-192.png"), e)).status).toBe(200);
    expect((await handle(new Request("https://x/index.html"), e)).status).toBe(302);
  });

  it("signs out by clearing the cookie", async () => {
    const r = await handle(new Request("https://x/api/logout", { method: "POST" }), env());
    expect(r.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });
});
