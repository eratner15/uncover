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
