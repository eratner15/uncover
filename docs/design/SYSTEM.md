# Uncover design system

The first screen should answer one question. What can I do now? Use one main action in the first viewport. Put optional adjustments after it. Keep help, exits and crisis care easy to find.

Use [app.css](../../web/public/app.css) for values and states. The dark theme is the default. Set `data-theme="light"` on the root for morning light. A screen must work in either theme at any hour.

## Tokens

| Role | CSS custom properties | Use |
| --- | --- | --- |
| Surface | `--bg-deep`, `--bg`, `--card`, `--card-2` | Outside the app, screen, raised surface and input |
| Edge | `--line`, `--line-2`, `--btn-line` | Divider, subtle edge and control outline |
| Text | `--ink`, `--ink-2`, `--muted`, `--faint` | Main, supporting, secondary and decorative detail. Check contrast before using faint ink for text. |
| Action | `--amber`, `--gold`, `--amber-ink`, `--glow` | Accent, primary fill, text on gold and focus halo |
| Thread | `--alive`, `--stuck`, `--parked`, `--dead`, `--unsure`, `--unswept` | Pair each color with its name or a visible state marker. |
| Evidence | `--tag-know-bg`, `--tag-think-bg` | Keep confirmed details distinct from guesses. |
| Day Ring | `--ring-sleep`, `--ring-deep`, `--ring-meetings`, `--ring-family`, `--ring-exercise`, `--ring-empty` | Keep categories in this order. Keep the legend and text list in both themes. Four light colors fall below 3 to 1 against the surface. |
| Finish | `--hi`, `--shadow`, `--haze`, `--ease` | Highlight, depth, background and motion timing |

## Type and space

Use Fraunces for headings and Inter for controls and text. Pick the heading level for the document structure first. Choose size separately.

| Level | Size | Token and class |
| --- | ---: | --- |
| Page | 32 px | `--title-xl` on `h1` |
| Question | 28 px | `--title-lg` on `.title-large` |
| Section | 26 px | `--title-md` on `h2.title-medium` |
| Card | 22 px | `--title-sm` on `.serif.title-small` |

Use 16 px for inputs and body copy, 15 px for `.prompt`, 14 px for `.helper`, 13 px for `.small` and 11 px for `.kicker`. Use `.num` for changing numbers. Existing timer, step and evening display sizes stay in their components. The base `h2` stays at 27 px to preserve older screens.

Use a 4 px unit. The suffix in `--space-1`, `--space-2`, `--space-3`, `--space-4`, `--space-6` and `--space-8` gives the number of units. Use 4 px for a label and field, 8 px within a group, 12 px between related controls, 16 px between groups, 24 px at the screen edge and 32 px between major sections. Reuse `.stack-label`, `.stack-small`, `.stack` and `.screen`. Keep existing 6, 10, 14 and 18 px gaps local to legacy variants.

## Components and states

- Use `.app-col` with `.top` and `.screen`. Keep the route name in the kicker. Put the current question in a heading. Move focus there when the screen changes.
- Use `.card` for one decision and `.note` for supporting text. Use `.card-btn` with `.button-copy` for a labeled destination. Let long names wrap.
- Use `.btn.primary` for the next action, `.btn` for alternatives and `.btn.text` for an exit. A compact control still needs 44 by 44 px. Keep keyboard focus visible. Disable repeat submission during a save. Show an error and allow retry if the save fails.
- Use `.chips` or `.wrap-actions` for options. A single choice uses a labeled radio group with `aria-checked`. Independent toggles use `aria-pressed`. Set these attributes on `.chip` or `.btn.choice` and let CSS draw the state. Keep the focus picker limit visible and expose unavailable options with `aria-disabled`.
- Use `.top-entry` for a growing task, `.step-entry` for a longer step and `select.input` for a list. Label every field. Preserve text during recovery. Keep crisis checks on the phone and server and show care before continuing.
- Use `.coach-msg` and `.coach-bubble` for chat. The `.me` modifier aligns the user’s message. Keep the talk status in a live region. The `.talk-btn` phase can be idle, listening, hearing, thinking or speaking. Always offer typing.
- Give loading, empty, saved and error states a plain text explanation. Use a clear way out of sheets and confirmation steps. Respect reduced motion even during recording and countdowns.

## Navigation and voice

| Word | One rule |
| --- | --- |
| Close | Leave an optional flow or dismiss a sheet. Return to its opener. |
| Back | Return one step within a flow. Keep the draft. |
| Done | Finish after success. Use a specific verb such as Save for a pending change. |
| Home | Go directly to Home when it is a distinct destination. |

Write short sentences. Address Evan as “you.” Name the action. Keep skips neutral. Never imply that a draft was sent. Do not use streaks or guilt.

## Review each change

1. Capture the same route and state in both themes with [shot](SHOT.md). Keep the inputs and time fixed.
2. Reuse a class in the DOM helper. Define new visual values in the stylesheet. Check theme pairs together. Do not add inline colors or type sizes.
3. Check 390 by 844 px, long text, focus order, 44 px targets, reduced motion, horizontal overflow, contrast and axe. Include sheets and the action result.
4. Inspect [visual differences](VISUAL.md). Explain deliberate changes before accepting the baseline. Keep product experiments separate from style migrations.

## Daily migration check, December 12, 2026

Compared the previous and migrated renderers in Chromium at 390 by 844 px, dark and light, with reduced motion, a fixed clock and the same synthetic responses. The Home experiment was excluded to isolate CSS changes.

- Home, Focus picker, Focus start, Transition, Coach, Talk and the Evening confirmation card matched pixel for pixel in both themes.
- Morning now grows each task by text rows. With a three-line task the full page was 1 px taller because the browser keeps fractional line heights. This is an accepted effect of removing the inline height. The field grew from 1 to 13 rows and shrank back to 1 with no clipped text or horizontal overflow.

## Checks for a change

Run `npm run design:lint`. It scans web/src for hex literals and font sizes in CSS, JS and SVG. Prefer classes. The permitted px values are 11, 12, 13, 14, 15, 16, 17, 20, 22, 24, 26, 27, 28 and 32. The title tokens above are also allowed. The file scripts/design-legacy.json limits older exceptions by path, value and count. Reduce the counts when you move a family to classes. Never raise them to pass a check.

Use [one screenshot](SHOT.md) for an edit. In a browser check, import `auditedShot` and `auditBoth` from `./state-audit.mjs`. Call `await auditedShot(page, { path, fullPage: true })` in the dark and light loop. For a temporary sheet, call `await auditBoth(page, "feature-confirm")` after the sheet is visible and before confirming. Include errors, empty states, confirmation, cancel and the result. Wait for the intended view before you register it.

Run `npm run gates`. The route pass uses one browser walk for targets, contrast and axe. Saved states use the same checks. Inspect the [visual report](VISUAL.md) and run [phone checks](DEVICE_CHECKS.md) for device behavior. A passing audit covers only the states actually visited.
