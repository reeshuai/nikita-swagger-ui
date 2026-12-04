#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if ! command -v npm >/dev/null 2>&1; then
  printf 'Error: Node.js >=22.13 and npm are required.\n' >&2
  exit 1
fi

npm ci --no-audit --no-fund
npm run build

printf 'Build complete. Run npm start to start the server.\n'
