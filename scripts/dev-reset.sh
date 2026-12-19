#!/usr/bin/env bash
# Restart the local dev server on a fresh local database (for scripts/screens.mjs). Local only.
set -euo pipefail
PORT="${PORT:-8788}"
pkill -f -- "--port $PORT" 2>/dev/null || true
pkill -f "socket-addr=entry=localhost:$PORT" 2>/dev/null || true
# Wait for the old server to exit, or it keeps the old database open.
for _ in $(seq 1 20); do pgrep -f -- "--port $PORT" >/dev/null || break; sleep 0.5; done
rm -rf .wrangler/state
npx wrangler d1 migrations apply uncover --local >/dev/null
npm run build:web >/dev/null
# INSPECTOR_PORT lets two dev servers run at once (parallel worktrees); unset keeps the wrangler default.
(npx wrangler dev --var ENVIRONMENT:local --port "$PORT" ${INSPECTOR_PORT:+--inspector-port "$INSPECTOR_PORT"} > "${LOG:-/tmp/uncover-dev.log}" 2>&1 &)
for _ in $(seq 1 60); do curl -s "localhost:$PORT/health" >/dev/null 2>&1 && exit 0; sleep 1; done
echo "dev server did not start" >&2; exit 1
