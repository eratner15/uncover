# Review a screen change

Run the checks against local test data. Keep real health text, microphone recordings and account screens out of the baseline.

## Capture and compare

Use a fresh directory for each run. A stale image could hide a missing check. Keep `docs/screens/` for the approved PNGs. The JSON report in that directory is outside the comparison.

```sh
OUT="$(mktemp -d)/screens"
OUT="$OUT" npm run gates
npm run visual -- "$OUT"
```

Open `$OUT-diff/index.html` locally before you approve. It links to files on this computer. Each row shows the baseline, a difference image and the new capture. Pink marks every changed pixel, including extra rows or columns. Tap an image to see it at full size. A new or missing screen has only one image. The index lists the differences from the latest comparison.

The strict command returns an error for any different, new or missing screen. It ignores changes to PNG compression. The optional `--report` flag lists pixel changes without failing on them. It still fails for missing or new screens, corrupt captures and an empty run.

## Decide what to keep

1. Check both themes. Compare the first action, line breaks, safe areas, focus outlines and lower controls. For a class migration, expect the same layout.
2. If many labels moved, check the locked Playwright browser, system fonts and screen scale. Run `npm ci` and `npx playwright install chromium` to match the project browser.
3. Timers, dates and test records can change. Inspect each difference. Repeat the capture if a timer or a late load could explain the change. Keep the old baseline for incidental changes.
4. Fix unexpected changes in the app or test. Run the checks again.

Approve all changes from a complete, reviewed run with one command.

```sh
npm run visual:approve -- "$OUT"
```

To keep unrelated differences out of the commit, name just the files you reviewed.

```sh
npm run visual:approve -- "$OUT" --only home-v1-dark.png --only home-v1-light.png
```

Approval stops if a selected baseline has no capture. If you deliberately retired a state, add `--prune --only filename.png` to remove just that baseline. Never prune a partial run. Check `git status --short docs/screens` and run the strict comparison again. Record the reason for each remaining difference.

Run `node scripts/visual-test.mjs` to test comparison, image dimensions, coverage and approval on temporary fixtures.

## What the gate enforces

The gate runs comparison in report mode. New or missing captures fail. Changed pixels produce a diff for review. Dates, timers, installation state, text rendering and the position of a moving ring can change between runs. Run the strict command above for a zero-difference check. Do not approve an entire folder just to clear a clock change.

For safety, `OUT=docs/screens npm run gates` now redirects to a fresh folder. The gate prints the real path. Review it, then use the approval command. Only approval writes to the baseline in this workflow. When calling an individual walkthrough directly, always supply a temporary OUT because older scripts default to docs/screens.

For a design change, link the before and after images, explain the expected difference and name a user action that should get easier. Test a second visit and include a way out. For a CSS refactor, compare the same state at the same time of day. Check the new branch with no data and with long names. Keep dated evaluations in [experiments](../experiments.md).
