#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ "${1:-}" == '-h' || "${1:-}" == '--help' ]]; then
  printf 'Usage: bash docker_build.sh [VERSION] [docker build options...]\n'
  printf 'Defaults: IMAGE_NAME=nikita-swagger-ui, IMAGE_TAG=latest\n'
  exit 0
fi

version="${1:-${IMAGE_TAG:-latest}}"
if (( $# > 0 )); then shift; fi
if [[ ! "$version" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$ ]]; then
  printf 'Error: invalid image version: %s\n' "$version" >&2
  exit 1
fi
image="${IMAGE_NAME:-nikita-swagger-ui}:$version"

if ! command -v docker >/dev/null 2>&1; then
  printf 'Error: Docker is required.\n' >&2
  exit 1
fi

# Dockerfile cache mounts require BuildKit; dependency layers are shared across tags.
DOCKER_BUILDKIT=1 docker build --tag "$image" "$@" .

printf 'Built image: %s\n' "$image"
