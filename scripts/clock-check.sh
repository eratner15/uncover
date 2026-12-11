#!/usr/bin/env bash
# Runs the unit tests with the system clock moved forward (JavaScript and SQLite both follow it).
# Finds "time bombs": code that takes a time from the database clock while the test injects `now`.
# Needs libfaketime (apt-get install faketime). Without it the check is skipped (exit 0).
set -euo pipefail
if ! command -v faketime >/dev/null 2>&1; then echo "clock-check: skipped (faketime not installed)"; exit 0; fi
for off in ${CLOCK_OFFSETS:-+20d +45d +120d}; do
  echo "clock-check: tests at $off"
  FAKETIME_DONT_FAKE_MONOTONIC=1 faketime -f "$off" npx vitest run --reporter=dot
done
echo "clock-check: pass"
