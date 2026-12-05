# Needs Evan: answers (2026-12-05)

Recorded in a local setup session. Evan answered each question in turn.

| # | Question | Answer |
|---|---|---|
| 1 | Where does the Alfredo Telegram bot code live, and where is its bot token stored? | A hosted Cloudflare Worker. Evan is not sure which Worker. No Worker in the account is named "alfredo" (172 Workers checked by name on 2026-12-05). The token is most likely a Workers Secret on that Worker. Next step: search Worker code for `api.telegram.org` to find it. |
| 2 | Cloudflare account and subdomain for the app | `uncover.cafecito-ai.com`, behind Cloudflare Access, single user. Same Cloudflare account as the existing cafecito-ai Workers. |
| 3 | Anthropic API key as a Workers Secret | Evan sets it himself with `wrangler secret put ANTHROPIC_API_KEY`. The key never goes in chat or in the repo. |
| 4 | Monthly cap for API spend (nightly build and app runtime) | $50 per month. The nightly job stops and reports at 80% ($40). |

## Other findings from the Cloudflare Worker list

These Workers exist and help Phase 1 item 6 (locate tools to absorb):

- `stillpoint`: Stillpoint calm toolkit.
- `decision-stack`: Decision Stack.
- `ideate-cafecito`: likely Idea Lab (ideate.cafecito-ai.com).
- `simple-six-tracker`: likely SIX personal OS.
- Alfredo candidates to check first: `kai`, `agent-bus`, `evan-hub-api`, `concierge`, `cf-alerts`.

## Project finder scan (task 2)

The cloud session could not reach Evan's Mac. To make `docs/local-projects.md`, run this on the Mac from the repo root:

    bash tools/finder/scan.sh

The script is read-only. It reads folder names, git remotes, dates and the presence of STATUS.md, CLAUDE.md and README.md. It lists Telegram setting names, never values.
