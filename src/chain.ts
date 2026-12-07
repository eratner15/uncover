// Chain analysis API (M4 item 3).
//   POST /api/chain        { text }  -> a draft { links, cut, rule }. Saves nothing.
//   POST /api/chain/save   { links, cut, rule, add_rule, from } -> the chain, stored only encrypted; the rule to the playbook if he says so
// Sonnet (job chain_analysis, coach rules first) drafts when it can; without a model he fills the links by hand.
// Crisis words stop before any model call (here and on the phone). The app never sends anything to anyone.
import type { Env } from "./env";
import { BudgetExceededError, callClaude, ConfigError } from "./llm";
import { CRISIS_MESSAGE, logCrisis, suggestsCrisis } from "./crisis";
import { encryptField, importKey } from "./crypto";
import { addRule } from "./playbook";
import { CHAIN_JOB, CHAIN_LINKS, CHAIN_TEXT_MAX, chainText, cleanChainRule, cleanLink, emptyLinks, isLinkKey, parseChainReply, plainChain, type ChainDraft } from "./shared/chain";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function handleChain(request: Request, env: Env, url: URL, deps: { now?: () => Date; fetchImpl?: typeof fetch } = {}): Promise<Response | null> {
  const m = /^\/api\/chain(\/save)?\/?$/.exec(url.pathname);
  if (!m) return null;
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request", reason: "body must be a JSON object" }, 400);
  const now = (deps.now ?? (() => new Date()))();

  if (!m[1]) {
    const text = typeof body.text === "string" ? body.text.slice(0, CHAIN_TEXT_MAX).trim() : "";
    if (!text) return json({ error: "bad_request", reason: "say what happened first" }, 400);
    if (suggestsCrisis(text)) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
    let draft: ChainDraft | null = null;
    let notice: string | null = null;
    try {
      const r = await callClaude(env, { job: "chain_analysis", system: CHAIN_JOB, messages: [{ role: "user", content: `What happened, in his words:\n${text}` }], fetchImpl: deps.fetchImpl, now: deps.now });
      const parsed = parseChainReply(r.text);
      if (parsed === "crisis") { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
      if (parsed) draft = parsed; else notice = "I could not read that well. Fill in the links yourself. One line each is enough.";
    } catch (e) {
      notice = e instanceof ConfigError ? null
        : e instanceof BudgetExceededError ? "This month's API budget is used up. Fill in the links yourself."
        : "The coach did not answer. Fill in the links yourself.";
    }
    const source = draft ? "coach" : "plain";
    return json({ draft: draft ?? plainChain(text), source, notice });
  }

  const raw = (body.links && typeof body.links === "object" ? body.links : {}) as Record<string, unknown>;
  const links = emptyLinks();
  for (const l of CHAIN_LINKS) links[l.key] = cleanLink(raw[l.key]);
  if (!Object.values(links).some(Boolean)) return json({ error: "bad_request", reason: "fill in at least one link" }, 400);
  const cut = isLinkKey(body.cut) ? body.cut : "body";
  const rule = cleanChainRule(body.rule, cut);
  if (suggestsCrisis(chainText({ links, rule }))) { await logCrisis(env); return json({ crisis: CRISIS_MESSAGE }); }
  const from = typeof body.from === "string" && /^[a-z0-9_-]{1,30}$/.test(body.from) ? body.from : "home";

  let ruleId: number | null = null;
  if (body.add_rule === true) ruleId = await addRule(env, { rule, category: "Anger" }, now);
  if (!env.ENCRYPTION_KEY) return json({ ok: true, saved: false, rule_id: ruleId });
  const enc = await encryptField(await importKey(env.ENCRYPTION_KEY), JSON.stringify({ links, cut, rule }));
  await env.DB.prepare(`INSERT INTO chain_analyses (chain_enc, rule_id, from_screen, created_at) VALUES (?, ?, ?, ?)`).bind(enc, ruleId, from, now.toISOString()).run();
  return json({ ok: true, saved: true, rule_id: ruleId });
}
