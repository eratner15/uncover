# CLAUDE.md: Uncover

Read `BUILD_LOOP.md` first (milestones, loop rules, what is done), then `MASTER_PROMPT.md` (the full spec). `STATUS.md` is the current state.

## Rules
1. Build in the milestone order in BUILD_LOOP.md (M1 "Usable today" first, then M2 to M5, then self-improvement). Finish each milestone's quality gates before you start the next.
2. Start every session: read STATUS.md, then RUNLOG.md (last 3 entries).
3. End every session: update STATUS.md (what works, what is next, "Needs Evan" questions) and append one entry to RUNLOG.md.
4. Branches: all build sessions (daytime and nightly) work on `build/loop`. Claim an item in STATUS.md before you start it. Never push to `main` directly. Evan merges `build/loop` into `main`.
5. Hosting: Cloudflare only (Workers, D1, R2, KV, Pages, Access, Cron Triggers). Never Netlify. Deploy only to preview environments from branches.
6. Secrets: Workers Secrets or local `.dev.vars` (git-ignored). Never commit a key or token.
7. User-facing copy: Simplified Technical English, American spelling, no em dashes.
8. Never weaken the safety rules in MASTER_PROMPT.md section 3, the crisis protocol or encryption.
9. The app never sends messages to other people. It drafts only.
10. The visual and flow reference is `prototype/` (design canvas files). Ignore the Alfredo artboard: Alfredo is retired. Live prototype: https://claude.ai/artifact/XS3KDUTwRqSUrj1GfBuHok
11. Decision forks: write the question under "Needs Evan" in STATUS.md, then move to the next independent task.
