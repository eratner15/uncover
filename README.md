# Uncover

Evan's personal super app for ADHD, CBT-informed and success coaching.

- Spec: MASTER_PROMPT.md
- Rules for Claude Code: CLAUDE.md
- State: STATUS.md
- Prototype: prototype/ and https://claude.ai/artifact/XS3KDUTwRqSUrj1GfBuHok

## Develop

Requires Node 22.5+ (tests use the built-in `node:sqlite` as a D1 stand-in).

```sh
npm install
npm test                 # vitest: schema, seed, llm routing/cost/budget, Access, crypto, repo sync, routes
npm run typecheck
npm run gen              # regenerate migrations/0002_seed.sql and src/generated/prompts.ts from sources
npm run db:migrate:local # apply migrations to local D1
npm run dev              # wrangler dev on :8787 (ENVIRONMENT=local skips Access)
```

Secrets go in `.dev.vars` (see `.dev.vars.example`) or `wrangler secret put`. Never commit them.

### Layout

| Path | What |
|---|---|
| `src/index.ts` | API Worker: `/health`, read-only `/api/*`, daily cron (repo sync) |
| `src/llm.ts` | One door to Claude: routing, prompt caching, cost logging, 80% budget stop |
| `src/config/models.ts` | Model IDs, effort levels and prices (the only place they live) |
| `src/access.ts` | Cloudflare Access JWT check. Fails closed outside local dev |
| `src/crypto.ts` | AES-256-GCM field encryption for `_enc` columns |
| `src/beliefs.ts` | Belief confidence rules (section 6.1) |
| `src/repos.ts` | GitHub repo inventory sync into `repos` |
| `src/seed/` | Seed threads (37), beliefs, tools, repo map. Source for `0002_seed.sql` |
| `prompts/coach_system.md` | Coach system prompt with all section 3 safety rules |
| `migrations/` | D1 schema and seed |
| `web/public/` | Pages placeholder. The PWA starts in Phase 2 |

### Deploy (preview only)

1. `wrangler d1 create uncover-preview` and paste the id into `wrangler.toml` under `env.preview`.
2. `npm run db:migrate:preview`
3. Set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` for the preview, and secrets with `wrangler secret put <NAME> --env preview`.
4. `npm run deploy:preview`

Production deploys are manual, by Evan. Never Netlify.
