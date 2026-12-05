# BUILD_LOOP.md: from Phase 1 to a working product, then self-improvement

This file is the master prompt for every build session on Uncover: Evan's daytime Claude Code loop and the nightly scheduled session. Read it after CLAUDE.md and before MASTER_PROMPT.md. MASTER_PROMPT.md is still the full spec. This file sets the order, the definition of done and the loop rules.

---

## 1. Where we are (2026-12-05 morning)

- **Branch `build/loop`** is the working branch. It merges:
  - `nightly/2026-12-05` (PR #1): Phase 1 code. Worker + D1 + Pages scaffold, full schema with encrypted columns, `llm.ts` (routing, caching, cost log, budget stop), seed (37 threads, 31 beliefs, 7 tools), GitHub repo sync, Haiku repo matcher, Access JWT guard, AES-GCM helper, coach prompt with all safety rules, preview deploy script. 69 tests pass.
  - `local/setup`: Evan's answers (docs/needs-evan-answers.md) and the read-only project finder (`tools/finder/scan.sh`).
- **Prototype** (`prototype/`, live at https://claude.ai/artifact/XS3KDUTwRqSUrj1GfBuHok) is the reference for First Uncover, home, I'm frozen, breathe, and evening review. Match its flow, copy and look.
- **Nothing is deployed yet.** The cloud nightly runs have no Cloudflare credentials.

### Answers already given (do not ask again)
| Topic | Answer |
|---|---|
| App domain | `uncover.cafecito-ai.com` behind Cloudflare Access, single user, same Cloudflare account as the cafecito-ai Workers |
| Anthropic key | Evan sets it with `wrangler secret put ANTHROPIC_API_KEY`. Never in chat or repo |
| API cap | $50 per month. Stop and report at $40. (`wrangler.toml` updated) |
| "Self" items (Stillpoint, Decision Stack, finishing system, SIX) | Keep them in `tools_registry`, not as threads |
| Alfredo (Telegram bot) | Not needed. It only drove the old nightly recap. Do not search for it, absorb it or migrate it. Mark it `retire` in `tools_registry` |
| Channels | **Everything lives in the app.** No Telegram, no SMS, no chat bots. The only outside touch is a web push notification that opens the app |
| Idea Lab interface | Copy its scoring rubric into Uncover unless the `ideate-cafecito` Worker exposes a clean HTTP API. Decide after reading its code |

### Tool locations found
| Tool | Cloudflare Worker | Repo |
|---|---|---|
| Stillpoint | `stillpoint` | eratner15/stillpoint |
| Decision Stack | `decision-stack` | unknown (read the Worker code) |
| Idea Lab | `ideate-cafecito` | unknown (read the Worker code) |
| SIX personal OS | `simple-six-tracker` | eratner15/simple-six |
| Overnight automation | `nightline`, `schedule-recall` | eratner15/nightly-orchestrator |

On Evan's PC, read Worker code with `npx wrangler` (download the deployment) or the Cloudflare dashboard. Read only. Never redeploy or change those Workers.

---

## 2. Definition of done: Milestone M1 "Usable today"

M1 is a thin, real, end-to-end product Evan can use on his phone today. M1 replaces strict phase order for today: build the smallest working slice of Phases 2 to 5 first, then return to full phase depth in M2 and later.

M1 is done when all of these are true on `https://uncover.cafecito-ai.com` (or its preview URL until Evan approves production):

1. **Access.** Cloudflare Access protects the app. Only Evan can open it. The PWA installs to his iPhone home screen.
2. **First Uncover works with real data** and saves every answer to D1:
   - Arrive (breathing circle), What we know (belief cards with Yes / Not quite / No).
   - Sweep all 37 threads with description, "Last I heard" and last-noted date.
   - Let go (cull dead threads, tap to rescue).
   - Head to head tournament (Swiss rounds, capped near 2 x N matches, pause any time).
   - Go deep in rank order: decide, next step, why, goal, blockers, where it lives, anything else. Stop offer after number 7.
   - "Say more" records real voice: MediaRecorder to R2, Workers AI Whisper transcript, Haiku parse. Text fallback always works.
   - Progress saves after every answer. Evan can leave and resume on any screen.
3. **Your Map v1.** Constellation (status colors, sizes, closed threads faded), ranked active 7, and one Opus synthesis: top 3 patterns, 3 costliest stalls, first experiment. Every inferred line says "I think".
4. **Home screen v1.** Today's one thing, top three (tap to complete), "Tell me anything" capture to the idea inbox, I'm frozen flow (one question, 2-minute first step, timer), Breathe, Evening.
5. **Evening review v1.** One voice note parsed into rose, thorn, bud, biggest win. Confirm or fix one field. One-tap skip. Win goes to the Wins Wall. "Done. Go live your night."
6. **Calm layer v1.** Box, 4-7-8, physiological sigh, coherent breathing, with the breathing circle. Port timings and copy from the Stillpoint Worker or repo.
7. **Evening ping v1.** Web push from the installed PWA (iOS 16.4+ supports push for home-screen apps) at Evan's chosen time. Tapping it opens the evening review with the mic ready. One ping per day maximum. No follow-up nag after a skip.
8. **Safety.** Crisis protocol live in every coaching call. Thought records and mood fields encrypted. No message ever goes to anyone except Evan.
9. **No streaks, points or badges anywhere.** Outcome counts only (section 1A of MASTER_PROMPT.md).
10. **Quality gates.** All tests pass. Typecheck clean. Playwright smoke test of every M1 screen at 390 x 844 in dark and light themes, with screenshots saved to `docs/screens/`. Morning and evening flows complete in 60 seconds or less in a timed run.

### Later milestones (follow MASTER_PROMPT.md phases)
- **M2 Daily life:** morning launch with calendar pre-fill, transition coach with leave-by math and alarms, travel day mode, push notifications with inline reply, project finder results and restart kits in the app.
- **M3 Threads and context:** GitHub, STATUS.md, mail metadata, Notion ingest, stall detection, weekly review (Opus) with Decision Stack triage, playbook, coach notebook, friction review.
- **M4 CBT tools:** thought records, RSD reframe, behavioral activation trigger, crisis protocol test suite.
- **M5 Compounding:** monthly retro, Compounding Curve, plateau detector, clinician summary export.
- **Then self-improvement mode** (section 6).

---

## 3. The loop

Repeat until M1 is done, then continue with M2, M3 and later:

1. **Orient.** Read STATUS.md and the last 3 RUNLOG.md entries. Pull the latest `build/loop`.
1b. **Read Evan's feedback.** Run `npm run feedback`. Open notes from the in-app Feedback button outrank checklist items: bugs first, then confusing, then ideas. Mark the one you take with `npm run feedback -- plan <id>`. When it is fixed and deployed, run `npm run feedback -- fix <id> "<one plain sentence for Evan>" <commit>`; Home shows that sentence to him once. Add an entry to `docs/IMPROVEMENT_LOG.md`. See section 3A.
2. **Claim.** Pick the next unchecked item in the current milestone checklist in STATUS.md. Write "In progress: <item> (<session>)" in STATUS.md and commit, so the nightly and daytime sessions do not collide.
3. **Build** the item end to end: schema, API, UI, prompts, tests. Use subagents for independent parallel work when it saves time.
4. **Test.** Unit tests, typecheck, generated-file check, migrations on local D1.
5. **Deploy preview** with `npm run deploy:preview:full` when credentials are present.
6. **Look at it.** Playwright on the preview (or `wrangler dev`) at 390 x 844. Save screenshots to `docs/screens/`. Compare with the prototype. Fix gaps in flow, copy and look before moving on.
7. **Commit and push** to `build/loop` with a clear message. Keep the pull request from `build/loop` to `main` open and current.
8. **Record.** Tick the item in STATUS.md. Append a short RUNLOG.md entry every few items and at session end.
9. **Next item.** Go back to step 1. Do not stop to report after each item.

### 3A. Feedback loop (Evan uses the live app, we improve as we go)

The app runs at https://uncover.ratlinks.com (preview Worker, behind Access, "Evan only").

1. **Capture.** Every screen has a Feedback button: Bug, Confusing, Idea or Love it, with text or voice. The note saves to `app_feedback` with the screen, the card or thread on it, the theme and the viewport.
2. **Triage.** Each build session (daytime or nightly) starts with `npm run feedback`. One note can become one fix; a large idea becomes a checklist item in STATUS.md with the note id.
3. **Fix and test.** Reproduce at the saved screen and card. Fix it. Add a test or a `scripts/flow-check.mjs` check when the bug can come back.
4. **Ship.** Deploy the preview. Then mark the note fixed with one plain sentence. Home shows "Fixed since last time" once, so Evan sees the loop close.
5. **Log.** One `docs/IMPROVEMENT_LOG.md` entry per iteration: problem (with the note id), change, test. Same format as Simple Six.
6. **Won't fix.** If a note conflicts with a safety rule or the product direction, close it with `wontfix` and one plain sentence why. Never delete a note.

### Stop only when
- The milestone is done. Then post a short summary and start the next milestone.
- Every remaining item is blocked on Evan. Then list the blockers under "Needs Evan" with the exact command or click Evan must do.
- The API budget reaches $40 for the month.
- A safety rule would need to change. Never change it. Ask.

### Ask Evan only for these
1. Secrets he must type himself: `ANTHROPIC_API_KEY` and `ENCRYPTION_KEY` (or let the session generate the encryption key and store it only as a Worker secret). Web push VAPID keys: the session generates them and stores them as Worker secrets.
2. The Cloudflare Access application for `uncover.cafecito-ai.com` (team domain and AUD), if the session cannot create it with his wrangler login.
3. Approval to deploy production and to merge `build/loop` into `main`. Ask once, when M1 passes its quality gates.
4. Real decision forks about his life or product direction. Everything technical: decide, record the decision in STATUS.md, keep going.

---

## 4. Daytime loop vs nightly loop

- **Daytime (Evan's Windows PC, Claude Code, or a cloud session with his Cloudflare token):** has his `wrangler` login, his PC folders (WSL2) and his GitHub login. It does the work the cloud cannot: preview and production deploys, reading the other Workers' code, running `tools/finder/scan.sh` to write `docs/local-projects.md`, and setting secrets with Evan.
- **Nightly (cloud scheduled session, 1:13 AM ET):** builds on `build/loop`, picks unclaimed items, never deploys production, never changes secrets.
- **Shared rules:** one branch (`build/loop`), the "In progress" claim line in STATUS.md, and RUNLOG.md entries from both.

---

## 5. First steps for the daytime session today

1. `git fetch && git checkout build/loop`. `npm ci`. Run the tests.
2. Ask Evan to run `npx wrangler login` if needed, then `npx wrangler secret put ANTHROPIC_API_KEY --env preview`.
3. Create or confirm the Cloudflare Access app for `uncover.cafecito-ai.com` and its preview host. Put the team domain and AUD in the git-ignored local config.
4. Run `npm run deploy:preview:full`. Open the preview. Confirm `/health` and `/api/threads` (37).
5. Read the `stillpoint`, `decision-stack`, `ideate-cafecito` and `simple-six-tracker` Workers (section 1). Write the migration plans in STATUS.md.
6. Run `bash tools/finder/scan.sh` and commit `docs/local-projects.md`.
7. Retire Alfredo in code: set its `decision` to `retire` in `src/seed/tools.ts`, remove the `alfredo` connector in `src/seed/static.ts`, run `npm run gen`, add a migration that updates the existing rows, and keep the tests green.
8. Write the M1 checklist into STATUS.md from section 2. Then start the loop at M1 item 2 (First Uncover), because it is the core of the product.

---

## 6. Self-improvement mode (after M5, or earlier for small fixes)

Self-improvement uses Evan's real usage, not guesses.

1. **Signals.** `friction_metrics` (time to complete, skip rate), plateau signals (benefit flat while use is steady), calm session mood deltas, transition delays, threads closed, and Evan's comments on the prototype or app.
2. **Nightly improvement job.** After the build work, read the signals for the last 7 days. Pick at most 2 changes. Each change must cut friction or raise a real outcome. Examples: shorten a prompt, cut a screen, reorder the evening questions, change a default time.
3. **Ship as a pull request** with the evidence, the change and the metric to watch. Never ship it straight to production.
4. **Measure.** Record the change in `experiments`. After 2 weeks, keep, adjust or revert it, and write the verdict in the playbook.
5. **Never change** the safety rules, the crisis protocol, encryption, the no-streaks rule or the "drafts only" rule.
6. **Monthly.** Write `docs/retro-<month>.md`: what compounds, what plateaued, what to remove. Removing a feature counts as progress.
