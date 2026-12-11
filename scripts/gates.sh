#!/usr/bin/env bash
# M1 quality gates (BUILD_LOOP.md item 10). One command, local only:
#   npm run gates            screenshots go to a temp folder
#   OUT=docs/screens npm run gates   refresh the committed screenshots
# Order: static checks, then each browser walk-through on its own fresh local database.
# Every browser run is 390 x 844 (the iPhone check uses an emulated iPhone 13), dark and light.
# The evening and Home runs must finish in 60 s or less (timed, screenshots included).
set -uo pipefail
cd "$(dirname "$0")/.."
export BASE="${BASE:-http://localhost:8788}"
export OUT="${OUT:-$(mktemp -d)/screens}"
mkdir -p "$OUT"
fails=()
step() { # name, max seconds (0 = no limit), command...
  local name="$1" max="$2"; shift 2
  local t0=$SECONDS
  if "$@" >"/tmp/gate-$name.log" 2>&1; then
    local dt=$((SECONDS - t0))
    if [ "$max" -gt 0 ] && [ "$dt" -gt "$max" ]; then fails+=("$name (${dt}s > ${max}s)"); echo "FAIL $name ${dt}s (limit ${max}s)";
    else echo "ok   $name ${dt}s"; fi
  else
    fails+=("$name"); echo "FAIL $name (log: /tmp/gate-$name.log)"; tail -5 "/tmp/gate-$name.log"
  fi
}
fresh() { bash scripts/dev-reset.sh >/dev/null 2>&1; }

step typecheck 0 npm run typecheck
step tests 0 npm test
step generated 0 npm run check:gen
fresh; step first-uncover 0 node scripts/screens.mjs
step home 60 node scripts/home-screens.mjs
step morning 60 node scripts/morning-check.mjs
step coach 0 node scripts/coach-check.mjs
step transition 0 node scripts/transition-check.mjs
step focus 0 node scripts/focus-check.mjs
step reset 0 node scripts/reset-check.mjs
step review 0 node scripts/review-check.mjs
step restart 0 node scripts/restart-check.mjs
step build 0 node scripts/build-check.mjs
step snap 90 node scripts/snap-check.mjs
step chain 60 node scripts/chain-check.mjs
step repair 60 node scripts/repair-check.mjs
step facts 60 node scripts/facts-check.mjs
step thought 60 node scripts/thought-check.mjs
step rsd 60 node scripts/rsd-check.mjs
step lift 60 node scripts/lift-check.mjs
step m10-small 0 node scripts/m10-small-check.mjs
step summary 0 node scripts/summary-check.mjs
step curve 0 node scripts/curve-check.mjs
step plateau 0 node scripts/plateau-check.mjs
step serving 60 node scripts/serving-check.mjs
step retro 0 node scripts/retro-check.mjs
step asrs 0 node scripts/asrs-check.mjs
step stalls 0 node scripts/stalls-check.mjs
step paste 0 node scripts/paste-check.mjs
step playbook 0 node scripts/playbook-check.mjs
step m6 90 node scripts/m6-check.mjs
step calm 0 node scripts/calm-check.mjs
step calm-triggers 0 node scripts/calm-triggers-check.mjs
step travel 60 node scripts/travel-check.mjs
step northstar 0 node scripts/northstar-check.mjs
step brain 0 node scripts/brain-check.mjs
step talk 0 node scripts/talk-check.mjs
step ideas 0 node scripts/ideas-check.mjs
step review-loops 0 node scripts/review-loops-check.mjs
fresh; step flow-edges 0 node scripts/flow-check.mjs
fresh; step iphone 0 node scripts/iphone-check.mjs
fresh; step evening 60 node scripts/evening-screens.mjs
fresh; step map 0 node scripts/map-screens.mjs
step taps 0 node scripts/tap-audit.mjs
step contrast 0 node scripts/contrast-audit.mjs
step a11y 0 node scripts/a11y-audit.mjs

echo "screens: $OUT"
# Marker for scripts/deploy-production.ts: the commit the gates passed on. Only written for a clean tree,
# so the marker always names exactly the code that was checked. Git-ignored.
rm -f .gates-passed
if [ ${#fails[@]} -eq 0 ]; then
  echo "gates: all passed"
  if [ -z "$(git status --porcelain)" ]; then git rev-parse HEAD > .gates-passed; else echo "gates: tree has changes, no deploy marker written"; fi
else echo "gates: FAILED: ${fails[*]}"; exit 1; fi
