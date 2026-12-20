#!/bin/sh
# Dev/test Postgres in Docker (data is throwaway). Prints the DATABASE_URL to use.
set -e
if ! docker ps --format '{{.Names}}' | grep -qx gh-ui-postgres; then
  docker rm gh-ui-postgres >/dev/null 2>&1 || true
  docker run -d --name gh-ui-postgres -e POSTGRES_PASSWORD=gh-ui -e POSTGRES_DB=gh_ui -p 54329:5432 postgres:17-alpine >/dev/null
fi
until docker exec gh-ui-postgres pg_isready -U postgres -d gh_ui >/dev/null 2>&1; do sleep 0.3; done
# Published ports appear on the Docker host. Where Docker runs as a sidecar (this dev workspace), that's the host
# named `docker`, not localhost.
HOST=localhost
if getent hosts docker >/dev/null 2>&1; then HOST=docker; fi
echo "postgres://postgres:gh-ui@$HOST:54329/gh_ui"
