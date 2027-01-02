# Check one phone screen

Install the project and Chromium once with `npm ci` and `npx playwright install chromium`. Run from the repository root with Node 24. You do not need a dev server or credentials.

```sh
npm run shot -- /
npm run shot -- / --state paused
npm run shot -- '#coach' --theme light --state talk
npm run shot -- '#brain' --state ring
npm run shot -- '/breathe?p=ground'
OUT=/tmp/review npm run shot -- /evening --theme light --state card
```

Quote hashes and query strings in the shell. A bare name such as `brain` also opens `#brain`. Use `/` for Home. The default theme is dark. Each command prints the PNG path. Files go to `uncover-shots` in the system temp folder unless you set `OUT`. A repeat replaces the same file. Use separate folders to compare edits.

## Choose a state

Omit `--state` for the opening screen. Home starts after First Uncover. The fixture has six active threads and three in focus. The date and time affect the cards on Home.

| Route | State | What to inspect |
| --- | --- | --- |
| `/` | `arrive`, `paused`, `empty` | First visit, paused setup or a finished setup with no active thread |
| `/` | `adjust` | Expanded energy and time choices |
| `/` | `capture`, `frozen` | Open capture field or thread choice |
| `#morning` | `selected` | Energy, sleep and mood selections |
| `#focus` | `pick`, `start` | Focus picker (default) or session setup for thread 1 |
| `#coach` | `talk` | Talk panel before recording |
| `/evening` | `card` | Parsed review from a sample text |
| `#brain` | `ring`, `patterns` | Weekday editor or pattern questions |
| Screens with a Feedback button | `feedback` | Open sheet |

The script builds the current sources in memory. It runs the app API against the same temporary SQLite database as the unit tests. Each run starts fresh. It leaves Wrangler, local data and approved images alone. External requests are blocked in the browser, so fonts use local fallbacks. The coach can show its missing configuration message. Check final typography and device behavior separately.

The image shows a 390 by 844 viewport with reduced motion. To add a state, extend `states` in `scripts/shot.mjs`. Tap the actual control and wait for the result to appear. Verify the image shows the intended state in both themes.
