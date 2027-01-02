# Chat-first week: report (2026-12-15 to 2026-12-22)

Written by the nightly build on 2026-12-22. Counts only. This report holds no personal text.

## Main point

The week did not test chat-first. The chat connection had 1 tool call in 8 days: the setup test on 2026-12-15. The app screens also had almost no use: 1 focus session ended on 2026-12-16, then nothing.

**Recommendation: keep chat-first with a thin app, and run the test again for 7 days.** Start the new week on the day you add the connection in Claude. The app path already had 10 or more days with no use before this week. The chat path has not had a real try yet. A second week with real use is the cheapest way to get an answer.

## What you used

| Day (UTC) | Chat tool calls | Plans saved | Captures | Evening reviews | Top items done | Threads closed |
|---|---|---|---|---|---|---|
| 2026-12-15 | 1 (setup test, uncover_today) | 0 | 0 | 0 | 0 | 0 |
| 2026-12-16 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-17 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-18 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-19 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-20 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-21 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2026-12-22 (to 01:15 UTC) | 0 | 0 | 0 | 0 | 0 | 0 |
| **Total** | **1** | **0** | **0** | **0** | **0** | **0** |

Other signals, same 8 days:

- App use: 1 focus session ended in the app on 2026-12-16 (01:52 UTC). That is the last app action.
- Sign-in tries: 4 on 2026-12-15, 1 on 2026-12-16, then 0.
- Check-ins, coach messages, wins, voice notes: 0.
- Feedback notes: 0 open.
- Push subscriptions: 0. The evening ping cannot reach you (Needs Evan H).
- Errors in run_log: 0. The daily cron ran each day (stall check ok; repo, activity and Notion jobs skipped for missing config).

## What you did not use

- All 15 chat tools after the setup test. The most likely cause: the connection is not added in Claude (Settings > Connectors). The server worked: the setup test passed and a wrong token gave 404.
- All app screens after 2026-12-16.
- The 3 chat focus tools (uncover_focus, uncover_focus_start, uncover_focus_end). These are on build/loop but not live. The nightly run had no Cloudflare deploy values all week. Live stays 70a38513.

## Why this recommendation

1. **The app path has data, and it is weak.** The nightly runs of 2026-12-13 to 2026-12-15 found 0 use in 7 days. Your answer Q (2026-12-15) was "hard to choose": you opened the app and did not know where to start.
2. **The chat path has no data.** Zero calls after setup means "not tried", not "failed". A decision on zero data is a guess.
3. **Chat fits answer Q.** In chat you say what you want. You do not pick a screen. The tools return one next step.
4. **A thin app costs little.** The app stays for things chat does badly: the Map, the Day Ring and the evening ping on the iPhone.
5. **If week 2 is also zero, the surface is not the problem.** Then the answer is to pause the nightly build (Needs Evan P option (a)) until you want Uncover again. Neither more screens nor more tools fixes no use.

## Options

- **(a) Keep chat-first with a thin app (recommended).** Run week 2 for 7 days from the day you add the connection. No new screens. Nightly work: chat tool fixes and counts only.
- **(b) Go back to the app.** Nightly runs go back to the BUILD_LOOP.md loop. Risk: the app had no use before this week, so more app work may also go unused.
- **(c) A mix.** Chat for the morning plan, capture and evening review. App for the Map, focus and the weekly page. This is close to (a). Pick it if you already know you want the Map in the app.
- **(d) Pause the nightly build.** Pick this if you do not plan to use Uncover in the next 2 weeks.

## To start week 2 (about 3 minutes)

1. Open Claude on a computer.
2. Go to Settings > Connectors.
3. Add a custom connector with the URL `https://uncover.ratlinks.com/mcp/<MCP_TOKEN>`. Use the MCP_TOKEN value that you keep. The nightly build never prints it.
4. In a new chat, say "Use Uncover: what is my day?"
5. If the chat shows the today result, the connection works.
6. Optional: deploy build/loop first, so the 3 focus tools are live (`npm ci && npm run gates && npm run deploy:preview:full`), or give the nightly task CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

## Default if you do not answer

The nightly build keeps the chat-first rules (no new screens). It counts use each night. It starts the week 2 count on the first day with a real chat tool call. If there is still no call by 2026-12-29, the nightly build does only fixes and a short count line, and asks about option (d) again.
