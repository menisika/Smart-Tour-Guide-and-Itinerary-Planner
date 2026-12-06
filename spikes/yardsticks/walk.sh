#!/usr/bin/env bash
# Yardstick 2: how far our walking times are from Valhalla's pedestrian times,
# on a sample of pairs of Places of a published city version.
#
#   ./walk.sh <city id> [<city version id>]
#
# Copies the extract the version was made from out of the object store (read
# only), builds Valhalla's tiles from it in a container of its own
# (`yardsticks-valhalla`, bound to 127.0.0.1) the first time, asks it for the
# sample, and removes the container. Settings by environment: COUNT (600),
# SEED (2026), VALHALLA_IMAGE, VALHALLA_PORT (a free port from 8002 up).
# Docker always runs with `--context default`. Not part of `pnpm test` or the pipeline.
set -euo pipefail
cd "$(dirname "$0")"
city="${1:?Usage: ./walk.sh <city id> [<city version id>]}"
version=()
[ -n "${2:-}" ] && version=(--version "$2")
image="${VALHALLA_IMAGE:-ghcr.io/valhalla/valhalla-scripted:3.9.3}"
name=yardsticks-valhalla
files="$PWD/data/valhalla/custom_files"
docker="docker --context default"
node_run() { node --conditions=@promenade/source --import ./src/register.mjs "$@"; }
mkdir -p out

if ! ls "$files"/*.osm.pbf >/dev/null 2>&1; then
  node_run src/fetch-extract.ts --city "$city" "${version[@]}"
fi
extract_date=$(python3 - "$city" <<'PY'
import json, sys
print(json.load(open(f"../../apps/api/data/cities/{sys.argv[1]}.json"))["extract"]["upstreamDate"])
PY
)

port="${VALHALLA_PORT:-}"
if [ -z "$port" ]; then
  port=8002
  while ss -ltn | grep -q "127.0.0.1:$port\b\|0.0.0.0:$port\b\|\*:$port\b"; do port=$((port + 1)); done
fi
if $docker ps -a --format '{{.Names}}' | grep -qx "$name"; then
  echo "A container named $name exists; remove it first." >&2
  exit 1
fi
trap '$docker rm -f '"$name"' >/dev/null 2>&1 || true' EXIT

$docker run -d --name "$name" -p "127.0.0.1:$port:8002" -v "$files:/custom_files" \
  -e build_admins=False -e build_time_zones=False -e build_elevation=False -e build_transit=False \
  -e use_tiles_ignore_pbf=True -e serve_tiles=True "$image" >/dev/null
echo "Valhalla ($image) starting on 127.0.0.1:$port; building tiles on the first run takes a few minutes"
for _ in $(seq 1 360); do
  if curl -fs "http://127.0.0.1:$port/status" >/dev/null 2>&1; then ready=1; break; fi
  sleep 5
done
[ "${ready:-0}" = 1 ] || { $docker logs --tail 30 "$name" >&2; echo "Valhalla did not come up." >&2; exit 1; }
$docker logs "$name" 2>&1 | grep -m1 "Valhalla version" || true

node_run src/compare-walking.ts --city "$city" "${version[@]}" --valhalla "http://127.0.0.1:$port" \
  --count "${COUNT:-600}" --seed "${SEED:-2026}" --valhalla-image "$image" \
  --extract-date "$extract_date" --out out/walking-result.json
