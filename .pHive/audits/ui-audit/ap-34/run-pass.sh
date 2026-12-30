#!/usr/bin/env bash
# run-pass.sh <label>: one measured pass of the ariadne-ui-overhaul skill on Sosia's window.
# Starts web/e2e/audit-serve.ts (made-up demo twin, temp folder), renders the config with its
# address, runs the kit's pass.sh, then stops the server. Never a real twin.
# Env: KIT (dostal-tools skills/ariadne-ui-overhaul/kit), KIT_SCRATCH, ARIADNE_REPO, ARIADNE_HOST_ROOT, TMPDIR.
set -euo pipefail
L=$1; HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../../.." && pwd)
: "${KIT:?}"; : "${KIT_SCRATCH:?}"; mkdir -p "$KIT_SCRATCH"
( cd "$REPO" && npm run build:web >/dev/null 2>&1 )
node --no-warnings "$REPO/web/e2e/audit-serve.ts" audit-code > "$KIT_SCRATCH/serve-$L.json" &
pid=$!; trap 'kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null || true' EXIT
for _ in $(seq 60); do [ -s "$KIT_SCRATCH/serve-$L.json" ] && break; sleep 1; done
URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$KIT_SCRATCH/serve-$L.json")
sed "s#\${APP_URL}#$URL#g" "$HERE/app.config.json" > "$KIT_SCRATCH/sosia-app.json"
bash "$KIT/pass.sh" "$KIT_SCRATCH/sosia-app.json" "$L" "$HERE/app.measure.json"
