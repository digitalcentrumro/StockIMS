#!/usr/bin/env bash
set -euo pipefail

HEALTH_URL="${1:-http://localhost:3000/api/health/ready}"
TIMEOUT_SECONDS="${2:-180}"
STARTED_AT="$(date +%s)"

while true; do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "ok: ${HEALTH_URL}"
    exit 0
  fi

  now="$(date +%s)"
  if [ "$((now - STARTED_AT))" -ge "$TIMEOUT_SECONDS" ]; then
    echo "error: ${HEALTH_URL} did not become healthy within ${TIMEOUT_SECONDS}s" >&2
    exit 1
  fi

  sleep 5
done
