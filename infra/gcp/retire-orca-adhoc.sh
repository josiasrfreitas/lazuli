#!/bin/bash
# One-time retirement of the unmanaged VM. Do not generalize to other disks or hosts.
set -euo pipefail
[[ $# == 0 || ( $# == 1 && $1 == --apply ) ]] || exit 2
project=united-bebop-515312-q5
zone=us-central1-a
name=lazuli-orca-adhoc
scope=(--project "$project" --zone "$zone")
base="https://www.googleapis.com/compute/v1/projects/$project/zones/$zone"

gcloud compute disks describe "$name" "${scope[@]}" --format=json |
  jq -e --arg vm "$base/instances/$name" '
    .id == "2261750504337723113" and .sizeGb == "100" and .users == [$vm]
  ' >/dev/null
gcloud compute instances describe "$name" "${scope[@]}" --format=json |
  jq -e --arg disk "$base/disks/$name" '
    .id == "6888927838441590505" and .status == "TERMINATED" and
    .deletionProtection == false and (.disks | length) == 1 and
    .disks[0].source == $disk and .disks[0].boot and .disks[0].autoDelete
  ' >/dev/null
echo "Verified the stopped ad hoc VM and its single auto-delete boot disk."
if [[ ${1:-} == --apply ]]; then
  # The owner explicitly authorized deletion without a snapshot.
  gcloud compute instances delete "$name" "${scope[@]}" --quiet
  for resource in instances disks; do
    gcloud compute "$resource" list --project "$project" --filter="name=$name" --format=json |
      jq -e 'length == 0' >/dev/null
  done
  echo "Verified removal of the VM and disk."
fi
