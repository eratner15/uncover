# Experiments (autoresearch loop)

One entry per change: hypothesis, change, before, after, verdict. Keep a change only if the target metric
improves and nothing else gets worse. Metrics are measured locally (`scripts/dev-reset.sh`, then the
Playwright scripts) at 390 x 844 unless noted.

## Baseline 2026-12-05 15:40 UTC (hourly-loop, after M1 item 3 Your Map v1)

| Metric | Value |
|---|---|
| Vitest | 235/235 pass (25 files) |
| Typecheck (Worker + web) | clean |
| check:gen | clean |
| flow-check (First Uncover edge cases) | 82/82 |
| map-screens | 15/15 |
| Console errors (home, evening, wins, settings, breathe, map) | 0 |
| Unreachable content below the fold (px) | home 130, map 1774, others 0 |
| JS bundle (web/public/js, unminified) | 137 KB total (app.js 74 KB) |
| Morning / evening timed runs | not rerun this hour; last recorded: evening text 2.8 s, voice 7.9 s (worker-evening) |
| Sweep seconds per card | not measured yet (needs a timed sweep script) |
| Visual parity with prototype/Main.dc.html | Your map now matches the prototype reveal (sky, legend, status colors) and adds the active 7 and synthesis, which the prototype does not draw. |
| Feedback list (`npm run feedback`) | not readable: no Cloudflare credentials in this run |

## E1. Let long screens scroll (2026-12-05, hourly-loop)
- **Hypothesis.** The app shell clips every screen at the viewport height: `body` is a flex row that
  stretches `.app` to 100% height, and `.app` has `overflow: hidden`. Content below the fold cannot be
  reached on a phone. Home loses its last 130 px (the "Your map" link). Your map loses 1774 px.
- **Change.** `web/public/app.css`: `body` gets `align-items: flex-start` (the shell grows with its content,
  still at least `100dvh`), and `.app` uses `overflow-x: clip` instead of `overflow: hidden`.
- **Metric.** Unreachable px per screen (target 0). Guard: flow-check, screens, focus-check, reset-check,
  evening-screens, console errors.
- **Before.** home 130, map 1774, evening 0, wins 0, settings 0, breathe 0.
- **After.** all 0. flow-check 82/82 (same). screens.mjs 28 screenshots, no errors; arrive and ranked screens pixel-match the old ones side by side. focus-check all pass. reset-check all pass. evening-screens pass, 0 errors. map-screens 15/15. Vitest 235/235.
- **Verdict.** KEEP. Target metric 130 + 1774 px to 0, no guard got worse.

## Baseline 2026-12-05 16:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 235/235 pass (25 files) |
| Typecheck (Worker + web), check:gen | clean |
| flow-check | 82/82 |
| map-screens, focus-check, reset-check, evening-screens, screens.mjs | all pass, 0 console errors |
| Sweep app wait per card (new `scripts/sweep-timing.mjs`, 37 cards, 150 ms simulated RTT) | new card in DOM 199 ms mean; fully shown (animations done) 810 ms mean, p95 829 ms |
| JS bundle | app.js 74,050 B; 137 KB total unminified |
| Morning timed run | not measured (no morning launch flow in M1 yet) |
| Feedback list | not readable: no Cloudflare credentials in this run |

## E2. Fast card-to-card swap in First Uncover (2026-12-05, hourly-loop)
- **Hypothesis.** Sweep is the slowest part of First Uncover (37 cards). Every card replays the full screen
  entrance (0.5 s fade on the screen plus a 0.6 s blur card entrance), so Evan waits about 0.8 s per card, about
  30 s over the sweep, for animation alone. The prototype has only a 0.5 s fade and no blur entrance. Playing the
  full entrance only when a step starts, and a 0.18 s card swap between cards of the same step, cuts the wait.
- **Change.** `web/src/main.ts` `show()` sets class `quick` on `#app` when the new screen is the same step as the
  one on screen (beliefs, sweep, tourney, deep). `web/public/app.css`: `.quick` turns off the screen fade and
  stagger and runs `cardin` in 0.18 s. The 300 ms double-tap guard is unchanged.
- **Metric.** Sweep app wait per card, fully shown (target lower). Guards: Vitest, typecheck, flow-check,
  screens, map, focus, reset, evening checks, console errors, bundle size.
- **Before.** fully shown 810 ms mean (p50 807, p95 829). In DOM 199 ms.
- **After.** fully shown 390 ms mean (p50 373, p95 397; max 960 is card 1, where the step entrance still plays).
  In DOM 198 ms. Vitest 235/235, typecheck clean, flow-check 82/82, map 15/15, focus and reset all pass,
  evening and screens pass, 0 console errors. Bundle +130 B JS and +103 B CSS (0.2%, inside noise).
- **Verdict.** KEEP. About 15 s less waiting over a 37-card sweep, no guard worse.

## E3. Show the next sweep card at once, save in the background (2026-12-05, hourly-loop)
- **Hypothesis.** After E2, most of the remaining wait per sweep card is the network round trip: the phone waits
  for the server before it draws the next card. The server already knows the next card. If each sweep state
  carries it, the phone can draw it on tap and save in the background.
- **Change.** `src/onboarding.ts`: the sweep state adds `next` (the next unswept thread card, or null on the last
  card). `web/src/main.ts`: a sweep tap with a known `next` draws it at once and posts the rating; `busy` stays on
  until the server answers, so saves stay in order; the server answer replaces the state and redraws only if it
  shows a different card. A failed save shows the error and reloads the real card from the server (checked: a
  forced 500 returns to card 1 with "Save failed (500)"). New unit test: `next` matches the card that follows,
  null on the last.
- **Metric.** Sweep app wait per card (scripts/sweep-timing.mjs, 150 ms RTT). Guards as E2.
- **Before (after E2).** in DOM 198 ms mean; fully shown 390 ms mean (p95 397).
- **After.** in DOM 27 ms mean (p50 18, p95 47); fully shown 237 ms mean (p50 215, p95 230). All 37 ratings
  saved in order (checked against the tap pattern). Vitest 236/236, typecheck and check:gen clean, flow-check
  82/82 (double taps, keyboard, reload on sweep), map 15/15, focus and reset all pass, evening and screens pass,
  0 console errors. Bundle app.js 74,180 to 74,592 B (+0.6%).
- **Verdict.** KEEP. Per-card wait 810 ms at the start of this run to 237 ms (E2 + E3): about 21 s less waiting
  over the 37-card sweep. Card 1 still plays the step entrance (max 974 ms) by design.

## Baseline 2026-12-05 17:20 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 246/246 pass (28 files) |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 11/11 pass (5 min 52 s) |
| flow-check | 82/82 |
| Console errors (390 x 844, every walk-through) | 0 |
| Home timed run (gate, screenshots included) | 15 s (limit 60) |
| Evening timed run (gate, screenshots included) | 32 s (limit 60) |
| Sweep app wait per card (`RTT=150`) | fully shown 237 ms mean (unchanged since E3); card 1 max 990 ms (step entrance, by design) |
| JS bundle (minified) | app.js 73.4 KB, evening.js 36.8 KB, breathe.js 12.2 KB, settings.js 9.0 KB, pwa.js 7.2 KB |
| Morning timed run | not measured (no morning launch flow in M1) |
| Feedback list | not readable: no Cloudflare credentials in this run |
| Copy parity with prototype (new `scripts/copy-parity.mjs`) | 64/86 prototype strings found in the app source |

### Visual and copy parity with prototype/Main.dc.html (differences)
The prototype cannot render here (its `support.js` runtime is not in the repo), so parity is checked on copy with
`node scripts/copy-parity.mjs`, plus the committed screenshots read by eye. Of the 22 strings not found:
- 14 are demo data on purpose (sample thread names, sample evening note, "Demo: fill the rest", "Saturday
  morning", "Leave by 10:41", sample counts). The app shows real data in their place.
- 4 are false misses: the app splits the line around a gold `<em>` ("Your constellation", "That is your top 7.",
  "Good morning, Evan.", "Your ranking").
- "Next transition" card on Home: not in M1 (M2 transition coach).
- Real differences:
  1. Onboarding header shows only the chapter ("SWEEP"); the prototype shows "First Uncover · Sweep".
  2. Onboarding header has "Pause"; the prototype has "Skip to home". Same action (back to Home, progress saved). Kept.
  3. I'm frozen asks "Which thread feels heaviest?"; the prototype asks "Which thread feels heaviest right now?".
  4. Capture confirmation adds "It waits in your idea inbox" wording. Kept (clearer in STE).

## E4. Onboarding header "First Uncover · <chapter>" (2026-12-05, hourly-loop)
- **Hypothesis.** Parity difference 1: the prototype header says "First Uncover · Sweep", which tells Evan where he is.
- **Change.** `web/src/onboarding.ts` `header()`: label `First Uncover · ${label}`.
- **Metric.** Copy parity (target up). Guard: header label fits at 390 px (no ellipsis).
- **Before.** parity 64/86; every label fits.
- **After.** parity 65/86; "First Uncover · What we know" truncates (238 px text in a 202 px slot, next to Feedback and Pause). Six other chapters fit.
- **Verdict.** REVERT. A guard got worse: the beliefs header reads "FIRST UNCOVER · WHAT WE…". Retry only with a header
  layout change (for example, Feedback and Pause in the prototype's 12 px uppercase style), measured on its own.

## E5. I'm frozen question matches the prototype (2026-12-05, hourly-loop)
- **Hypothesis.** Parity difference 3: "Which thread feels heaviest right now?" anchors the question in the present, as the prototype does.
- **Change.** `src/home.ts` (API question), `web/src/home/index.ts`, `test/home.test.ts`, `scripts/home-screens.mjs`.
- **Metric.** Copy parity (target up). Guards: Vitest, typecheck, home-screens, line fit at 390 px.
- **Before.** parity 64/86.
- **After.** parity 65/86. Vitest 246/246, typecheck clean, home-screens all pass, 0 console errors; the question fits on one line at 390 x 844 (checked on the screenshot).
- **Verdict.** KEEP.

## Baseline 2026-12-05 18:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 292/292 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 13/13 pass (5 min 39 s) |
| flow-check | 82/82 |
| Console errors (390 x 844, every walk-through) | 0 |
| Home timed run (gate, screenshots included) | 13 s (limit 60) |
| Morning launch timed run (gate, new since M2 item 1) | 5 s (limit 60) |
| Evening timed run (gate, screenshots included) | 29 s (limit 60) |
| Sweep app wait per card | 237 ms mean (no sweep code changed since E3) |
| JS bundle (minified) | app.js 88.8 KB (26.6 KB gzip; +15.4 KB since 17:20 from Morning launch and Coach), evening.js 37.9 KB, breathe.js 12.5 KB, settings.js 9.2 KB, pwa.js 7.4 KB |
| Feedback list | read through the Cloudflare D1 connector: 0 notes |
| Copy parity (`scripts/copy-parity.mjs`) | 65/86 |
| Morning top-three fields that hide text at 390 px (new `scripts/morning-fit.mjs`) | 3 of 3 (suggested tasks and long tasks) |

Visual differences found by eye on the new M2 screens: the Morning launch top three are one-line inputs, so
"Family TV block: write the one-page conc..." is cut off and Evan cannot read the task he is confirming.

## E6. Morning top three wrap instead of clip (2026-12-05, hourly-loop)
- **Hypothesis.** A confirm screen must show what Evan confirms. One-line inputs hide the end of every suggested
  task at 390 px; one-line textareas that wrap and grow show the full task.
- **Change.** `web/src/morning.ts`: each task is a `textarea` (rows 1, grows to fit, Enter does nothing and pasted
  line breaks become spaces, so a task stays one line of data). `scripts/morning-check.mjs` gets a guard check:
  no clipped field.
- **Metric.** Clipped top-three fields at 390 x 844 (`scripts/morning-fit.mjs`). Guards: gates, bundle size.
- **Before.** 3/3 clipped (suggested and long tasks). Page 1112 px tall.
- **After.** 0/3 clipped (suggested and long tasks); Enter keeps one line. Page 1175 px tall (the extra text).
  gates 13/13 pass (morning 14 checks, 4 s), Vitest 292/292, 0 console errors. app.js 88,792 to 89,057 B (+0.3%).
- **Verdict.** KEEP.

## E7. Launched screen starts focus on task one's thread (2026-12-05, hourly-loop)
- **Hypothesis.** After launch, the screen shows the first step for task one but "Start focus" opened focus thread 1
  whatever task one was. When Evan edits task one to another thread, the button sends him to the wrong work. Start
  focus on the thread task one names (fallback: focus thread 1). Also "1 seconds." read wrong.
- **Change.** `threadForTask(task, focus)` in `src/shared/morning.ts` (whole-name match, longest name wins,
  fallback focus 1), used by `launched()` in `web/src/morning.ts`; singular "1 second.". 5 unit tests.
  `scripts/morning-check.mjs` guard: the Start focus label names the thread task one names.
- **Metric.** Morning check "Start focus opens the thread task one names". Guards: gates, Vitest, bundle.
- **Before.** FAIL: task one "Zenith: email Jaime the deck", button "Start focus: LCS research outputs".
- **After.** PASS (button "Start focus: Zenith"). gates 13/13, Vitest 296/296, 0 console errors.
  app.js 89,057 to 89,333 B (+0.3%).
- **Verdict.** KEEP.

## Baseline 2026-12-05 19:20 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 296/296 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 13/13 pass |
| flow-check | 82/82 |
| Console errors (390 x 844, every walk-through) | 0 |
| Home / morning / evening timed runs | 13 s / 4 s / 26 s (limit 60) |
| Sweep app wait per card | not rerun (no sweep code changed since E3; 237 ms) |
| JS bundle (minified) | app.js 89,333 B, evening.js 37,935 B, breathe.js 12,542 B, settings.js 9,177 B, pwa.js 7,403 B |
| Feedback list | read through the Cloudflare D1 connector: 0 notes. Preview run_log: only 3 `whisper_say_more` rows (no coach or morning use yet) |
| Coach check (new guard checks) | 2 fail: "New" missing after the first turn; a failed send loses the typed text |

Visual differences found by eye on the Coach screen (390 x 844): after the first reply the header shows only
Feedback and Close, so there is no way to start a new conversation until the screen is reopened.

## E8. A failed coach send keeps the typed text (2026-12-05, hourly-loop)
- **Hypothesis.** When the coach does not answer (offline, 5xx, budget), the composer was rebuilt empty, so Evan
  lost what he typed or said. Put the text back in the box.
- **Change.** `sayMore` in `web/src/voice.ts` takes an optional `value`; `web/src/coach.ts` passes the failed text
  to the new composer (not for a quick start, which shows its button again). Guard check in `scripts/coach-check.mjs`
  (server answers 500 once).
- **Metric.** Coach check "failed send keeps the typed text". Guards: typecheck, Vitest, other coach checks, bundle.
- **Before.** FAIL (empty box). **After.** PASS. Typecheck clean, Vitest 296/296, app.js 89,333 to 89,396 B (+0.07%).
- **Verdict.** KEEP.

## E9. "New" shows as soon as there is a turn (2026-12-05, hourly-loop)
- **Hypothesis.** The header was built once, when the conversation was empty, so "New" never appeared during the
  first conversation. Build it once and toggle `hidden` in `draw()`.
- **Change.** `web/src/coach.ts`: `newBtn` built once, `hidden` when there are no messages; New also clears the status
  line. Guard checks: New hides before the first turn and shows after it.
- **Metric.** Coach check "New shows after the first turn". Guards: gates, bundle.
- **Before.** FAIL. **After.** PASS; "New hides before the first turn" PASS.
  gates 13/13 pass (coach 11 checks, home 14 s, morning 4 s, evening 26 s), flow-check 82/82, 0 console errors.
  app.js 89,396 to 89,425 B (+0.03%).
- **Verdict.** KEEP.

## Baseline 2026-12-05 20:20 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 326/326 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass |
| flow-check | 82/82 |
| Console errors (390 x 844, every walk-through) | 0 |
| Home / morning / evening timed runs | 13 s / 5 s / 27 s (limit 60) |
| Sweep app wait per card | not rerun (no sweep code changed since E3) |
| JS bundle (minified, `esbuild web/src/pages/app.ts --bundle --minify`) | app.js 117,952 B (89.4 KB at 19:20; +28.5 KB from Weekly review and Restart kits) |
| Feedback list | read through the Cloudflare D1 connector: 0 notes |
| Review check (new guard checks) | 2 fail: "switches, -29 min on average" (a signed number, reads as a minus or a dash); "1 focus sessions" (plural for 1) |

Differences found by eye on the new M2 screens (390 x 844): Weekly review step 1 shows "None / average morning mood"
when no mood is logged, and the switch delta as a signed number. Restart kit and list: no differences found.

## E10. Weekly review: switch delta in words (2026-12-05, hourly-loop)
- **Hypothesis.** "-29 min on average" makes Evan do sign math (is minus good?). The Transition screen already says
  "You left 29 minutes early." Say "29 min early", "late" or "on time", and "Not yet / no morning mood logged"
  in place of "None".
- **Change.** `switchLine()` in `web/src/review.ts`; mood card copy. Guard check in `scripts/review-check.mjs`.
- **Metric.** Review check "step 1 says early or late in words". Guards: gates, bundle.
- **Before.** FAIL ("switches, -29 min on average"). **After.** PASS ("switch, 29 min early on average").
  gates 16/16 pass (home 13 s, morning 4 s, evening 26 s), flow-check 82/82, 0 console errors.
  app.js 117,952 to 118,108 B (+0.13%).
- **Verdict.** KEEP.

## E11. Weekly review: singular for counts of 1 (2026-12-05, hourly-loop)
- **Hypothesis.** "1 focus sessions" and "1 resets and calm breaks" read as broken. Mornings and evenings already
  take the singular.
- **Change.** `web/src/review.ts`: "focus session" and "reset or calm break" when the count is 1. Guard check.
- **Metric.** Review check "step 1 counts of 1 take the singular". Guards: gates, bundle.
- **Before.** FAIL ("1 focus sessions, 0 min"). **After.** PASS ("1 focus session, 0 min").
  gates 16/16 pass (home 14 s, morning 4 s, evening 26 s), flow-check 82/82, 0 console errors.
  app.js 118,108 to 118,192 B (+0.07%).
- **Verdict.** KEEP.

## Baseline 2026-12-05 21:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 326/326 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass |
| flow-check | 82/82 |
| Console errors (390 x 844, every walk-through) | 0 |
| Home / morning / evening timed runs | 13 s / 5 s / 26 s (limit 60) |
| Sweep app wait per card | not rerun (no sweep code changed since E3) |
| JS bundle (minified) | app.js 118,216 B |
| Copy parity | 65/86 (the 21 misses are prototype sample data: names, times, demo buttons) |
| Feedback list | read through the Cloudflare D1 connector (`app_feedback`): 0 notes |
| Transition check (new guard checks) | 3 fail: the Home "Next switch" card says "Leave in 44 min" |

Difference found against prototype/Main.dc.html (Home): the prototype card says "Leave by 10:41 for the 11:30" and
"Wrap-up alarm at 10:21. Keys, wallet, phone, bag." The app showed a countdown, worked out once when Home drew.

## E12. Home switch card: clock times, not a countdown (2026-12-05, hourly-loop)
- **Hypothesis.** "Leave in 44 min" is computed once and does not tick, so it is wrong after Home sits open (and on
  return from the background). Clock times stay true, match the prototype, and add the wrap-up time he acts on first.
- **Change.** `web/src/home/index.ts`: title line, then "Leave by 5:20 PM for the 5:58 PM" (amber; "Join by" when
  online; "Leave now for the ..." after leave-by), then "Wrap-up alarm at 5:00 PM. Keys, wallet, phone, bag."
  ("Wrap up now." after the wrap time; no checklist when online). Guard checks in `scripts/transition-check.mjs`;
  the check now opens the switch from the Home card.
- **Metric.** Transition check: 3 new Home card checks. Guards: gates, flow-check, console errors, bundle.
- **Before.** 3 FAIL ("NEXT SWITCH School pickup at 5:47 PM Leave in 44 min"). **After.** 3 PASS.
  gates 16/16 pass (home 14 s, morning 4 s, evening 26 s), flow-check 82/82, 0 console errors.
  Card at 390 px: 342 x 94, no clipping. app.js 118,216 to 118,360 B (+0.12%).
- **Verdict.** KEEP.

## Baseline 2026-12-05 22:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 326/326 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass (flow-edges, iphone and every walk-through: 0 console errors) |
| Home / morning / evening timed runs | 13 s / 4 s / 29 s (limit 60) |
| First Uncover walk-through | 71 s gate run (sweep code unchanged since E3, per-card wait not rerun) |
| JS bundle (minified) | app.js 118,368 B |
| Copy parity | 65/86 (the 21 misses are prototype sample data) |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

Gap found (Home, prototype outcome line "This week: 3 on-time exits. 1 thread closed."): the week line counts
on-time exits, threads closed, 2-minute first steps and wins, but not full focus sessions (Focus v1,
`focus_sessions`). A week of real 25-minute sessions shows nothing on Home.

## E13. Home week line counts full focus sessions (2026-12-05, hourly-loop)
- **Hypothesis.** Focus sessions are the main work unit since M2. Leaving them out of the only outcome line on
  Home under-reports real progress. Count sessions that ended "done" or "moved" in the last 7 days. "Stuck" and
  "switched" are not counted and never shown (no zeros, no misses, no streaks).
- **Change.** `src/home.ts` adds a `focus_sessions` count; `src/shared/home.ts` `outcomeLine` adds
  "N focus session(s)". New test in `test/home.test.ts` (done, moved, stuck, switched, old and open rows).
- **Metric.** The new test. Guards: vitest, typecheck, gates, bundle.
- **Before.** FAIL (line null for 1 done + 1 moved this week). **After.** PASS ("This week: 2 focus sessions.").
  Vitest 327/327, gates 16/16 pass (home 13 s, morning 5 s, evening 29 s), 0 console errors.
  app.js 118,368 B (unchanged: server-only change).
- **Verdict.** KEEP.

## Baseline 2026-12-05 23:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 327/327 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass (flow-edges 82/82, iphone and every walk-through: 0 console errors) |
| Home / morning / evening timed runs | 13 s / 5 s / 29 s (limit 60) |
| First Uncover walk-through | 71 s gate run (sweep code unchanged since E3) |
| JS bundle (minified) | app.js 118,336 B |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

Gap found (Restart kits, "Where was I?"): after the focus 3, all other open threads (about 30 after First
Uncover) were listed by tournament rank. The thread he touched last could be at the bottom, and no row said when
it was last touched, so "Where was I?" did not answer its own question.

## E14. "Where was I?" lists everything else by last activity, newest first (2026-12-05, hourly-loop)
- **Hypothesis.** He opens Restart to get back to what he was doing. The latest touched thread on top (and a
  short "Today", "Yesterday", "5 days ago" under Ready or Add) makes the pick one tap without a scroll or a hunt.
- **Change.** `src/restart.ts` GET `/api/restart` orders focus slots first, then `last_activity_at` DESC (then
  rank, then name) and returns `last_activity_at`. `web/src/restart.ts`: kicker "Everything else, latest first";
  the age sits in the right column under Ready or Add, so rows do not get taller. 5 guard checks in
  `scripts/restart-check.mjs` (restart the last thread, it moves to the top, order is newest first, the row says
  "Today", no sideways scroll).
- **Metric.** The new restart checks. Guards: gates, flow-check, console errors, timed runs, bundle.
- **Before.** 3 FAIL ("Miami SMB websites" on top, not the thread just restarted; no age on the row).
  **After.** 16/16 PASS. gates 16/16 pass (home 15 s, morning 4 s, evening 29 s), flow-check 82/82, Vitest
  327/327, 0 console errors. Row height unchanged at 390 px. app.js 118,336 to 118,597 B (+0.22%).
- **Verdict.** KEEP.

## Baseline 2026-12-06 00:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 327/327 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass (flow-edges, iphone and every walk-through: 0 console errors) |
| Home / morning / evening timed runs | 13 s / 4 s / 25 s (limit 60) |
| First Uncover walk-through | 70 s gate run (sweep code unchanged since E3) |
| JS bundle (minified) | app.js 118,597 B |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

Gap found (Home screenshots at 390 px): `.btn` is not a flex box, so the inline `justify-content` on the Home
"Talk to your coach", "Next switch" and "Weekly review" cards did nothing. The coach mic sat above its title, and
the text of all three touched the card border (1 px). The switch list rows on `#transition` had the same fault:
the "in 44 min" time dropped under the title instead of sitting on the right.

## E15. Card buttons lay out as a row with padding (2026-12-06, hourly-loop)
- **Hypothesis.** One `.btn.card-btn` rule (flex row, centered, 12 px x 16 px padding) puts the coach mic beside
  its text and the switch time beside its title, and keeps text off the border, like the Reset card next to it.
- **Change.** `web/public/app.css` adds `.btn.card-btn`; `web/src/home/index.ts` puts it on the switch, coach and
  review cards; `web/src/transition.ts` puts it (and `switch-row`) on the switch list rows. Guard checks in
  `scripts/transition-check.mjs` measure the gap from the content to the border and that the icon or time is
  beside the text.
- **Metric.** The new geometry checks. Guards: gates, console errors, timed runs, bundle.
- **Before.** 5 FAIL (switch card 1 px, coach card 1 px and mic above the title, switch row 3 px and time below).
  **After.** All PASS. gates 16/16 pass (home 13 s, morning 4 s, evening 26 s), Vitest 327/327, 0 console errors.
  app.js 118,597 to 118,644 B (+0.04%).
- **Verdict.** KEEP.

## Baseline 2026-12-06 01:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 327/327 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 16/16 pass (flow-edges, iphone and every walk-through: 0 console errors) |
| Home / morning / evening timed runs | 13 s / 4 s / 26 s (limit 60) |
| First Uncover walk-through | 71 s gate run (sweep code unchanged since E3) |
| JS bundle (minified) | app.js 118,676 B |
| Tap targets under 44 x 44 px (new `scripts/tap-audit.mjs`, 13 routes) | 21 (13 distinct) |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

Gap found (new tap target audit at 390 x 844, Apple minimum 44 x 44): the focus card "Start" buttons (62 x 40, on
Home, three per screen) and "Change" (56 x 32) are the most tapped controls on Home and were under the minimum. The
"Close" text buttons in every hash screen header were 41 px wide, the evening and Wins Wall "Home" link 42 px, and
the settings ping switch 64 x 36.

Measurement fault found: `scripts/morning-check.mjs` did not set reduced motion, so its light screenshots caught the
0.2 s background transition and showed the energy, sleep and mood taps gray. Not an app bug. Fixed (reducedMotion
"reduce", like every other check); morning timed run unchanged (3 s).

## E16. Every tap target is at least 44 x 44 px (2026-12-06, hourly-loop)
- **Hypothesis.** One rule for text buttons (`min-width:44px`) plus 44 px on the focus card buttons and a 72 x 44
  switch hit box brings every control to the minimum, with no layout shift (the "Change" button takes negative
  margins so the card header keeps its height).
- **Change.** `web/public/app.css` `.btn.text` gets `min-width:44px`, `a.btn.text` centers its text;
  `web/src/focus.ts` focus card "Start" 40 to 44 px, "Change" 32 to 44 px; `web/public/settings.html` switch input
  `inset:-4px`. New gate `scripts/tap-audit.mjs` (step `taps` in `scripts/gates.sh`) fails on any visible control
  under 44 x 44.
- **Metric.** Small tap targets. Guards: gates, console errors, timed runs, bundle.
- **Before.** 21 small targets. **After.** 0. gates 17/17 pass (home 13 s, morning 4 s, evening 27 s), Vitest
  327/327, 0 console errors. app.js 118,676 to 118,714 B (+0.03%). Home focus card checked by screenshot.
- **Verdict.** KEEP.

## Baseline 2026-12-06 02:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 327/327 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 17/17 pass (flow-edges 82/82, iphone and every walk-through: 0 console errors) |
| Home / morning / evening timed runs | 14 s / 3 s / 29 s (limit 60) |
| First Uncover walk-through | 72 s gate run (sweep code unchanged since E3) |
| JS bundle (minified) | app.js 118,714 B |
| Tap targets under 44 x 44 px | 0 |
| Low-contrast text, WCAG AA (new `scripts/contrast-audit.mjs`, 13 routes x dark and light) | 55 (dark 0, light 55) |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

Gap found (new contrast audit). axe-core alone passed every app screen but left 8 to 127 text nodes per screen
"unchecked" (text over the gold gradient, the grain and translucent cards). The audit adds its own check for those:
blend the solid ancestor backgrounds, and for a gradient fill test every color stop. Dark theme: 0 failures. Light
theme: 55. Amber text (#B07B22: "Your focus", the focus numbers, "Start", today's one thing, the date, "Ready" on
Restart, "Tap to talk") was 3.27:1 on the page and 3.39:1 on cards; white text on the light gold buttons ("Continue
First Uncover", "Launch the day", "Send", "Next", "Read it") was 2.43:1 at the top of the gradient; settings "Home" and
"Use this phone's time zone" were 3.5:1 and 3.82:1.

## E17. Light theme passes WCAG AA contrast (2026-12-06, hourly-loop)
- **Hypothesis.** A darker light-theme amber and dark ink on a slightly lighter gold (the same idea as the dark theme,
  which uses dark ink on gold) clear 4.5:1 everywhere, with no change to the dark theme or layout.
- **Change.** `web/public/app.css` light theme: `--amber` #B07B22 to #8A5C12 (5.15:1 on the page, 5.71:1 on cards),
  `--amber-ink` #FFFDF8 to #1A1408, `--gold` #CF9C45/#B9832A/#9E6C1C to #D9AA55/#C99540/#B9832A (worst stop 5.53:1).
  `web/public/settings.html` light `--accent` #A8741F to #8A5C12. New gate `scripts/contrast-audit.mjs` (step
  `contrast` in `scripts/gates.sh`), new dev dependency `axe-core`.
- **Metric.** Low-contrast text nodes. Guards: gates, console errors, timed runs, bundle, tap audit.
- **Before.** 55. **After.** 0. gates 18/18 pass (home 13 s, morning 3 s, evening 29 s), Vitest 327/327, 0 console
  errors, 0 small tap targets. app.js 118,714 B (unchanged, CSS only). Light Home checked by screenshot: the gold
  button reads as before with dark text; amber text is a deeper bronze.
- **Verdict.** KEEP.

## Baseline 2026-12-06 03:15 UTC (hourly-loop)

| Metric | Value |
|---|---|
| Vitest | 327/327 pass |
| Typecheck (Worker + web), check:gen | clean |
| `npm run gates` | 18/18 pass (flow-edges 82/82, every walk-through: 0 console errors), 6 min 25 s |
| Home / morning / evening timed runs | 13 s / 3 s / 25 s (limit 60) |
| First Uncover walk-through | 70 s gate run (sweep code unchanged since E3) |
| JS bundle (minified) | app.js 118,682 B |
| Tap targets under 44 x 44 px | 0 |
| Low-contrast text (dark and light) | 0 |
| axe-core WCAG 2.0/2.1 A and AA violations, except contrast (new `scripts/a11y-audit.mjs`, 13 routes) | 1 |
| Feedback list | Cloudflare D1 connector, `app_feedback`: 0 rows |

New measurement: every other axe-core WCAG A and AA rule (names on buttons, links and fields, labels, roles, ARIA,
page language and title) on the first view of each route. One violation: `label-content-name-mismatch` on the
"Tap to talk" button (coach, and every `voicePanel`: First Uncover "Say more", Map): its `aria-label` was "Record a
voice note", so a voice-control user saying "tap Tap to talk" gets no match (WCAG 2.5.3 Label in Name), and a screen
reader never hears the "Listening. Tap to stop." state, because the fixed label hides the changing text.

## E18. The mic button's name is its visible text (2026-12-06, hourly-loop)
- **Hypothesis.** Removing the fixed `aria-label` makes the visible text the accessible name (the icon is already
  `aria-hidden`), which clears the violation and announces the recording state, with no visual change.
- **Change.** `web/src/voice.ts` mic button: no `aria-label`. `scripts/flow-check.mjs` finds the mic by
  `/^(Tap to talk|Listening)/`. The evening mic is icon only and keeps its `aria-label` (no mismatch). New gate
  `scripts/a11y-audit.mjs` (step `a11y` in `scripts/gates.sh`) fails on any violation.
- **Metric.** axe violations. Guards: gates, console errors, timed runs, bundle, tap and contrast audits.
- **Before.** 1. **After.** 0. gates 19/19 pass (home 12 s, morning 3 s, evening 25 s), flow-edges 82/82 (mic still
  fails politely without Workers AI), Vitest 327/327, 0 console errors, 0 small taps, 0 low contrast. app.js
  118,682 to 118,647 B (-0.03%).
- **Verdict.** KEEP.

## E19. Start with two minutes

**Status** • Prepared on build/loop, December 12, 2026. Pending deployment. Day 1 is the first full local day after release. Decide after day 14.

**Evidence** • The December 12 [signal log](IMPROVEMENT_LOG.md) shows zero friction rows in 14 days. The [review](design/REVIEW.md) shows nine controls before Start in one Saturday fixture. No observation tells us how often Home opened. This is a user-requested design test. The nightly planner still requires five runs.

**Hypothesis** • If a two-minute step comes first, more days will include a confirmed start.

**Single change** • Reorder Home around Start. Put the seven adjustment buttons behind one disclosure and move periodic reviews below daily actions. With no active thread, use the existing resume or frozen path. Keep the full session picker, push setup and Uncover list unchanged for this test.

**One metric** • Count distinct local dates with a confirmed Home two-minute start. Run this read-only query with the first date of each 14-day window. Compare the 14 days immediately before launch with the next 14 full days. Recheck the baseline at launch. Exclude known test activity from the comparison. The timer writes this row when the user confirms starting. Stop, the frozen path and full sessions are excluded.

```sql
SELECT COUNT(DISTINCT date) AS days_started
FROM friction_metrics
WHERE flow = 'focus' AND skipped = 0
  AND date >= ?1 AND date < date(?1, '+14 days');
```

**Verdict** • Pending. Keep if days increase and no blocking feedback appears. Revert if the change hides an important action or days fall. If tied, ask whether Home opened and adjust the return cue before another layout test. Record both counts, dates and the decision here. Zero events alone cannot establish cause.
