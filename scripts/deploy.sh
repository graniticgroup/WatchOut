#!/usr/bin/env bash
# Deploys WatchOut's backend with gcloud only (works in Google Cloud Shell).
# Usage:  INGEST_KEY=<password> bash scripts/deploy.sh
set -euo pipefail
P=watchout-84874
R=asia-east2
cd "$(dirname "$0")/.."
gcloud config set project $P >/dev/null

echo "== 1/6 enable services"
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com run.googleapis.com secretmanager.googleapis.com firebaserules.googleapis.com firestore.googleapis.com

echo "== 2/6 firestore indexes"
gcloud firestore indexes composite create --collection-group=listings --field-config=field-path=model,order=ascending --field-config=field-path=referenceMonth,order=ascending --async 2>&1 | tail -1 || true
gcloud firestore indexes composite create --collection-group=listings --field-config=field-path=authorHash,order=ascending --field-config=field-path=model,order=ascending --async 2>&1 | tail -1 || true

echo "== 3/6 firestore rules"
TOKEN=$(gcloud auth print-access-token) P=$P python3 - <<'PY'
import json, os, urllib.request
p, tok = os.environ['P'], os.environ['TOKEN']
def call(method, url, body=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json', 'x-goog-user-project': p})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
base = 'https://firebaserules.googleapis.com/v1/projects/' + p
src = open('firestore.rules').read()
code, rs = call('POST', base + '/rulesets', {'source': {'files': [{'name': 'firestore.rules', 'content': src}]}})
assert code == 200, rs
rel = {'name': 'projects/%s/releases/cloud.firestore' % p, 'rulesetName': rs['name']}
code, out = call('PATCH', base + '/releases/cloud.firestore', {'release': rel})
if code == 404: code, out = call('POST', base + '/releases', rel)
print('rules release', code, rs['name'])
assert code == 200, out
PY

echo "== 4/6 secret"
if gcloud secrets describe INGEST_KEY >/dev/null 2>&1; then
  printf %s "$INGEST_KEY" | gcloud secrets versions add INGEST_KEY --data-file=-
else
  printf %s "$INGEST_KEY" | gcloud secrets create INGEST_KEY --replication-policy=automatic --data-file=-
fi
PN=$(gcloud projects describe $P --format='value(projectNumber)')
gcloud secrets add-iam-policy-binding INGEST_KEY --member=serviceAccount:$PN-compute@developer.gserviceaccount.com --role=roles/secretmanager.secretAccessor >/dev/null

echo "== 5/6 function"
printf 'node_modules/\ntest/\n' > functions/.gcloudignore
gcloud functions deploy ingest --gen2 --region=$R --runtime=nodejs22 --source=functions --entry-point=ingest --trigger-http --allow-unauthenticated \
  --set-secrets=INGEST_KEY=INGEST_KEY:latest --set-env-vars=GCLOUD_PROJECT=$P --memory=512Mi --timeout=300s --quiet
URL=$(gcloud functions describe ingest --gen2 --region=$R --format='value(serviceConfig.uri)')
echo "INGEST_URL=$URL"
curl -s "$URL"; echo

echo "== 6/6 starter models"
(cd functions && GCLOUD_PROJECT=$P node scripts/seed-models.js)
echo "ALL_DONE"
