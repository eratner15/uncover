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
