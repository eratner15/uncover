# CLAUDE.md: Uncover

Read `MASTER_PROMPT.md` fully before any work. It is the spec. `STATUS.md` is the current state.

## Rules
1. Build in the phase order in MASTER_PROMPT.md section 14. Finish a phase end to end before you start the next one.
2. Start every session: read STATUS.md, then RUNLOG.md (last 3 entries).
3. End every session: update STATUS.md (what works, what is next, "Needs Evan" questions) and append one entry to RUNLOG.md.
4. Branches: work on `nightly/<YYYY-MM-DD>` or a feature branch. Open a pull request. Never push to `main` directly.
5. Hosting: Cloudflare only (Workers, D1, R2, KV, Pages, Access, Cron Triggers). Never Netlify. Deploy only to preview environments from branches.
6. Secrets: Workers Secrets or local `.dev.vars` (git-ignored). Never commit a key or token.
7. User-facing copy: Simplified Technical English, American spelling, no em dashes.
8. Never weaken the safety rules in MASTER_PROMPT.md section 3, the crisis protocol or encryption.
9. The app never sends messages to other people. It drafts only.
10. The visual and flow reference is `prototype/` (design canvas files). Live prototype: https://claude.ai/artifact/XS3KDUTwRqSUrj1GfBuHok
11. Decision forks: write the question under "Needs Evan" in STATUS.md, then move to the next independent task.
