#!/usr/bin/env bash
# Split a model into black / white dial models (see DIAL_MODELS in lib/parse.js).
# Usage: bash scripts/run-split.sh REF report|apply      e.g.  bash scripts/run-split.sh 126500LN report
# Photo-checked dials, if any, are read from scripts/dial-REF.json ({ "listingId": "黑面" | "白面" }).
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${1:?reference, e.g. 126500LN}"; MODE="${2:-report}"
export GCLOUD_PROJECT=watchout-84874
ADC="${CLOUDSDK_CONFIG:-}/application_default_credentials.json"; if [ -f "$ADC" ]; then export GOOGLE_APPLICATION_CREDENTIALS="$ADC"; fi
ARGS=""
if [ -f "scripts/dial-$REF.json" ]; then ARGS=$(node -e "const m=require('./scripts/dial-$REF.json');console.log(Object.entries(m).map(([k,v])=>k+'='+v).join(' '))"); fi
if [ "$MODE" = apply ]; then node scripts/split-dial.js --apply "$REF" $ARGS; else node scripts/split-dial.js "$REF" $ARGS; fi
