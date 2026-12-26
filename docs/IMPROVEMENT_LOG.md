# Improvement log

The feedback loop adds one entry per iteration (BUILD_LOOP.md section 3A). Each
entry names the problem (with the `app_feedback` note id when Evan sent it), the
change, and how it was tested. Evan's notes come first, then audit findings.

## Open audit findings

- Voice: `/api/voice` does not exist yet. "Say more" falls back to typing.
- Encryption: `ENCRYPTION_KEY` is not set on the preview, so calm mood is not stored.
- Push: VAPID keys are not set, so the evening ping does not send yet.

## Iteration 1 — First Uncover flow QA (2026-12-05)

**Problem.** A QA pass on the full flow (reload, pause, double taps, bad input,
keyboard, 320 px) found 9 bugs. The worst: a human double tap (120 ms) answered
the next card too, and Save stayed locked after a failed save, so typed text was lost.

**Change.**
- Server: an answer is accepted only for the current step and card (`isCurrent`
  in `src/onboarding.ts`). Malformed input gets 400 before that check. Rescue takes
  an explicit value. "Say more" on Decide is a note and keeps the decision open.
- Client: taps are ignored for 300 ms after a new screen. Save comes back after a
  failed save. Text panels have Back and Escape, and only one shows at a time.
  Focus moves to each new heading. Long names wrap at 320 px.

**Test.** `scripts/flow-check.mjs` (82 checks, all pass) and 4 new API tests in
`test/onboarding.test.ts`.

## Iteration 2 — Feedback loop and daily-use address (2026-12-05)

**Problem.** Evan needs to use the app every day and send notes from the screen
where something is wrong, and see when a note is fixed.

**Change.** `uncover.ratlinks.com` serves the preview Worker; Access ("Evan only")
covers it. A Feedback button on every screen saves a note with the screen and card
(`migrations/0007_app_feedback.sql`, `src/feedback.ts`, `web/src/feedback.ts`).
`npm run feedback` lists, plans and closes notes. Home shows each fix once.

**Test.** `test/feedback.test.ts` (save, refuse bad input, show a fix once).
Playwright: sheet opens, saves with `screen: beliefs` and the card id, closes,
no console errors, dark and light.

## Iteration 3 — Focus v1 (2026-12-05)

**Problem.** Evan: "I feel like I'm doing too many things too many times and I'm
losing focus." The spec had a focus timer and an idea inbox, but nothing limited
how many threads were open at once or showed how much he switched.

**Change.** Up to 3 focus threads (Evan chose 3); adding a 4th means taking one out.
A focus session holds one thread, one step and a timer; "Park a thought" sends a
new idea to the idea inbox for 3 days without leaving. Starting outside the 3, or
after 3 or more threads today, shows a warning with "Start anyway" (Evan chose
warn, not block). Home shows "Today: N threads." as a plain count, no score.

**Test.** `test/focus.test.ts` (5 tests: seed, cap, session, warn-only, bad input).
`scripts/focus-check.mjs` (10 checks in the browser, with a fake clock for the
over-time guard). Screens: `docs/screens/focus-*.png`.

## Iteration 4 — Password sign-in and Reset (2026-12-05)
- Feedback: "I tried to login but got a cloudflare login. I can put a basic password I set in place."
  - Fix: app password sign-in on uncover.ratlinks.com. Encryption stays on (safety rules), so the key is still needed for mood and loudness.
- Feedback: "I meant more as a way to pause and refresh during the day and break out of a spiral."
  - Fix: Reset, a 3-minute flow (stop, breathe, name it, put it down, body, what now). Focus v1 stays; Evan can ask to remove it.

## Iteration 5 — Save blocked on iPhone (2026-12-05)
- Feedback (screenshot): "When I try to steer the app it won't let me go to the next step." (beliefs, "What is true instead?")
- Cause: on iPhone Safari, the floating "add to Home Screen" bar sat on top of the Save button and took the tap. Nothing reached the server.
- Fix: the app column now reserves room under the bar, and the bar hides while a text field has focus. Regression check: `scripts/iphone-check.mjs` (emulated iPhone 13).

## Iteration 6 — Voice and safety (2026-12-05)
- "Tap to talk" showed on every text box but had no server route. Now `/api/voice` transcribes and returns the text to check before Save.
- Crisis words in First Uncover, Feedback or a parked thought now show care and 988, and nothing is saved.

## Iteration 7 — Mic failed in Go deep (2026-12-05)
- Feedback: "as we've gotten deeper to try to go through the businesses, the microphone isn't working."
- Cause: the deep step sends the label `onboarding:deep:<question>` (3 parts). `/api/voice` allowed 2 parts and answered 400, and the phone said "I could not hear that". The beliefs step (2 parts) worked: 3 transcripts in run_log, none from deep.
- Fix: the label rule allows up to 4 parts. A test now sends every label the screens use. Error copy now says what went wrong (no words heard, too long, session ended, or the status code).

## Iteration 8 — Daily use: morning launch and coach (2026-12-05)
- Evan: "we also want to develop this further for me on a daily basis" and "the adhd coach in a box with the api to guide me".
- Change: Morning launch (60 s, calendars, top three, first step, start focus) and Coach in a box (Sonnet with his whole context, one action per reply, encrypted history).
- Tests: test/ics.test.ts, test/morning.test.ts, test/coach.test.ts, scripts/morning-check.mjs, scripts/coach-check.mjs.

## Iteration 9 — Transition coach (2026-12-05)
- Change: leave-by times, "Wrap up" and "Walk out" pushes, one-line next step, "What slowed you?" afterwards. Switches can be added by hand until the calendars are linked.
- Tests: test/transition.test.ts, scripts/transition-check.mjs.

## Iteration 10 — Weekly review (2026-12-05)
- Change: a 5-minute review from Friday to Monday. Numbers only, no score. Decide on threads idle for 14 days. The coach reads the week and proposes one experiment.
- Tests: test/review.test.ts, scripts/review-check.mjs.

## Iteration 11 — Restart kits (2026-12-05)
- Change: "Restart a project" on Home. Each thread gets the next step and one command to copy, so a lost project starts again in one tap.
- Tests: test/restart.test.ts, scripts/restart-check.mjs.

## Iteration 12 — Uncover build path (2026-12-06)
- Change: Coach and Uncover are two spaces in one app. Uncover finds threads to merge and gives 3 paths with master prompts for Claude Code.
- Tests: test/build.test.ts, scripts/build-check.mjs, audits cover #uncover, #merge, #paths.

## Self-improvement run 2026-12-08 (first run, nightly)

**Signals.** Preview D1 `uncover-preview`, read through the Cloudflare connector, 2026-12-02 to 2026-12-08.
Daily-flow runs: 0 (0 morning check-ins, 0 evening reviews, 0 friction rows, 0 calm sessions, 0 switches; 1 focus
session and 1 captured idea in total). Plateau: too new. Open feedback: 0. Active push subscriptions: 0. The preview
D1 has migrations through 0027 only (the 2026-12-07 nightly work is not deployed yet).

**Changes.** None.

**Notes.**
- No phone is subscribed to push, so the evening ping cannot reach Evan. Setup, not code (Needs Evan 6).
- No daily-flow runs in 7 days. Not enough real use to change anything. The next run reads the signals again.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).

## Self-improvement run 2026-12-09 (nightly)

**Signals.** Preview D1 `uncover-preview`, read through the Cloudflare connector, 2026-12-03 to 2026-12-09.
Daily-flow runs: 0 (0 morning check-ins, 0 evening reviews, 0 friction rows in 14 days, 0 calm sessions, 0 switches;
1 focus session). Plateau: too new. Open feedback: 0. Active push subscriptions: 0. Evening ping setting: on. The
preview D1 is still at migration 0027 (the 2026-12-07 and 2026-12-08 work is not deployed).

**Changes.** None (planner: not enough real use).

**Notes.**
- Same as 2026-12-08: no phone is subscribed to push, so the evening ping cannot reach Evan (Needs Evan H).
- Found and fixed a test time bomb (not a product change): `test/rituals.test.ts` failed from 2026-12-09 on. The
  "Is this still serving you?" check stored its time from the database clock, not the `now` the code was given.
  The check now stores `now`. New `npm run test:clock` runs the tests with the clock 20, 45 and 120 days ahead
  (libfaketime) to find more of these; it found no others.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).

## Self-improvement run 2026-12-10 (nightly)

**Signals.** Preview D1 `uncover-preview`, read through the Cloudflare connector, 2026-12-04 to 2026-12-10.
Daily-flow runs: 0 (0 morning check-ins, 0 evening reviews, 0 friction rows in 14 days, 0 calm sessions, 0 switches).
Open feedback: 0. Active push subscriptions: 0. Evening ping setting: on. The preview D1 is at migration 0037
(M6 deployed; M7 migration 0038 is not deployed yet).

**Changes.** None (planner: fewer than 5 daily-flow runs in 7 days).

**Notes.**
- Third run in a row with no real use. The build continues with M7 (Calm layer v2); there is nothing to tune yet.
- Same as before: no phone is subscribed to push, so the evening ping cannot reach Evan (Needs Evan H).

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).

## Self-improvement run 2026-12-11 (nightly)

**Signals.** Preview D1 `uncover-preview`, read through the Cloudflare connector, 2026-12-05 to 2026-12-11.
Daily-flow runs: 0 (0 friction rows in 14 days, 0 calm sessions, 0 switches, 0 coach messages in 7 days; 1 idea in the
inbox, 0 wins). Open feedback: 0. Active push subscriptions: 0. Evening ping setting: on. The preview D1 is at
migration 0042 (everything through M10 is deployed).

**Changes.** None (`npm run improve -- --signals`: fewer than 5 daily-flow runs in 7 days).

**Notes.**
- Fifth run with no real use. The evening ping still cannot reach Evan: no phone is subscribed (Needs Evan H).
- `npm run test:clock` (+20, +45, +120 days): 773/773 each time. No time bombs.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).

## Self-improvement run 2026-12-12 (nightly)

**Signals.** Preview D1 `uncover-preview`, read through the Cloudflare connector, 2026-12-06 to 2026-12-12.
Daily-flow runs: 0 (0 friction rows in 14 days, 0 calm sessions, 0 transitions, 0 coach messages, 0 evening reviews;
1 idea in the inbox, 0 wins). Open feedback: 0. Active push subscriptions: 0. Evening ping setting: on. The preview D1
is at migration 0042. Daily cron jobs on 2026-12-11 ran (stall detection ok; repo, GitHub and Notion jobs skip for
lack of tokens, as expected).

**Changes.** None (`npm run improve -- --signals`: no daily-flow runs in 7 days).

**Notes.**
- Sixth run with no real use. The evening ping still cannot reach Evan: no phone is subscribed (Needs Evan H).
- `npm run test:clock` (+20, +45, +120 days): 791/791 each time. No time bombs.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only (guard: `npm run guard`).

## Design review 2026-12-12

The read-only planner used the December 12 snapshot above. The live feedback and signal commands lacked preview access here. The planner still recommends no automatic change. The separate design handoff asks for one test of the first action. [E19](experiments.md#e19-start-with-two-minutes) is pending deployment. Its only metric is distinct local days with a confirmed Home start. No new analytics or personal text is needed. Keep the other proposals on hold.

## Nightly 2026-12-13

**Signals (preview D1, read through the Cloudflare connector).** Open feedback: 0. Friction rows in 14 days: 0. Calm sessions, transitions and coach messages in 7 days: 0. Active push subscriptions: 0. Cron: the 2026-12-12 daily jobs ran (stall detection ok; repo, GitHub and Notion skip without tokens). No errors in `run_log` in 3 days.

**Changes.** None. There is no use to act on. E19 is not deployed, so it has no data yet.

**Notes.**
- Seventh run with no real use. The evening ping still cannot reach Evan (Needs Evan H).
- `npm run test:clock` (+20, +45, +120 days): 791/791. No time bombs.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only.

## Nightly 2026-12-14

**Signals (preview D1, read through the Cloudflare connector).** Open feedback: 0 (0 notes in all). Friction rows in 14 days: 0. Calm sessions, transitions and coach messages in 7 days: 0. Active push subscriptions: 0. Cron: the 2026-12-13 daily jobs ran (stall detection ok; repo, GitHub and Notion skip without tokens). No errors in `run_log` in 2 days.

**Changes.** None. There is no use to act on. E19 is not deployed, so it has no data yet.

**Notes.**
- Eighth run with no real use. The evening ping still cannot reach Evan (Needs Evan H).
- Vitest 791/791, typecheck, check:gen and design lint clean.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only.

## Nightly 2026-12-15

**Signals (preview D1, read through the Cloudflare connector).** Open feedback: 0. Friction rows in 14 days: 0. Calm sessions, transitions and coach messages in 7 days: 0. Active push subscriptions: 0. Cron: the 2026-12-14 daily jobs ran (stall detection ok; repo, GitHub and Notion skip without tokens). No errors in `run_log` in 3 days.

**Changes.** None. There is no use to act on. E19 is not deployed, so it has no data yet.

**Notes.**
- Ninth run with no real use. The evening ping still cannot reach Evan (Needs Evan H).
- Vitest 791/791, typecheck, check:gen and design lint clean.

**Never changed.** Safety rules, crisis protocol, encryption, no streaks, drafts only.
