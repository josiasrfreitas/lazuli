#!/usr/bin/env bash
set -euo pipefail
project=united-bebop-515312-q5
bucket=gs://lazuli-gcp-state-638318145145
# Run once. A name collision must stop before updating someone else's bucket.
gcloud storage buckets create "$bucket" --project="$project" --location=us-central1 \
  --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update "$bucket" --project="$project" --versioning
