#!/usr/bin/env bash
# run-pass.sh <hand|both|one|timeline>: one measured pass of Ariadne over Sosia's window on the made-up demo twin with
# a real life's faults. hand walks Home, Timeline, How you sound, Record and Settings; both and one walk the
# cards only, dealt that way; timeline goes deeper into the timeline alone. Ariadne's kit does the measuring (crawl, contrast, digest, measure, chart at 1440
# and 390), then `ariadne check` decides what its rules can. Never a real twin.
# Env: KIT (dostal-tools skills/ariadne-ui-overhaul/kit), KIT_SCRATCH, ARIADNE_REPO, TMPDIR. Build the window first.
set -euo pipefail
WAY=$1; HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../../.." && pwd)
: "${KIT:?}"; : "${KIT_SCRATCH:?}"; : "${ARIADNE_REPO:?}"; mkdir -p "$KIT_SCRATCH"
C=cards; DEAL=$WAY
case "$WAY" in hand) C=screens ;; timeline) C=timeline; DEAL=hand ;; esac
node --no-warnings "$REPO/web/e2e/audit-serve.ts" audit-code --faults --way "$DEAL" > "$KIT_SCRATCH/serve-$WAY.json" &
pid=$!; trap 'kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null || true' EXIT
for _ in $(seq 60); do [ -s "$KIT_SCRATCH/serve-$WAY.json" ] && break; sleep 1; done
URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$KIT_SCRATCH/serve-$WAY.json")
sed -e "s#\${APP_URL}#$URL#g" -e "s#\"target\": \"sosia\"#\"target\": \"sosia-$WAY\"#" "$HERE/$C.config.json" > "$KIT_SCRATCH/$WAY.json"
sed "s#\"target\": \"sosia\"#\"target\": \"sosia-$WAY\"#" "$HERE/$C.measure.json" > "$KIT_SCRATCH/$WAY.measure.json"
mkdir -p "$KIT_SCRATCH/logs"
sed "s#\"target\": \"sosia\"#\"target\": \"sosia-$WAY\"#" "$HERE/$C.priorities.json" > "$KIT_SCRATCH/logs/sosia-$WAY.priorities.json"
bash "$KIT/pass.sh" "$KIT_SCRATCH/$WAY.json" "$WAY" "$KIT_SCRATCH/$WAY.measure.json"
for R in "$KIT_SCRATCH"/runs/sosia-"$WAY"-owner-*; do (cd "$ARIADNE_REPO" && scripts/env.sh node bin/ariadne.js check "$R"); done
