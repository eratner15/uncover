# Handoff to Astra 6.3: design review and design workflow for Uncover

Written 2026-12-12 by the daytime build session, for Astra 6.3. You take over the design review of Uncover. You also improve the design workflow, so that each later change makes the app better to use, not only bigger.

## 1. The main point first

**Uncover has the features. Evan does not use them yet.** Fix that first.

- The nightly self-improvement job read the live database for 2026-12-06 to 2026-12-12. It found 0 daily-flow runs, 0 evening reviews, 0 coach messages, 0 feedback notes and 0 push subscriptions. This is the sixth run in a row with no real use (`docs/IMPROVEMENT_LOG.md`).
- In the same time, the build loop shipped milestones M1 to M11. The app now has 38 routes. The Uncover home alone has 13 doors.
- The product promise is "fewer, bigger, finished." The app itself now breaks that promise.

So your work is a design job, not a feature job:
1. Find out why the daily flows do not pull Evan in.
2. Make the first 10 seconds of each day obvious and light.
3. Make the design system and the design workflow strong enough to keep it that way.

Do not add features to fix this. Removing a feature counts as progress (`docs/SELF_IMPROVEMENT.md`, step 7).

## 2. What Uncover is

- **Who it is for:** one user, Evan. He has ADHD and runs three areas of work: LCS (Levin Capital Strategies, an investment adviser), Cafecito (an AI studio), and Joy and Revenue. The planned time split is 60, 25 and 15 percent.
- **What it does:** It is a personal coach and a build path in one app.
  - **The coach side** (Home): the morning check-in, the one thing to do now, focus sessions, transitions, the evening review (rose, thorn, bud), the calm tools, the CBT and DBT tools, and the coach chat with talk mode.
  - **The build side** (Uncover): threads, ideas, the Map, stalls, the playbook, north stars, "Your days and your brain", and the weekly review.
- **Where it runs:** an iPhone web app added to the Home Screen (PWA), dark by default, with a light "morning" theme.
- **Live app:** https://uncover.ratlinks.com (the Cloudflare Worker `uncover-api-preview`). Evan decided that this preview is the real app. The sign-in password is a Worker secret. Ask Evan for it, and never write it in the repo.
- **Version:** 18bea036 is live (everything through M10 and talk mode). M11 is on `build/loop` and is not deployed yet: the weekly review as one HTML page, and "Today against your plan".

## 3. Rules you must keep

These come from `CLAUDE.md` and `MASTER_PROMPT.md` section 3. A design change never weakens them.

1. **Safety:**
   - Keep the crisis protocol. Each free-text input runs `suggestsCrisis` (`src/shared/crisis.ts`) on the phone and on the server, and shows `careCard()` with 988.
   - Keep encryption. Health text is stored only encrypted (`src/crypto.ts`).
   - The app never sends messages to other people. It drafts only.
   - The app has no streaks and no guilt.
2. **Copy:**
   - Write in Simplified Technical English: short sentences, active voice, one idea per sentence.
   - Use American spelling.
   - **Never use an em dash.** Model output strips them in one place (`noEmDash` in `src/llm.ts`).
3. **Hosting:** Cloudflare only. Deploy only the preview, from `build/loop`. Never push to `main`; Evan merges.
4. **Process:**
   - At the start of each session, read `STATUS.md` and the last 3 entries in `RUNLOG.md`.
   - Claim an item in `STATUS.md` before you start it.
   - At the end of each session, update `STATUS.md` and append one entry to `RUNLOG.md`.
   - When a decision belongs to Evan, write it under "Needs Evan", then move to the next independent task.
5. **Quality bar for each screen:**
   - Tap targets are at least 44 px.
   - The screen works at 390 x 844 in dark and light.
   - The screen has no sideways scroll.
   - axe finds no errors.
   - Contrast passes in both themes.
   - With reduced motion on, the screen has no animation.
6. **Secrets:** never print, log or commit a key, a token or the password.

## 4. Design sources of truth

| Source | What it holds |
|---|---|
| `prototype/Main.dc.html`, `prototype/canvas.json` | The original design canvas: look, tokens, first flows. |
| https://claude.ai/artifact/XS3KDUTwRqSUrj1GfBuHok | The live prototype (CLAUDE.md rule 10). |
| `web/public/app.css` (214 lines) | The real tokens and the base components. Read this first. |
| `MASTER_PROMPT.md` sections 7 to 10 | The flows, the screens and the signature visuals (8.3: Thread Constellation, Stall Heatmap, Day Ring, Compounding Curve, Wins Wall). |
| `docs/screens/` | 296 screenshots in dark and light, refreshed by `OUT=docs/screens npm run gates`. |

**Tokens** (`:root` is dark; `:root[data-theme="light"]` is the light theme):

- **Surfaces:** `--bg`, `--bg-deep`, `--card`, `--card-2`
- **Lines:** `--line`, `--line-2`, `--btn-line`
- **Ink:** `--ink`, `--ink-2`, `--muted`, `--faint`
- **Accent:** `--amber` with `--gold` (gradient) and `--glow`
- **Thread states:** `--alive`, `--stuck`, `--parked`, `--dead`, `--unsure`, `--unswept`
- **Day Ring colors:** `--ring-sleep`, `--ring-deep`, `--ring-meetings`, `--ring-family`, `--ring-exercise`. These are categorical slots 1 to 5 of the dataviz default palette, validated for both themes. In light mode, 4 of the 5 colors are below 3:1 against the surface, so the ring always shows a legend and a text list.

**Fonts:** Fraunces (serif) for headings, Inter for the UI.

**Base components in CSS:** `.btn` (with `primary`, `text`, `small`), `.chip` (it shows its selected state through `aria-pressed` or `aria-checked`), `.card`, `.note`, `.kicker`, `.screen`, `.app-col`, `.top`, `.chips`, `select.input`, `.talk-btn`.

**How screens are built:** vanilla TypeScript with no framework. `h(tag, attrs, ...children)` in `web/src/dom.ts` builds the DOM, and text always goes in as text nodes. Routes are hashes such as `#coach` and `#brain`, registered in `web/src/main.ts` twice (first load and `hashchange`). A few pages are separate HTML files: `/evening`, `/wins`, `/breathe`, `/settings`. Charts are hand-made SVG (`web/src/curve.ts`, `web/src/brain.ts`, `web/src/map.ts`).

## 5. Map of the product (38 routes)

- **Daily loop:**
  - `/` (Home: the one thing now, capture, the now chips, Too big)
  - `#morning`, `#focus`, `#transition`
  - `/evening` (evening review)
  - `#coach` (coach chat; the **Talk** button opens talk mode, `web/src/talk.ts`)
- **Calm and body:**
  - `/breathe` (also `?p=ground`, `settle`, `cards`, `whys`)
  - `#reset`, `#snap`, `#lift`
- **CBT and DBT tools:** `#chain`, `#repair`, `#facts`, `#thought`, `#rsd`
- **Uncover build path:** `#uncover` (13 doors) leads to these screens:
  - `#paths`, `#northstar`, `#brain`, `#ideas`, `#merge`, `#restart`, `#stalls`, `#playbook`
  - `#curve`, `#retro`, `#serving`, the Map (opened from a door; it has no route)
- **Review and records:**
  - `#review` (weekly review; `#review/decisions` is the decision log)
  - `#summary` (clinician summary), `#asrs` (screener), `/wins`
- **Settings:** `/settings` (connections, App health, model cost, Your data, notifications)

## 6. The design workflow today

1. **Per-feature browser checks.** Each feature has a Playwright script in `scripts/*-check.mjs`. It walks the flow at 390 x 844 and saves dark and light screenshots.
2. **Gates.** `npm run gates` runs 46 steps in about 25 minutes: typecheck, about 790 unit tests, each browser check on a fresh local database, and three audits:
   - `scripts/tap-audit.mjs`: targets of 44 px or more
   - `scripts/contrast-audit.mjs`
   - `scripts/a11y-audit.mjs` (axe)
3. **Screenshots for review.** `OUT=docs/screens npm run gates` refreshes `docs/screens/`. Otherwise the screenshots go to a temp folder, and you run `git checkout -- docs/screens` afterward.
4. **Charts.** Use the dataviz skill. Run its palette validator before you ship any categorical palette.
5. **Skills you can use:**
   - `design:design-critique`
   - `design:accessibility-review`
   - `design:ux-copy`
   - `design:design-system`
   - `design:user-research`
   - `frontend-design:frontend-design`
   - `dataviz`
   - `anthropic-skills:artifact-emulator` (to view an artifact)
6. **Usage signals.** The tables `friction_metrics`, `activation_events`, `app_feedback`, `experiments` and `run_log` hold real usage. Read them with `npm run improve` (`docs/SELF_IMPROVEMENT.md`). The in-app Feedback button on each screen writes to `app_feedback`. Read it with `npm run feedback`.

**Weak spots in this workflow:**

- **The audits see only the first screen of each route.** They miss:
  - the sub-screens: the `#brain` parts, the idea scoring, the talk panel, the review steps and the evening steps
  - each sheet and each confirm step
- **`/#map` has no route,** so the three audits check Home there, not the Map. `scripts/map-screens.mjs` covers taps and axe on the Map, but not contrast.
- **No visual regression.** Nothing compares a screenshot with the last approved one. A style change can break 20 screens, and the gates still pass.
- **No quick way to screenshot one screen.** You run a whole check script, or you write a small Playwright script.
- **No design-system check.** Nothing stops a new hard-coded color, font size or spacing value.
- **Untested on a real device.** No real iPhone has tested talk mode or the push flow. The browser checks use Chromium with a fake mic.

## 7. Known design problems (with evidence)

1. **Adoption (the big one).**
   - Nobody used a daily flow in the last 6 nightly runs in a row.
   - 0 phones get push notifications, so the 9 PM evening ping cannot reach Evan (Needs Evan H).
   - Home may ask for too much at the start of the day.
   - Check the first-run path after First Uncover too: what does Evan see on day 2?
2. **Too many doors.**
   - Uncover has 13 doors in one list, and the app has 38 routes. For an ADHD user, this is choice overload.
   - Many tools overlap: Reset, Snap, Lift and Breathe; Chain, Facts and Thought; Merge, Ideas and the Map.
3. **No component layer.**
   - `web/src` has 721 inline `style: "..."` strings.
   - Spacing, type sizes and radii differ from screen to screen. Inline gaps use 12, 14 and 16 px (21, 56 and 11 times). Inline title sizes use 7 values from 20 to 28 px.
   - `app.css` has few layout or type classes.
4. **Mixed navigation words.** Close, Back, Done and "Back to Home" all leave a screen. The rules for which one to use are not written down. The kicker label (the small caps line at the top) also changes from screen to screen.
5. **Copy voice.** Server lines that go to the coach say "he" (for example the brain lines). The Map rewrites them as "you". Check that no "he" or "his" reaches a screen.
6. **Day Ring in light mode.** It relies on the legend and the list, because of the contrast note in section 4.
7. **Talk mode on iPhone is unproven:**
   - audio unlock on the first tap
   - MediaRecorder recording in `audio/mp4`
   - silence detection while the audio context is suspended
   - the voice choice: Deepgram Aura 2 with the default speaker (`src/speak.ts`)
8. **Long single-file screens.** `web/src/review.ts`, `web/src/brain.ts` and `web/src/map.ts` each build many states in one file. This makes visual changes slow and risky.

## 8. Your plan, in order

Each phase ends with gates, a preview deploy and a `RUNLOG.md` entry. Claim each item in `STATUS.md` first.

### Phase 0: orient (about 1 hour)
1. Read `CLAUDE.md`, `STATUS.md`, the last 3 `RUNLOG.md` entries, `BUILD_LOOP.md` sections 3 and 6, and `MASTER_PROMPT.md` sections 1, 3, 7, 8 and 10.
2. Run `npm ci`, then `OUT=docs/screens npm run gates`, and look at every screenshot.
3. Sign in to the live app at 390 x 844 and walk one full day: morning, now, focus, coach (type and talk), evening.

### Phase 1: design review
1. Write `docs/design/REVIEW.md`. Rank the findings by their effect on daily use. Cover these points:
   - Heuristic critique (the `design:design-critique` skill) of the 5 daily flows: Home, Morning, Focus, Evening and Coach.
   - The information architecture: a proposal to group the 38 routes into a small number of clear places. Name the screens to merge or remove, with the reason for each.
   - The "day 2" path: what pulls Evan back, and what stops him.
2. Put each finding that needs Evan's choice under "Needs Evan" as a short question with a default. Do not wait for the answer.
3. Publish the review as a page Evan can read on his phone, and put the link in `STATUS.md`.

### Phase 2: design system
1. Write `docs/design/SYSTEM.md` with these parts:
   - the token list
   - a type scale (for example 4 heading sizes)
   - a spacing scale (for example 4, 8, 12, 16, 24 and 32 px)
   - the components and their states
   - the navigation words (one rule for Close, Back and Done)
2. Move inline styles into classes in `app.css`, one screen family at a time. Begin with the daily loop. Compare the screenshots before and after each move.
3. Add a lint step to the gates that fails on new hex colors or new `font-size` values in `web/src` outside the approved list.

### Phase 3: design workflow
1. `npm run shot -- <route> [--theme dark|light] [--state <name>]`: one screenshot in under 10 seconds.
2. Visual regression: compare each gate screenshot with an approved baseline in `docs/screens/`, and list the changed screens with a diff image. Approve with one command.
3. Audit coverage:
   - Give the Map a route (`#map`).
   - Let each check script register its sub-screens for the tap, contrast and axe audits.
4. A device test checklist for iPhone (`docs/design/DEVICE_CHECKS.md`): talk mode, push, Add to Home Screen, safe areas and the keyboard over inputs.

### Phase 4: adoption experiments
Use `docs/SELF_IMPROVEMENT.md`: at most 2 changes at a time. Each change names its evidence and one metric, and gets a 2-week verdict in `docs/experiments.md`. Ideas to test, smallest first:
1. One daily entry point: Home opens to a single question or a single action, with everything else one tap away.
2. Push setup inside the app flow, at the moment it helps (Needs Evan 6 and H), not in Settings only.
3. Fewer Uncover doors: show the 3 most useful, and put the rest under "More".
4. Talk mode as a first-class door on Home ("Talk it through").

## 9. Decisions waiting for Evan (do not block on them)

Each item has a default in place. Full text in `STATUS.md` under "Needs Evan".

- **P:** what the nightly runs build next. M11 was picked by the nightly run.
- **M:** idea gate settings. The pass mark is 12 of 20, and "one in, one out" counts all open threads.
- **N:** whether accepting the 7 on the Map also sets the order that Home and the coach read.
- **O:** one experiment at a time, or a question about every open experiment.
- **L:** the idea score uses a simple in-app rubric, not the Idea Lab code.
- **G:** the ASRS screener wording check.
- **H, 6:** phone setup for push.
- **C, D, E, 3:** the optional connections (calendars, mail, Notion, GitHub token).

## 10. How to check and ship

Install and run the full checks:

```bash
npm ci
```

```bash
npm run typecheck
```

```bash
npx vitest run
```

```bash
npm run gates
```

Run one check on a local server. Use another port if 8788 is busy (`PORT` and `INSPECTOR_PORT` let servers run side by side):

```bash
PORT=8791 INSPECTOR_PORT=9231 bash scripts/dev-reset.sh
```

```bash
BASE=http://localhost:8791 node scripts/screens.mjs
```

```bash
BASE=http://localhost:8791 node scripts/brain-check.mjs
```

Deploy the preview. It needs Cloudflare credentials in `.env.local`. It exports the D1 database to `backups/` before it applies migrations. Retry after 60 s if Cloudflare answers code 971.

```bash
set -a; . ./.env.local; set +a; npm run deploy:preview:full
```

Before each push:

```bash
git fetch origin build/loop && git merge --no-edit FETCH_HEAD
```

After the gates, restore the screenshots unless you meant to refresh them:

```bash
git checkout -- docs/screens
```

## 11. Key files

| Area | Files |
|---|---|
| Routing and shell | `web/src/main.ts`, `web/src/dom.ts`, `web/public/app.css`, `web/public/sw.js` (the version is stamped at build) |
| Daily loop | `web/src/home/*`, `web/src/morning.ts`, `web/src/focus.ts`, `web/src/transition.ts`, `web/src/evening/*`, `web/src/coach.ts`, `web/src/talk.ts` |
| Uncover | `web/src/uncover-home.ts`, `web/src/map.ts`, `web/src/ideas.ts`, `web/src/brain.ts`, `web/src/northstar.ts`, `web/src/review.ts` |
| Calm | `web/src/calm/*`, `web/src/pages/breathe.ts`, `web/src/reset.ts`, `web/src/snap.ts`, `web/src/lift.ts` |
| Server | `src/index.ts` (routing and sign-in), one module per feature in `src/`, pure rules in `src/shared/` |
| Safety | `src/shared/crisis.ts`, `src/crisis.ts`, `web/src/care.ts`, `src/crypto.ts`, `scripts/improve-guard.ts` |
| Checks | `scripts/gates.sh`, `scripts/*-check.mjs`, `scripts/*-audit.mjs` |
| Plans and logs | `STATUS.md`, `RUNLOG.md`, `BUILD_LOOP.md`, `MASTER_PROMPT.md`, `docs/SELF_IMPROVEMENT.md`, `docs/IMPROVEMENT_LOG.md`, `docs/experiments.md` |

## 12. Done means

- `docs/design/REVIEW.md` and `docs/design/SYSTEM.md` exist, and Evan has the review link.
- The daily loop screens use the system classes, not inline styles, and the screenshot diffs show no unplanned change.
- The workflow has a one-screen screenshot command, visual regression, full audit coverage and a design lint in the gates.
- At least one adoption experiment is live on the preview, with its metric in `docs/experiments.md`.
- All gates pass, the preview is deployed, and `STATUS.md` and `RUNLOG.md` say what changed and what is next.
