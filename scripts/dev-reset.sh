#!/usr/bin/env bash
# Restart the local dev server on a fresh local database (for scripts/screens.mjs). Local only.
set -euo pipefail
PORT="${PORT:-8788}"
pkill -f "wrangler dev --port $PORT" 2>/dev/null || true
rm -rf .wrangler/state
npx wrangler d1 migrations apply uncover --local >/dev/null
npm run build:web >/dev/null
(npx wrangler dev --port "$PORT" > "${LOG:-/tmp/uncover-dev.log}" 2>&1 &)
for _ in $(seq 1 60); do curl -s "localhost:$PORT/health" >/dev/null 2>&1 && exit 0; sleep 1; done
echo "dev server did not start" >&2; exit 1
