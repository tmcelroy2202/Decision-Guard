#!/bin/sh
set -e

cd "$(dirname "$0")"

config_file=/workspace/opencode.json
if [ "${1:-}" = "--no-guard" ]; then
  config_file=/workspace/opencode-no-guard.json
  shift
fi

exec docker compose run --rm \
  -e OPENCODE_CONFIG="$config_file" \
  -e OPENCODE_CONFIG_PROJECT_DISABLE=1 \
  opencode "$@"
