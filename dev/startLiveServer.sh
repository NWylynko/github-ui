#!/bin/sh
# Dev helper: run the example server against the real GitHub App (jsx-github-ui), through the quick tunnel.
# usage: PUBLIC_URL=https://<tunnel>.trycloudflare.com dev/startLiveServer.sh   (logs to stdout)
set -e
: "${PUBLIC_URL:?set PUBLIC_URL to the tunnel URL}"
SECRETS=~/github-ui-secrets
export GITHUB_APP_ID=6307564
export GITHUB_APP_PRIVATE_KEY_PATH=$SECRETS/private-key.pem
export GITHUB_WEBHOOK_SECRET="$(cat $SECRETS/webhook-secret)"
export CHROMIUM_PATH="${CHROMIUM_PATH:-/usr/bin/chromium}"
export DATABASE_URL="${DATABASE_URL:-$("$(dirname "$0")/startPostgres.sh")}"
export PORT="${PORT:-3000}"
exec node --import tsx examples/server.tsx
