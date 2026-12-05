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
1. Where does the Alfredo Telegram bot code live, and where is its bot token stored?
2. Cloudflare account and the subdomain for the app (proposed: uncover.cafecito-ai.com behind Cloudflare Access).
3. Anthropic API key to set as a Workers Secret.
4. Monthly cap for API spend on Uncover (nightly build and app runtime).

## Migration plans
(Phase 1 fills this in.)
