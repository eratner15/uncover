# Self-improvement job (BUILD_LOOP.md section 6)

Runs after the build work in each nightly session, once M5 is done. It uses Evan's real usage, not guesses.

## Steps

1. **Read the signals for the last 7 days** (and the 7 before, for skip rates).
   - With Cloudflare credentials: `CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npm run improve` (reads the preview D1 through `scripts/remote-d1.ts`; read only).
   - In a cloud session with only the Cloudflare connector: run the queries below on `uncover-preview`, write the
     result as a signals file (shape: `ImproveSignals` in `src/shared/improve.ts`), then `npm run improve -- --signals <file>`.
2. **Plan.** `planImprovements` proposes at most 2 changes. Each one cuts friction or raises a real outcome and names
   its evidence and one metric. Rules, most valuable first: a flow skipped over 40% for 2 weeks; a flow slower than
   60 s (median); a plateau; switches late on average; a calm protocol that lifts mood less than another. Fewer than 5
   daily-flow runs in 7 days means no change. Setup gaps (for example no push subscription) are notes for Evan.
3. **Open feedback first.** Open `app_feedback` notes outrank this job (BUILD_LOOP.md 3A).
4. **Ship each change as a pull request** from `improve/<date>` into `build/loop`, never to production. Body: the
   markdown from step 1 (evidence, change, metric). Before opening it: `npm run guard -- origin/build/loop` and
   `npm run gates`.
5. **Record.** Append the run's markdown to `docs/IMPROVEMENT_LOG.md` (also when there is no change) and add an `E<n>`
   entry to `docs/experiments.md` for each shipped change with the metric to watch.
6. **Measure.** After 2 weeks, keep, adjust or revert each change and write the verdict in `docs/experiments.md`.
7. **Monthly.** In the first 7 days of a month, write `docs/retro-<YYYY-MM>.md` from the app's monthly retro
   (`#retro`, `src/shared/retro.ts`): what compounds, what plateaued, what to remove. Removing a feature counts as progress.

## Never changed

Safety rules, the crisis protocol, encryption, the no-streaks rule and the drafts-only rule. `npm run guard` fails
on a diff that touches `prompts/coach_system.md`, `src/shared/crisis.ts`, `src/crisis.ts`, `src/crypto.ts`,
`web/src/care.ts`, `src/shared/repair.ts`, the crisis, safety and no-streaks tests, or that adds streak, points,
badge or send-message code (`PROTECTED_PATHS` and `PROTECTED_PATTERNS` in `src/shared/improve.ts`).

## Signal queries (for the connector path)

```sql
-- flows: runs, skips and seconds per flow and date, last 14 days
SELECT flow, date, skipped, completion_seconds FROM friction_metrics WHERE date >= date('now', '-13 days');
-- calm: per protocol (mood lift needs ENCRYPTION_KEY; leave lift null without it)
SELECT protocol, COUNT(*) AS sessions FROM calm_sessions WHERE created_at >= datetime('now', '-7 days') GROUP BY protocol;
-- switches
SELECT COUNT(*) AS count, AVG(delta_minutes) AS avg_late FROM transitions WHERE planned_at >= datetime('now', '-7 days');
-- feedback, push, evening ping setting
SELECT (SELECT COUNT(*) FROM app_feedback WHERE status IS NULL OR status IN ('open','planned')) AS open_feedback,
       (SELECT COUNT(*) FROM push_subscriptions WHERE active = 1) AS active_push_subscriptions,
       (SELECT value FROM app_settings WHERE key = 'evening_push') AS evening_push;
```
