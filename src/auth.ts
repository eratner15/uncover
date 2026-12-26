// App password gate (Evan, 2026-12-05: "a basic password I set" instead of the Cloudflare login).
// - Evan sets APP_PASSWORD as a Worker secret in the Cloudflare dashboard. It is never in code or chat.
// - A sign-in gives a signed session cookie for 30 days. The signing key is derived from the password,
//   so changing the password signs everyone out.
// - Fails closed: with no APP_PASSWORD, nobody can sign in (except local dev).
// - Wrong guesses are limited: 8 per IP and 30 in total per 15 minutes.
// - A valid Cloudflare Access token still works, so the workers.dev address can stay behind Access.
import { verifyAccess } from "./access";
import type { Env } from "./env";

export const COOKIE = "uc_session";
export const SESSION_DAYS = 30;
const WINDOW_MIN = 15;
const MAX_PER_IP = 8;
const MAX_TOTAL = 30;

const enc = new TextEncoder();

function b64url(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(keyText: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(keyText), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

/** Equal-time string compare (both sides are fixed-length HMACs). */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const sessionKey = (env: Env) => hmac(env.APP_PASSWORD!, "uncover-session-v1");

export async function makeSession(env: Env, nowMs = Date.now()): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_DAYS * 86400;
  return `${exp}.${await hmac(await sessionKey(env), String(exp))}`;
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export async function validSession(request: Request, env: Env, nowMs = Date.now()): Promise<boolean> {
  if (!env.APP_PASSWORD) return false;
  const c = readCookie(request, COOKIE);
  const m = c ? /^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(c) : null;
  if (!m) return false;
  if (Number(m[1]) * 1000 < nowMs) return false;
  return same(m[2]!, await hmac(await sessionKey(env), m[1]!));
}

/** Signed in by the app password, or by Cloudflare Access when an Access token is sent. */
export async function isSignedIn(request: Request, env: Env): Promise<boolean> {
  if (env.ENVIRONMENT === "local") return true;
  if (await validSession(request, env)) return true;
  if (request.headers.get("Cf-Access-Jwt-Assertion")) return (await verifyAccess(request, env)).ok;
  return false;
}

export function sessionCookie(value: string): string {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/** Checks the password with limits. Returns "ok", "wrong", "locked" or "not_set". */
export async function checkPassword(env: Env, ip: string, given: unknown, nowMs = Date.now()): Promise<"ok" | "wrong" | "locked" | "not_set"> {
  if (!env.APP_PASSWORD) return "not_set";
  const since = new Date(nowMs - WINDOW_MIN * 60000).toISOString();
  const counts = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ip = ? THEN 1 ELSE 0 END) AS mine, COUNT(*) AS total FROM login_attempts WHERE ok = 0 AND at >= ?`,
  ).bind(ip, since).first<{ mine: number | null; total: number }>();
  if ((counts?.mine ?? 0) >= MAX_PER_IP || (counts?.total ?? 0) >= MAX_TOTAL) return "locked";
  const pw = typeof given === "string" ? given : "";
  // Compare HMACs of both, so the time taken does not depend on how much of the password matched.
  const k = "uncover-login-compare";
  const ok = pw.length > 0 && same(await hmac(k, pw), await hmac(k, env.APP_PASSWORD));
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO login_attempts (ip, ok, at) VALUES (?, ?, ?)`).bind(ip, ok ? 1 : 0, new Date(nowMs).toISOString()),
    env.DB.prepare(`DELETE FROM login_attempts WHERE at < ?`).bind(new Date(nowMs - 24 * 3600000).toISOString()),
  ]);
  return ok ? "ok" : "wrong";
}

/** Same-origin path to return to after sign-in. Anything else goes to "/". */
export function safeNext(v: string | null): string {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

export function loginPage(): Response {
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0E1626"><title>Sign in · Uncover</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,300..600,0..100;1,9..144,300..600,0..100&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/app.css">
<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
</head><body>
<main class="app"><form class="screen center stagger" id="f" style="gap:22px" autocomplete="on">
<div class="breath-ring" style="width:120px;height:120px" aria-hidden="true"><div class="breath-orb" style="width:100px;height:100px"></div></div>
<h1>Welcome back, <em class="gold">Evan.</em></h1>
<input type="text" name="username" value="evan" autocomplete="username" hidden>
<label style="width:100%;display:flex;flex-direction:column;gap:8px;text-align:left">
<span class="kicker">Password</span>
<input id="pw" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required style="min-height:56px;border-radius:16px;border:1px solid var(--btn-line);background:var(--card-2);color:var(--ink);font:inherit;font-size:17px;padding:0 16px">
</label>
<label style="align-self:flex-start;display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer"><input id="show" type="checkbox" style="width:22px;height:22px"><span>Show password</span></label>
<p id="msg" class="error" role="alert"></p>
<button class="btn primary" style="width:100%" type="submit">Sign in</button>
<p class="muted small">You stay signed in on this phone for ${SESSION_DAYS} days.</p>
</form></main>
<script>
const t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t;
const f=document.getElementById("f"),pw=document.getElementById("pw"),msg=document.getElementById("msg");
pw.focus();
document.getElementById("show").addEventListener("change",(e)=>{pw.type=e.target.checked?"text":"password";pw.focus();});
f.addEventListener("submit",async(e)=>{e.preventDefault();msg.textContent="";
const r=await fetch("/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:pw.value})}).catch(()=>null);
if(r&&r.ok){const n=new URLSearchParams(location.search).get("next")||"/";location.replace(n.startsWith("/")&&!n.startsWith("//")&&!n.startsWith("/\\\\")?n:"/");return;}
const b=r?await r.json().catch(()=>({})):{};
msg.textContent=b.error==="locked"?"Too many tries. Wait 15 minutes, then try again.":b.error==="not_set"?"No password is set yet. Set APP_PASSWORD in Cloudflare first.":r?"That password is not right. Check capital letters and symbols. Tap Show password to see what you typed.":"No connection. Try again.";
pw.select();});
</script>
</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer" } });
}
