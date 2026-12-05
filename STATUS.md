# STATUS

Last updated: 2026-12-05 (repo created from claude.ai planning session)

## Current phase
Phase 1: Foundation and discovery. Not started.

## Done
- Master prompt v2.2 (MASTER_PROMPT.md).
- Clickable prototype of First Uncover (onboarding), home, frozen, breathe and evening review (prototype/).
- Repo inventory first pass (docs/repo-inventory.md).

## Next (Phase 1)
1. Scaffold Cloudflare Workers + D1 + Pages monorepo (TypeScript). Wrangler config with preview environment.
2. D1 migrations for all tables in MASTER_PROMPT.md section 6.
3. `llm.ts` with model routing, prompt caching and cost logging to `run_log`.
4. Seed the 37 threads and the beliefs from MASTER_PROMPT.md sections 2 and 12.
5. Refresh repo inventory from the GitHub API into a `repos` table.
6. Read and summarize the tools to absorb: eratner15/stillpoint, eratner15/simple-six, eratner15/nightly-orchestrator, Alfredo (Telegram bot, location unknown). Write a migration plan for each below.

## Needs Evan
Answers from 2026-12-05 are in docs/needs-evan-answers.md. Summary:
1. Alfredo: a Cloudflare Worker, name unknown. Token is likely a Workers Secret. Still open: find the Worker (search Worker code for `api.telegram.org`).
2. Subdomain: uncover.cafecito-ai.com behind Cloudflare Access. Answered.
3. Anthropic API key: Evan sets it with `wrangler secret put ANTHROPIC_API_KEY`. Answered.
4. API spend cap: $50 per month. Stop and report at $40. Answered.
5. Run `bash tools/finder/scan.sh` on the Mac to produce docs/local-projects.md. Open.

## Migration plans
(Phase 1 fills this in.)
