# Handoff: fix sign-in, deploy the preview, turn on nightly deploys

Paste this file into a Claude Code session that has Evan's Cloudflare login (wrangler) and push access to eratner15/uncover. Written 2026-12-15 by the nightly session.

## Rules for this session
1. Read CLAUDE.md, BUILD_LOOP.md and STATUS.md first. Follow them.
2. Work on `build/loop` only. Never push to `main`. Never deploy production. Never run `npm run deploy:production`.
3. Evan types every password and token himself. Never print, log, store or commit a secret. Never paste a secret into chat.
4. Never change the safety rules, crisis protocol, encryption, the no-streaks rule or the drafts-only rule.
5. Never use Netlify.
6. If a step fails, stop that step, tell Evan the exact error and go to the next independent step.

## State now
- Live app: https://uncover.ratlinks.com (Worker `uncover-api-preview`, D1 `uncover-preview`). Live version: 18bea036.
- Not deployed yet on `build/loop` (PR https://github.com/eratner15/uncover/pull/4): M11 weekly review page, "Today against your plan" card, E19 two-minute start on Home, Astra design system work. No new migration.
- Sign-in fails. On 2026-12-15 at about 3:25 AM ET, the app recorded 5 failed tries from one IP, and none matched. The check compares the full password exactly. The lock is 8 failed tries per IP in 15 minutes.
- The nightly scheduled task ("Uncover nightly build", trig_01NeMYSCfvNiFXakGF93BG9f) has no Cloudflare credentials, so it cannot deploy.

## Task 1. Reset the app password
1. Run `git fetch && git checkout build/loop && git pull`.
2. Run `npm ci`.
3. Run `npx wrangler whoami`. If it is not signed in, ask Evan to run `npx wrangler login`.
4. Tell Evan to type the new password at the prompt. Use no space at the start or end. Then run `npx wrangler secret put APP_PASSWORD --env preview`.
5. Ask Evan to sign in at https://uncover.ratlinks.com and type the password by hand.
6. If the page says "Too many tries", wait 15 minutes and try again.
7. Changing the password signs out every device. That is expected.

## Task 2. Deploy build/loop to the preview
1. Run `npm run gates`. All gates must pass. If a gate fails, fix it on `build/loop` or stop and report it. Do not deploy a failing tree.
2. The deploy script needs four values in the shell: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`.
3. Get `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` from the live Worker. They are plain variables, not secrets. Use the Cloudflare dashboard (Workers & Pages > uncover-api-preview > Settings > Variables and Secrets) or the Cloudflare API for the Worker settings.
4. If Evan has no API token yet, ask him to create one: Cloudflare dashboard > My Profile > API Tokens > Create Token > template "Edit Cloudflare Workers", then add "D1: Edit" for his account. Evan copies it himself.
5. Ask Evan to set the token in the shell himself, for example `read -s CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN`. Do not echo it.
6. Run `npm run deploy:preview:full`. It backs up D1, applies migrations, deploys the Worker and pushes secrets that are present in the shell. Exit code 2 means a value is missing: nothing deployed.
7. Check `https://uncover.ratlinks.com/health`. Then sign in and open Home, Map, Coach and Settings on Evan's iPhone.
8. Record the new version id in STATUS.md (replace 18bea036 as "last recorded live version") and in one RUNLOG.md entry. Commit and push `build/loop`.

## Task 3. Let the nightly build deploy by itself
1. Ask Evan to add the four values from Task 2 as environment variables in the cloud environment that the "Uncover nightly build" scheduled task uses. He enters them in the environment settings, not in chat.
2. Ask Evan: "Do you approve the change to step 4 of the Uncover nightly build scheduled task, so it runs the gates and deploys the preview when the four values exist?" Wait for a clear yes.
3. On yes, replace step 4 of that scheduled task's prompt with this text. Keep every other step as it is.

> 4. Deploy the preview yourself when you can. Check the environment for CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ACCESS_TEAM_DOMAIN and ACCESS_AUD (never print their values). If all four are set and build/loop has commits that are not deployed yet (compare with the last deployed version in STATUS.md), run `npm ci`, then `npm run gates`. If the gates pass, run `npm run deploy:preview:full`, then confirm /health on the preview answers, and record the new version id in STATUS.md and RUNLOG.md. If the gates fail, do not deploy; fix the failure or list it under "Needs Evan". If any of the four values is missing, skip the deploy and list the missing names under "Needs Evan". Deploy only the preview. Never deploy production, never run `npm run deploy:production`, never change or print secrets, never use Netlify.

4. Also add to step 8 of that prompt: "If you deployed a new version, send a notification with the version id and the link https://uncover.ratlinks.com."

## Task 4. Evening ping on the iPhone (optional, about 3 minutes)
1. If the VAPID keys are not set on `uncover-api-preview`, run `npm run vapid:secrets`. It stores both keys as secrets and never prints the private key.
2. On the iPhone, open https://uncover.ratlinks.com in Safari. Tap Share, then Add to Home Screen.
3. Open Uncover from the Home Screen. Go to Settings and tap "Turn on notifications". Allow it.
4. Tap "Send a test". Pick the evening time (default 9:00 PM New York time).

## Task 5. Close out
1. Update STATUS.md: mark Needs Evan T done if Task 2 worked, H done if Task 4 worked, and P answered if Evan picks a direction.
2. Append one RUNLOG.md entry: what you did, the deploy version, test results.
3. Commit and push `build/loop`. Keep PR #4 open. Evan merges into `main` himself.
4. Tell Evan in plain words: the new version id, whether sign-in works, whether the nightly can deploy and what is still open.
