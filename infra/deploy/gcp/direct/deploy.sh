#!/bin/bash
# Run at repository root from the approved revision.
set -euo pipefail
stage=${1:?Expected prod or staging}
[[ $stage == prod || $stage == staging ]] || exit 2
# The same lock as a release: both change where the traffic goes.
git archive HEAD:infra/deploy/gcp/direct |
  gcloud compute ssh "lazuli-$stage-vm" --project united-bebop-515312-q5 \
    --zone us-central1-a --tunnel-through-iap --ssh-flag=-T --quiet \
    --command="sudo -n flock -n /run/lazuli-deploy.lock bash -ceu 'dir=\$(mktemp -d); cd \"\$dir\"; tar xf -; bash install.sh $stage; cd /; rm -rf -- \"\$dir\"'"
