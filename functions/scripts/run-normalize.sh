#!/usr/bin/env bash
# Run normalize-models.js detached from the terminal. Usage: bash functions/scripts/run-normalize.sh apply|dry|hide
cd "$(dirname "$0")/.."
export GCLOUD_PROJECT=watchout-84874
FLAG=""; [ "${1:-dry}" = apply ] && FLAG="--apply"; [ "${1:-dry}" = hide ] && FLAG="--hide"
nohup sh -c "node scripts/normalize-models.js $FLAG > $HOME/norm-run.txt 2>&1; echo EXIT=\$? >> $HOME/norm-run.txt" >/dev/null 2>&1 &
echo "started $1, log: ~/norm-run.txt"
