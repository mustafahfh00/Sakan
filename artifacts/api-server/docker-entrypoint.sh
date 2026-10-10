#!/bin/sh
set -e

# Hosts without a separate "release" step (e.g. Render's free plan) set
# RUN_MIGRATIONS=1 so the schema is upgraded before the server starts.
# Only do this with a single instance; otherwise run `alembic upgrade head` once per deploy.
if [ "${RUN_MIGRATIONS:-0}" = "1" ]; then
  alembic upgrade head
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8080}" --no-server-header --no-access-log
