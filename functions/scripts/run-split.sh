#!/usr/bin/env bash
# Split 116500LN into black / white dial models. Usage: bash scripts/run-split.sh report|apply
set -euo pipefail
cd "$(dirname "$0")/.."
export GCLOUD_PROJECT=watchout-84874
export GOOGLE_APPLICATION_CREDENTIALS="$CLOUDSDK_CONFIG/application_default_credentials.json"
ARGS=$(node -e "const m=require('./scripts/dial-116500LN.json');console.log(Object.entries(m).map(([k,v])=>k+'='+v).join(' '))")
if [ "${1:-report}" = apply ]; then node scripts/split-dial.js --apply 116500LN $ARGS; else node scripts/split-dial.js 116500LN $ARGS; fi
