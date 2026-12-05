# STATUS

Last updated: 2026-12-05 midday (cloud session: first steps done, M1 loop started)

**Read BUILD_LOOP.md next. It sets Milestone M1 "Usable today" and the loop rules. M1 overrides strict phase order for today.**

## Current milestone: M1 "Usable today" (BUILD_LOOP.md section 2)
In progress: M1 item 2, First Uncover (cloud session 2026-12-05). Built, QA-fixed (82 edge checks pass) and live at https://uncover.ratlinks.com. Open: /api/voice (needs R2 + Workers AI + ENCRYPTION_KEY).
In progress: M1 item 4, Home v1 (worker-home, dispatched from the claude.ai orchestrator chat).
In progress: M1 item 5, Evening review v1 (worker-evening, dispatched from the claude.ai orchestrator chat).
Live for Evan: https://uncover.ratlinks.com (preview Worker, Access "Evan only"). Feedback loop: BUILD_LOOP.md 3A. Every session starts with `npm run feedback`.

### M1 checklist
- [x] 0. First steps: discovery merged, Alfredo retired in code (migration 0004), preview deployed, Access app live, ANTHROPIC_API_KEY set on the preview.
- [x] 1. Access + PWA install on iPhone. worker-pwa, 2026-12-05. See "PWA install and evening ping" under Done. Needs Evan 6 to try it on the phone.
- [ ] 2. First Uncover with real data, saved to D1 (arrive, beliefs, sweep 37, cull, tournament, go deep, voice "Say more", resume anywhere).
- [ ] 3. Your Map v1 (constellation, active 7, one Opus synthesis with "I think").
- [x] 4a. Focus v1 (Evan, 2026-12-05: "too many things too many times"). Up to 3 focus threads (swap to add), focus session (one step, 15/25/50 min timer ring, park a thought to idea inbox, over-time guard at +15, Done/Moved/Stuck + next step), warn-only start outside the 3 or after 3+ threads today (Evan chose warn, not block), plain today count, no score. API `/api/focus*`, migration 0008, `web/src/focus.ts`. **worker-home: mount `focusCard(f, focusHost)` on Home v1** (it is on the current Home in `web/src/main.ts`). Check: `scripts/focus-check.mjs`.
- [ ] 4. Home v1 (one thing, top three, capture to idea inbox, I'm frozen, Breathe, Evening).
- [ ] 5. Evening review v1 (voice to rose/thorn/bud/win, confirm, skip, Wins Wall).
- [x] 6. Calm layer v1 (box, 4-7-8, sigh, coherent with the breathing circle; Stillpoint timings). worker-calm, 2026-12-05. See "Calm layer v1" under Done.
- [x] 7. Evening ping v1 (web push at a chosen time, one per day, opens evening with mic). worker-pwa, 2026-12-05. Sends only after Needs Evan 6 (VAPID keys) and a deploy.
- [ ] 8. Safety (crisis protocol in every coaching call, encrypted thought and mood fields, drafts only).
- [ ] 9. No streaks, points or badges.
- [ ] 10. Quality gates (tests, typecheck, Playwright 390 x 844 dark and light to docs/screens/, 60 s timed runs).

### Technical decisions (2026-12-05)
- The Worker serves the PWA from `web/` as static assets on the same origin. Access protects pages and API together. No separate Pages project.
- Front end: TypeScript modules bundled with esbuild, no UI framework. Pure logic (tournament, flow state, breath timing) lives in `src/shared/` with unit tests.
- Look: prototype tokens (navy #0E1626, sand #EDE3D1, amber #E2B25A, Fraunces + Inter).
- Breath timing uses phase seconds from Stillpoint and a monotonic clock (fixes Stillpoint's 5.5 s rounding bug).
- Front-end build: `npm run build:web` (esbuild) bundles each `web/src/pages/<name>.ts` to `web/public/js/<name>.js` (git-ignored). `wrangler.toml` `[build]` runs it before `wrangler dev` and deploy; `[assets]` serves `web/public`. Add a page by adding a file in `web/src/pages/`. `web/tsconfig.json` (DOM lib) is checked by `npm run typecheck`.
- Calm sessions: mood is a 1 to 5 scale (Very low, Low, Okay, Good, Very good), encrypted as the number string. Without `ENCRYPTION_KEY` the session is still logged with null mood (never plain text) and the API returns `mood_saved: false`. "I'm frozen" and evening wind-down log trigger `manual` (the schema has no `frozen` or `evening` trigger; not changed).
- Physiological sigh runs 13 cycles of 9 s = 117 s (section 9.1 "2 minutes").
- The deploy script pushes a secret only if its value has the real format (skips proxy placeholders).
- PWA (worker-pwa): `<link rel="manifest" ... crossorigin="use-credentials">` so the manifest fetch sends the Access cookie. Every app page carries the "PWA head" block (see `web/public/index.html`). Service worker `/sw.js` (plain JS, not bundled, root scope): network first for pages (4 s, then cache, then `/offline`), network first for scripts and styles, cache first for images and fonts, never caches `/api/*`. Bump `VERSION` in `sw.js` when the shell file list changes.
- Offline capture: app code calls `queuedPost(url, data)` from `web/src/pwa`. The request carries `x-uncover-queue: 1` and `x-idempotency-key`. If the network fails, Access wants a sign-in, or the server answers 5xx, the service worker keeps it in IndexedDB (`sw-outbox.js`) and answers 202 `{queued: true}`. It flushes in order on app open, on `online` and on Background Sync. Server routes that take queued writes should treat a repeated `x-idempotency-key` as a duplicate (answer 409 or the first result).
- Web push: no library. `src/push/webpush.ts` does VAPID (ES256) and aes128gcm on WebCrypto; it matches the RFC 8291 test vector. Only Apple, Google, Mozilla and Microsoft push hosts are allowed. VAPID keys are Worker secrets `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (set by `npm run vapid:secrets`); the client reads the public key from `GET /api/push/config`. Subject defaults to `https://uncover.cafecito-ai.com` (`VAPID_SUBJECT` overrides).
- Evening ping: cron `*/5 * * * *` (also on preview). Settings in `app_settings` (default 21:00, America/New_York, on). A ping goes out in the first run in the 45 minutes after the chosen time, with a 30 minute TTL. The day is claimed in `push_log` (unique per local date) before sending, so there is never a second ping that day: no retry, no follow-up after a skip. No ping if `evening_reviews` already has a row for that local date (done or skipped). Message style rotates by day; copy is tested against streak and loss words.
- Push tap opens `/evening?mic=1` (SPA fallback serves the app shell). If the app is open, the service worker calls `navigate()`, or posts `{type: "open", url}`; `web/src/pwa` turns that into a cancelable `uncover:open` window event, then `location.assign(url)` unless the router calls `preventDefault()`. The evening screen (item 5) should arm the mic when `mic=1` (iOS may still need one tap to start recording).
- Migration numbers collided (two 0005 files from parallel workers). Push tables are `0006_push.sql`. Parallel workers: check `ls migrations` after every pull.

## Needs Evan
1. **ENCRYPTION_KEY** (you chose to make and set it). In PowerShell, run:
   `$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)`
   Save the output in your password manager. Then in the Cloudflare dashboard: Workers & Pages > uncover-api-preview > Settings > Variables and Secrets > Add > Secret, name `ENCRYPTION_KEY`, paste, Deploy. Until then, encrypted saves (thought records, mood) are refused, not stored in plain text.
2. **Service token for automated preview checks** (you approved it, but the session's Cloudflare token cannot create service tokens: `auth.forbidden`). In the dashboard: Zero Trust > Access > Service credentials > Service Tokens > Create, name `uncover-build-loop`, duration 1 month. Then Access > Applications > Uncover > Policies > Add: action Service Auth, include Service Token `uncover-build-loop`. Until then, screenshots use the local dev server.
3. **Real GitHub token** for the repo sync (fine-grained, read-only Metadata + Contents on eratner15 and cafecito-ai), as the `GITHUB_TOKEN` secret on uncover-api-preview. The session token is a placeholder.
4. **Project finder scan.** On your PC, in WSL or Git Bash: `bash tools/finder/scan.sh /mnt/c/Users/<you>/Code` and commit `docs/local-projects.md`.
5. Approval to deploy production and merge build/loop into main, once M1 passes its quality gates.
6. **Evening push setup (once, about 3 minutes).** On your PC in the repo, on `build/loop` after the next preview deploy:
   1. `npx wrangler login` (if needed), then `npm run vapid:secrets` . This makes the VAPID key pair and stores both keys as secrets on `uncover-api-preview` only (the private key is never printed or saved). For production later: `npm run vapid:secrets -- --env production`.
   2. If the script cannot run, do it by hand: `node --experimental-strip-types -e "import('./src/push/webpush.ts').then(async m => { const k = await m.generateVapidKeys(); console.log(k.publicKey); console.error(k.privateKey) })"`, then `npx wrangler secret put VAPID_PUBLIC_KEY --env preview` and `npx wrangler secret put VAPID_PRIVATE_KEY --env preview`, pasting each value. Do not save the private key anywhere else.
   3. On the iPhone (iOS 16.4 or later): open the app URL in Safari, sign in through Access, tap Share, then Add to Home Screen. Open Uncover from the Home Screen, go to `/settings`, tap "Turn on notifications", allow, then "Send a test". Pick your evening time there (default 9:00 PM New York time).
   4. If the Home Screen icon shows a blank or letter icon instead of the amber circle, Access blocked the icon fetch. Fix: Zero Trust > Access > Applications > Add > Self-hosted, name `Uncover static`, domain the app host, paths `manifest.webmanifest`, `apple-touch-icon.png`, `icons/*`, policy action Bypass, include Everyone. These files hold no data.

## Done
- **M1 items 1 and 7. PWA install and evening ping (worker-pwa).** Manifest (standalone, portrait, navy #0E1626, maskable icon, shortcuts to the evening review and settings). Icons from `npm run icons` (`scripts/icons.ts`, no dependencies): navy ground and amber breathing circle at 32, 120, 152, 167, 180, 192, 512, plus `apple-touch-icon.png`, `icon.svg` and 10 iPhone launch images (added at run time by `web/src/pwa`). iOS standalone meta tags on every app page. Service worker `/sw.js` with offline shell, `/offline` page, offline capture queue (`sw-outbox.js`), push and notification tap. Migration `0006_push.sql`: `push_subscriptions`, `app_settings`, `push_log`. Routes: `GET /api/push/config`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/push/test` (5 a day), `GET` and `PUT /api/settings/evening`. Cron job `runEveningPush` (one ping per day at most, no nag). Settings screen `/settings` (evening time, on or off, time zone, turn on notifications, send a test) and an iOS install hint (bar on app pages, card in settings; "Not now" hides it for 30 days). Screenshots: `docs/screens/settings-*.png`, `docs/screens/home-ios-install-hint.png`. Not done: inline reply from the notification (M2), sound.
- **M1 item 6. Calm layer v1 (worker-calm).** `src/shared/breath.ts`: box (4-4-4-4, 8 cycles, 128 s), 4-7-8 (3 cycles, 57 s), physiological sigh (2 + 1 + 6, 13 cycles, 117 s), coherent (5.5 + 5.5, 27 cycles, 297 s); `stateAt(protocol, elapsedMs)` gives phase, countdown, cycle and an eased circle scale with no drift; aliases (`sigh`, `478`, `c478`, `phys-sigh`). `POST /api/calm/sessions` (mood before and after encrypted with AES-GCM) and `GET /api/calm/protocols` in `src/calm.ts`. UI in `web/src/calm/`: full-screen circle, phase cue, countdown, cycle counter, Done, Close, mood before (one tap starts) and after (or Skip), reduced motion (no movement, brightness only), screen wake lock, dark and light themes. Screens open it with `import { openProtocol } from "../calm"` then `await openProtocol("sigh", { trigger: "transition", autoStart: true })`, or by URL `/breathe?p=sigh&start=1&back=/`. Screenshots: `docs/screens/calm-*.png`. Not in v1: grounding 5-4-3-2-1, guided meditations, protocol cards, optional voice guide and chime (section 9.1, later).
- Master prompt v2.2, prototype, repo inventory first pass (planning session).
- **Phase 1 item 1. Scaffold.** TypeScript Worker (`src/`), `wrangler.toml` with a `preview` environment (separate D1, no cron), Pages placeholder (`web/public`), `.dev.vars.example`. Builds with `wrangler deploy --dry-run`. Runs under `wrangler dev`.
- **Item 2. D1 migrations.** `migrations/0001_init.sql`: every table in section 6, plus `repos` and `connector_health`. Thought records, mood fields and voice transcripts are ciphertext-only columns (`_enc`). Applied cleanly to local D1.
- **Item 3. `llm.ts`.** Model routing per section 5 (IDs and prices verified on platform.claude.com on 2026-12-05; effort via `output_config.effort`), prompt caching (one breakpoint after coach rules + job prompt + context pack), cost per call (incl. cache write/read, Haiku long-prompt tier, batch discount helper), `run_log` row for every call (ok, error, skipped_config, skipped_budget), and the 80% monthly budget stop.
- **Item 4. Seed.** 37 threads from the prototype cards (status `unknown`), 31 beliefs (stated, inferred from "think we know", and unknown gaps with interviewer priority), 7 tools, 10 onboarding chapters, 7 connectors. Generated by `npm run gen` from `src/seed/*.ts`. A test fails if the generated SQL drifts.
- **Item 5 (code).** GitHub repo sync (`src/repos.ts`): pages `/user/repos`, filters owners, upserts metadata and keeps thread matches, connector health flips to `failing` after 2 failures. Runs on the daily cron. Needs `GITHUB_TOKEN` (Needs Evan 6).
- **Also.** Cloudflare Access JWT guard (RS256, AUD, issuer, expiry; fails closed when not configured). AES-256-GCM field encryption helper. Belief confidence rules module. Coach system prompt in `prompts/coach_system.md` with every section 3 safety rule; added automatically to all coaching jobs.
- **Item 4 (repo matcher, second run).** `src/repoMatch.ts`, job `repo_match` on Haiku 5.5, low effort. Prompt in `prompts/repo_match.md` (generated into `src/generated/prompts.ts`). Runs on the daily cron right after the repo sync. Batches of 40, max 200 per run. The thread list is a cached prompt block. Output is validated: unknown repos, unknown slugs and any confidence other than `likely` / `guess` are dropped. It never replaces an existing match. Repos with no fit get a `new_thread_hint` for the Chapter 3 "found projects" cards. A repo is asked again only after a new push. Migration `0003_repo_match.sql` adds `match_reason`, `new_thread_hint`, `match_attempted_at`. New read-only route `GET /api/repos` (`?unmatched=1`). Skips cleanly with no API key and at the 80% budget stop. The input is a generic candidate, so the Phase 3 local project finder (section 7.4) can reuse it.
- **Preview deploy script (second run).** `npm run deploy:preview:full` (`scripts/deploy-preview.ts`). Takes no arguments, so it can only target `preview`. Exits 2 ("skipped") when credentials are missing, refuses on `main`, finds or creates D1 `uncover-preview`, writes a git-ignored `wrangler.preview.local.toml` with the real D1 id and Access vars, applies migrations, deploys, then pushes the secrets present in the environment.
- **Tests.** 69 passing (vitest), typecheck clean, generated files up to date, 3 migrations apply on local D1, `wrangler deploy --dry-run` OK.
- **Item 6. Discovery (third run).** Read the code of stillpoint, simple-six and nightly-orchestrator. Migration plans below are based on the code (exact breathing timings and circle implementation recorded for Phase 2). Alfredo retired by Evan. Tools seed updated (Alfredo retire, SIX and orchestrator separate, Alfredo connector removed). Budget cap set to $50.

## Next (Phase 1, remaining)
1. Item 6: read stillpoint, simple-six, nightly-orchestrator and replace the draft migration plans below with plans based on the code. Blocked on Needs Evan 5.
2. Locate Alfredo, Decision Stack and Idea Lab code. Blocked on Needs Evan 1 and 5.
3. Deploy the preview. Script is ready; blocked on Needs Evan 2 to 4 and 9.
4. Once a key exists: run the repo matcher on the live repo list and check its picks by hand (first real Haiku spend, under $0.01).
5. Then close Phase 1 and start Phase 2 (design system). Until then, nightly runs have no unblocked Phase 1 work left. Say if you want the runs to start Phase 2 before Phase 1 discovery closes (Needs Evan 5).

## Migration plans (from the code, 2026-12-05)

### Stillpoint (absorb into Phase 2 and Phase 5). Read: eratner15/stillpoint @ 6e5e28e
Live Worker `stillpoint` (routes stillpoint.cafecito-ai.com, swingthought(s).cafecito-ai.com). Plain JS, no build step, no tests except `scripts/smoke-test.mjs`. State is in localStorage only (`sp_log`, `sp_gratitude`, `sp_last_protocol`, `st:*` golf keys). No server data to import.

**Breathing protocols, exact timings** (`content/breath.json`; seconds):
| id | Phases | Cycles | Total |
|---|---|---|---|
| `box` | In 4, Hold 4, Out 4, Hold 4 | 30 | 480 s (golf player). The main page `index.html` `startBox()` runs 8 cycles = 128 s ("2 min"). |
| `478` | In 4, Hold 7, Out 8 | 3 | 57 s |
| `phys-sigh` | In 2, In again 1, Long out 6 | 8 | 72 s |
| `coherent` | In 5.5, Out 5.5 | 27 | 297 s |
| `pre-shot` (golf) | In 3, Hold 2, Out 3 | 1 | 8 s |
Section 9.1 targets: box 2 min (8 cycles), 4-7-8 1 min (3 cycles), sigh 2 min (13 cycles), coherent 5 min (27 cycles). Uncover keeps the phase data shape `{label, seconds}` + `cycles` and sets cycles from the target duration.

**Breathing circle, two implementations:**
1. `index.html` lines 121 to 127 and 460 to 512: a 180 px circle. CSS `transition: transform 4s ease-in-out, background 4s ease-in-out`. Classes `inhale` and `hold-in` = `scale(1.4)` + sage fill; `exhale` and `hold-out` = `scale(1)` + light sage. `setInterval(setPhase, 4000)` switches the class; a second 1 s interval shows the countdown. Works only for equal 4 s phases.
2. `stillpoint.css` lines 54 to 74 (`.st-breath-circle`): `width: min(68vw, 260px)`, 1 px gold ring `rgba(201,169,97,.42)`, halo `box-shadow: 0 0 0 18px rgba(201,169,97,.04)`, serif text, ambient loop `@keyframes stBreathe` 16 s: scale .96 at 0%, 1.06 at 25 to 50%, .96 at 88 to 100%. This is the look for Uncover's idle and loading state (it matches the navy and amber palette in section 8.1).
Reduced motion: `index.html` line 48 sets animation and transition to .01 ms and `transition: none` on the circle.

**Reuse in Phase 2:** build one `BreathCircle` component that takes `{phases, cycles}` and drives scale with the phase duration (CSS transition-duration = phase seconds, `scale(1.4)` on In, hold keeps scale, `scale(1)` on Out). Use the `.st-breath-circle` ring style and the 16 s ambient keyframes for idle. Use a monotonic clock (`performance.now()` + requestAnimationFrame), not `setInterval` countdowns.
**Do not port these bugs:** `stillpoint.js` `startBreathLoop()` decrements whole seconds, so 5.5 s coherent phases run 6 s (cycle = 12 s, not 11 s). `startBox()` hard-codes 4 s phases.

**Other protocols** (`index.html` lines 356 to 366): Body Scan Express (8 zones, tap each, 60 s), Decision Pause (Notice, Name, Choose), Gratitude Snapshot (3 fields), Sensory Reset 5-4-3-2-1 (See 5, Touch 4, Hear 3, Smell 2, Taste 1), Energy Audit (mind, body, heart, social, 5 levels), The Reframe (Situation, Thought, Reframe, Action), timer (1, 2, 3, 5 min), Just Sit (15 to 30 min). Meditations with timed cues (`content/meditations.json`: `{totalSec, cues:[{atSec, text}]}`): 3-min pre-round, 5-min settle, 90-s between holes. Reuse the cue format for the section 9.1 guided meditations (90 s reset, 3 min settle, 5 min wind-down) with new non-golf copy.
**Map to Uncover:** Sensory Reset = grounding 5-4-3-2-1. The Reframe = CBT thought record seed (Phase 9; Uncover adds distortion tags and intensity before and after, and encrypts it). Decision Pause and Energy Audit = calm protocol cards. Reflection log `{date, mood, text, protocol}` maps to `calm_sessions` (mood before and after).
**Drop:** `logStreak()` (`index.html` line 946) and the streak summary: section 1A forbids streaks. Golf flows (`golf*.{html,js,css}`, caddie AI routes in `worker.js`, swing thoughts, principles): keep separate in Stillpoint, not in Uncover. Completion messages that cheerlead ("Tension doesn't stand a chance"): rewrite in the Uncover voice. "5 Whys" is not in the code; build it new.
**Decision:** absorb protocols, circle and meditation cue format. Stillpoint itself stays live for golf (keep separate).

### SIX (keep separate; take the plumbing only). Read: eratner15/simple-six @ 8d95153
SIX is a workout app, not a personal OS (README.md line 3: "A premium, phone-first workout app"). MASTER_PROMPT.md section 4 describes it wrongly. Worker `simple-six-tracker` (six.cafecito-ai.com), D1 `simple-six-v2`, Durable Object `CastRoom`, cron every 15 min for push reminders, no auth.
**Data model** (`migrations/0001_schema.sql` to `0003_push.sql`): `workouts` (date, track, status, feel easy/right/hard/pain, pain_area), `sets`, `settings` (key/value), `metrics` (body_weight, club_speed, waist, pain_<area>), `push_subscriptions` (endpoint, p256dh, auth, active, last_status, last_sent_at).
**Against section 6:** SIX has none of the core tables (beliefs, threads, thread_events, idea_inbox, checkins, evening_reviews, transitions, thought_records, calm_sessions, experiments, playbook, run_log). Weak overlap only: workout `feel` vs `checkins`, `settings` profile vs `beliefs` (preference, stated). Uncover lacks `push_subscriptions` and needs it in Phase 4: copy that table shape.
**Reuse (port to TypeScript in Phase 4):** `src/worker/push.js` (web push on WebCrypto, no library, push host allowlist), `src/client/outbox.js` (offline write queue, fits "offline capture, sync later"), `public/sw.js` (network-first service worker, 4 s fallback, cache version per build), `src/client/remind.js` + `scheduled()` (reminder at a chosen local time), `src/client/charts.js` (dependency-free SVG line and column charts, for the Compounding Curve), and the 4-button one-tap level pattern in `src/client/views/pain.js` (for 60 s check-ins).
**Drop:** `streak()` (`src/client/state.js` line 64) and `consistency()` with "missed days" wording (line 80): section 1A forbids them. Personal records, all workout content, images, casting.
**Decision:** keep separate. No data import.

### Nightly orchestrator (reuse patterns; not usable as is for section 14A). Read: eratner15/nightly-orchestrator @ 7df54b2
Runs from Linux cron on Evan's Windows PC under WSL2 (`night-shift-log/2026-07-19-crontab-backup.txt`): 02:00 bundle (`scripts/run-nightly.sh`), 03:15 and 05:00 sessions A and B (`scripts/night-shift.sh`), 06:30 CRITIQUE. Headless `claude -p` with permissions skipped. Goal mode: `goals/tonight.conf` (`goal|repo|max passes|model|stop time|critic model`) drives `scripts/goal-night.sh` (worktree per goal, auth precheck, cold resumable passes, critic pass on a second model, stop on done, blocked or stop time). Budget: `scripts/budget-check.sh` fails closed at 1M tokens per day and 6M per week (tokens, not dollars).
**Gaps for section 14A:** no D1 read of `friction_metrics` or plateau signals; no monthly dollar cap with an 80% stop; the "never edit" list is prompt text only, with no diff check that protects Uncover's safety rules, crisis protocol and encryption; branch names `goal/*` and `night-shift/*`, not `nightly/<date>`; needs a PC that stays awake.
**Reuse for the section 14A job (after Phase 8):** the goal file format and `goals/_RULES.md`; the critic pass with minimum-score grading (`goals/_CRITIC.md`); the fail-closed ledger design of `budget-check.sh` with a monthly dollar cap at 80% (read `run_log` cost); "the critic runs the real script" rule; LEARNINGS. Add a script that rejects any diff that touches `prompts/coach_system.md`, crisis protocol code or `src/crypto.ts`.
**Decision:** do not run the 14A job on the orchestrator. Run it as a Claude Code scheduled task on this repo (like the nightly build), and port the patterns above.
Side finding: `scripts/send-catchup.sh` uses the glob `G[0-46-9]`, so goals G10 and G11 never appear in its summary.

### Alfredo (retired)
Evan, 2026-12-05: "Alfredo is unimportant. It drove the nightly recap. We do not need it anymore." No import, no Telegram front end. Pings use web push with inline reply (section 5). The `alfredo` connector is removed from the seed. Section 4 and the Phase 4 "Alfredo channel bridge" no longer apply.

### Decision Stack (location partly known)
A Cloudflare Worker named `decision-stack` exists (created 2026-02-23). No code repo found (the session has no repo list access). Plan stays: rebuild the 5 layers as a Phase 8 triage sub-flow.

### Idea Lab (location partly known)
Live at ideate.cafecito-ai.com, Worker `ideate-cafecito`. No code repo found. Plan stays: scoring step of the novelty gate (Phase 4 or later).

### Finishing system
Absorbed. Uncover is this system.
