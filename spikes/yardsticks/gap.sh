#!/usr/bin/env bash
# Yardstick 1: how far the planner is from an exact solver (CP-SAT) on the
# problems it is given on a published city version.
#
#   ./gap.sh <city id> [<city version id>]
#
# Settings by environment: COUNT (requests, 60), MAX_PLACES (Places per problem, 60),
# TIME_LIMIT (seconds per problem, 60), SEED (2026), WORKERS (8).
# Needs the compose project `promenade` running with the city published (read only),
# Node 26 and `uv`. Not part of `pnpm test` or the pipeline.
set -euo pipefail
cd "$(dirname "$0")"
city="${1:?Usage: ./gap.sh <city id> [<city version id>]}"
version=()
[ -n "${2:-}" ] && version=(--version "$2")
mkdir -p out

node --conditions=@promenade/source --import ./src/register.mjs src/export-problems.ts \
  --city "$city" "${version[@]}" --count "${COUNT:-60}" --max-places "${MAX_PLACES:-60}" \
  --seed "${SEED:-2026}" --out out/problems.json
uv run --quiet python solve_gap.py out/problems.json --time-limit "${TIME_LIMIT:-60}" \
  --workers "${WORKERS:-8}" --out out/gap-result.json
node --conditions=@promenade/source --import ./src/register.mjs src/check-routes.ts out/problems.json out/gap-result.json
