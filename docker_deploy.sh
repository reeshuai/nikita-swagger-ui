#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ "${1:-}" == '-h' || "${1:-}" == '--help' ]]; then
  printf 'Usage: bash docker_deploy.sh [VERSION]\n'
  printf 'Defaults: IMAGE_NAME=nikita-swagger-ui, IMAGE_TAG=latest\n'
  exit 0
fi
if (( $# > 1 )); then
  printf 'Usage: bash docker_deploy.sh [VERSION]\n' >&2
  exit 1
fi

export IMAGE_NAME="${IMAGE_NAME:-nikita-swagger-ui}"
export IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
if [[ ! "$IMAGE_TAG" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ ]]; then
  printf 'Error: invalid image version: %s\n' "$IMAGE_TAG" >&2
  exit 1
fi
image="$IMAGE_NAME:$IMAGE_TAG"

if ! command -v docker >/dev/null 2>&1; then
  printf 'Error: Docker with the Compose plugin is required.\n' >&2
  exit 1
fi

docker compose version >/dev/null
docker info >/dev/null
docker compose -f compose.yaml config --quiet
if ! docker image inspect "$image" >/dev/null 2>&1; then
  printf 'Error: image %s is not available locally. Build it or run docker pull %s first.\n' "$image" "$image" >&2
  exit 1
fi
mkdir -p data
# The runtime uses UID 1000; bind-mounted data must be writable by it.
docker compose -f compose.yaml run --rm --no-deps --pull never --user 0 --entrypoint sh swagger-ui \
  -c 'chown -R node:node /data'
docker compose -f compose.yaml up -d --no-build --pull never
docker compose -f compose.yaml ps

printf 'Deployed image: %s\n' "$image"
printf 'Deployment complete. Configuration: %s/data/swagger-config.json\n' "$PWD"
