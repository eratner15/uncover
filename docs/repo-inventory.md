# Repo inventory (seed for restart kits)

Snapshot: 2026-12-05. Evan has access to about 190 GitHub repos across `eratner15`, `cafecito-ai` and two shared orgs. Phase 1 must refresh this list from the GitHub API and store it in the `repos` table.

## Thread to repo map (first pass, confirm in First Uncover)

| Thread | Likely repos | Confidence |
|---|---|---|
| LCS research outputs | eratner15/levincap-research, eratner15/levincap, eratner15/stock-pitch-web, eratner15/stock-pitch | likely |
| Levy | eratner15/levy | high |
| LCS operations automation | cafecito-ai/lcs-portfolio-intel, eratner15/portfolio-letters, eratner15/marketing-rule-guard, eratner15/danny-billing | likely |
| FraudShield | eratner15/fraudshield-product, eratner15/fraudshield-aml, cafecito-ai/fraudshield-aml, eratner15/fraudshield-demo-worker | high (4 repos: consolidate) |
| Aria | cafecito-ai/aria | high |
| INTERCEPTOR | eratner15/interceptor | high |
| Eviction platform | eratner15/eviction-platform, eratner15/lavin-eviction | high |
| Foundry AI Law | eratner15/legal-platform | guess |
| Hyperlocal hats | eratner15/hyperlocal | high |
| Mahj Society | eratner15/mahj-society, eratner15/mahj-society-api, eratner15/mahj-table, eratner15/mahyami | likely |
| Ratlinks | eratner15/ratlinks | high |
| KDP ads / GameMaster | eratner15/gamemaster-revisions, eratner15/gamemaster-build | likely |
| Nostalogic | eratner15/nostalogic | high |
| BetWaggle | eratner15/betwaggle, eratner15/golf, eratner15/turnberry-pro-shop | likely |
| Physics course | eratner15/physics-course (eratner15/physics is archived) | high |
| Reachy robot | eratner15/reachy-sidekick | high |
| Ryan's arcade | eratner15/ryans-arcade, eratner15/ryans-games | high |
| Family TV block | cafecito-ai/vhs | guess |
| Cafecito site / skills | cafecito-ai/cafecito-ai, eratner15/cafecito-skills, eratner15/future-cafecito | likely |
| SIX personal OS (absorb) | eratner15/simple-six | likely |
| Stillpoint (absorb) | eratner15/stillpoint (eratner15/stillpoint-site is archived) | high |
| Taste Matrix (related tool) | eratner15/taste-matrix | high |
| Overnight automation (reuse) | eratner15/nightly-orchestrator, eratner15/codex-night, eratner15/nightline | likely |

Not matched yet: Idea Lab, Goler Media OS, The Desk, Stock & Theme Digest, HCM combination, Zenith, Ode pitch, Cintas assets, Physical AI, Miami SMB websites, Local retail, Golf club tracker, New venture search, Erdős 359, Anthropic Fellows, Alfredo. Some may live only in claude.ai chats or local folders. The project finder (master prompt section 7.4) resolves these.

## Sprawl signals for First Uncover

- Duplicate clusters: tariff-engineer (5 repos with spelling variants), plumbline (3), fraudshield (4), inunison-fit (2), stillpoint (2), physics (2).
- About 40 repos had a burst of pushes on 2026-08-10 and 2026-10-09, which looks like bulk housekeeping, not active work.
- Many one-off client and demo repos. First Uncover should offer a "repo cleanup" pass: archive, merge or keep, in batches, with Evan's approval for each batch. Never delete a repo. Archive only, and only with approval.
