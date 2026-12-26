#!/usr/bin/env bash
set -euo pipefail

environment=${1:-}
registry=${2:-}
[[ "$environment" == staging || "$environment" == prod ]] || exit 2
revision=$(git rev-parse HEAD)
args=(--target cloud-run --platform linux/amd64 -f infra/deploy/Dockerfile
  --build-arg "LAZULI_BUILD_ENV=$environment" --build-arg "SENTRY_RELEASE=$revision"
  --build-arg SENTRY_WEB_DSN)
if [[ "$environment" == prod ]]; then
  : "${SENTRY_WEB_DSN:?SENTRY_WEB_DSN required for production telemetry}"
  : "${SENTRY_AUTH_TOKEN:?SENTRY_AUTH_TOKEN required for production source maps}"
  args+=(--secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN)
fi
if [[ -z "$registry" ]]; then
  docker buildx build "${args[@]}" --load -t "lazuli-gcp:$environment-$revision" .
  exit
fi
[[ "$registry" == "us-central1-docker.pkg.dev/united-bebop-515312-q5/lazuli-$environment" ]] || exit 2
if [[ -n $(git status --porcelain --untracked-files=normal) ]]; then
  echo 'Publishing a Git-tagged image requires a clean checkout' >&2
  exit 1
fi
image="$registry/lazuli"
metadata=$(mktemp)
trap 'rm -f "$metadata"' EXIT
# The containerd image store preserves the entire index, including BuildKit provenance.
docker info --format '{{json .DriverStatus}}' | grep -q io.containerd.snapshotter.v1
docker buildx build "${args[@]}" --load --provenance=mode=min --metadata-file "$metadata" -t "$image:$revision" .
digest=$(jq -er '."containerimage.digest" | select(test("^sha256:[a-f0-9]{64}$"))' "$metadata")
[[ $(docker image inspect --format '{{.Descriptor.digest}}' "$image:$revision") == "$digest" ]]
if [[ "$environment" == prod ]]; then
  # Feed the comparison pattern to grep via stdin only. Never log a match or the token.
  result=0
  printf '%s' "$SENTRY_AUTH_TOKEN" | docker run --rm -i --network none --entrypoint grep \
    "$image:$revision" -rFq -f - /app || result=$?
  [[ $result == 1 ]] || { echo 'Production image secret check failed' >&2; exit 1; }
fi
bash infra/deploy/gcp/smoke.sh "$image:$revision" "$environment"
docker push "$image:$revision"
[[ $(docker buildx imagetools inspect "$image:$revision" --format '{{json .Manifest}}' | jq -r .digest) == "$digest" ]]
echo "$image@$digest"
