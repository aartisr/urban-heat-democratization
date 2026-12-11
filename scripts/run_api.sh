#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENV_UVICORN="${ROOT_DIR}/.venv/bin/uvicorn"

if [[ ! -x "${VENV_UVICORN}" ]]; then
  echo "Virtualenv is missing or uvicorn is not installed."
  echo "Run 'make setup' from ${ROOT_DIR} first."
  exit 1
fi

cd "${ROOT_DIR}"
# Watch only runtime code and canonical data. Watching the whole repository
# makes edits to tests, docs, build output, or generated files restart the
# process while a map request is running, which surfaces as Starlette's
# misleading "No response returned" error.
PYTHONPATH=. "${VENV_UVICORN}" api.main:app --reload \
  --reload-dir "${ROOT_DIR}/api" \
  --reload-dir "${ROOT_DIR}/core" \
  --reload-dir "${ROOT_DIR}/data" \
  "$@"
